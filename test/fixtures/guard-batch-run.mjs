/**
 * The child of guard-batch.mjs: runs the guard at argv[2] once per event of the
 * JSON array of event texts on stdin, all in this process, each on a FRESH
 * instance of the guard's module, so no cache of one event reaches the next.
 * One result per event goes out as a JSON line on fd 3 the moment it is known:
 * what a dead or killed child still said names the event it stopped at. stdout
 * and stderr stay the child's own, for what node prints when it dies.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { Readable } from 'node:stream';
import { pathToFileURL } from 'node:url';

const PIECE = 64 * 1024;
const guard = pathToFileURL(process.argv[2]).href;
const events = JSON.parse(readFileSync(0, 'utf8'));
for (const [i, input] of events.entries()) {
  const got = { stdout: '', stderr: '' };
  const bytes = Buffer.from(input); // in a pipe's pieces, as a hook gets them
  const pieces = Array.from({ length: Math.ceil(bytes.length / PIECE) }, (_, k) => bytes.subarray(k * PIECE, (k + 1) * PIECE));
  Object.defineProperty(process, 'stdin', { configurable: true, value: Readable.from(pieces) });
  for (const s of ['stdout', 'stderr']) {
    process[s].write = (t) => { got[s] += t; return true; };
    process[s].removeAllListeners('error'); // the guard adds one per instance: eleven make node print a warning
  }
  process.exitCode = undefined;
  const cpu = process.cpuUsage();
  await import(`${guard}?event=${i}`);
  await new Promise(setImmediate); // what the guard put off to the next turn is part of its answer
  const used = process.cpuUsage(cpu);
  writeFileSync(3, `${JSON.stringify({ status: process.exitCode ?? 0, ...got, cpuMs: (used.user + used.system) / 1000 })}\n`);
}
process.exitCode = 0;
// What the guard says after its last event's turn is in no answer: it goes where the helper fails on it.
for (const s of ['stdout', 'stderr']) process[s].write = (t) => { writeFileSync(2, `written after the last answer: ${t}`); return true; };
