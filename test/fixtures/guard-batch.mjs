/**
 * Many PreToolUse events to ONE process: the guard's table rows without a node
 * start for each (spec 2026-12-23, S1). Every event is answered by a fresh
 * instance of the guard's module (guard-batch-run.mjs).
 *
 * For rows whose events need one working directory and one environment of the
 * process (an event names its own `cwd`), find the same files on disk and
 * change none, unless it is alone in its batch. A row about stdin, a signal, the exit, an
 * environment, a planted git or the time a process takes starts the guard
 * itself, and so does at least one row of every file that uses this. A guard that
 * ends its process, or leaves state on `globalThis`, is red here and not there.
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { appendFileSync, closeSync, mkdtempSync, openSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const RUN = fileURLToPath(new URL('./guard-batch-run.mjs', import.meta.url));
/** Events to one child at most: it keeps every instance of the guard's module it loaded, 672 MB measured for 500. */
const MOST = 200;

/** What a failure calls an event: its command or path, and its role. */
function nameOf(text) {
  let e;
  try { e = JSON.parse(text); } catch { /* named by its text */ }
  const what = e?.tool_input?.command ?? e?.tool_input?.file_path ?? e?.tool_input?.notebook_path ?? text;
  return `${JSON.stringify(String(what).slice(0, 300))} (${e?.agent_type ?? 'main thread'})`;
}

/**
 * The guard's answers to `events`, in their order. An event is what the hook
 * would read on stdin: a string as it is, anything else as JSON.
 *
 * A child that dies, runs past `timeout` or gives fewer answers than events
 * fails the test, and the failure names the first event without an answer. So
 * does one that says anything on its own stdout or stderr: what an event writes
 * past the guard's streams is in no result.
 *
 * A list longer than MOST goes to several children, one after another. A row that compares its `cpuMs` with a control's
 * belongs in one batch with it, inside that length.
 *
 * @param {string} guardPath the rendered guard
 * @param {Array<object|string>} events
 * @param {object} [options] `cwd` and `env` of the child; `timeout` of a child in ms, by
 *   default a minute and a second more per event: it ends a hang, and a budget is a row's own `cpuMs`
 * @returns {Array<{status: number, stdout: string, stderr: string, cpuMs: number}>}
 *   `cpuMs`: CPU time, user and system, of loading a fresh guard and answering this event; no node start is in it
 */
export function guardBatch(guardPath, events, options = {}) {
  const texts = events.map((e) => (typeof e === 'string' ? e : JSON.stringify(e)));
  const results = [];
  while (results.length < texts.length) results.push(...oneChild(guardPath, texts, results.length, options));
  return results;
}

/** The answers of one child to the events of `texts` from `at` on, MOST of them at most. */
function oneChild(guardPath, texts, at, { cwd, env, timeout }) {
  const part = texts.slice(at, at + MOST);
  timeout ??= 60_000 + 1000 * part.length;
  // The child's stdin is a file: from a pipe, a child given 1.6 MB slept in its read for good about once in 500 runs
  // (macOS, node 20, no guard in it; 5 of 2500 against 0 of 1500 from a file, 2026-12-23).
  const dir = mkdtempSync(join(tmpdir(), 'omelette-guard-events-'));
  writeFileSync(join(dir, 'events.json'), JSON.stringify(part));
  const stdin = openSync(join(dir, 'events.json'), 'r');
  const r = spawnSync(process.execPath, [RUN, guardPath], { encoding: 'utf8', cwd, env, timeout, killSignal: 'SIGKILL', maxBuffer: 64 * 1024 * 1024, stdio: [stdin, 'pipe', 'pipe', 'pipe'] });
  closeSync(stdin);
  rmSync(dir, { recursive: true });
  // The last piece is empty, or a line the child was killed in the middle of.
  const results = (r.output?.[3] ?? '').split('\n').slice(0, -1).map((line) => JSON.parse(line));
  if (r.error || r.status !== 0 || results.length !== part.length || r.stdout || r.stderr) {
    const why = r.error?.code === 'ETIMEDOUT' ? `ran past ${timeout} ms` : r.error?.message ?? (r.signal ? `was killed by ${r.signal}` : `exited ${r.status}`);
    const first = results.length < part.length ? `; the first event without an answer: ${nameOf(part[results.length])}` : '';
    assert.fail(`the guard batch ${why} with ${at + results.length} of ${texts.length} answers${first}\n${r.stdout ?? ''}${r.stderr ?? ''}`);
  }
  // The proof that a conversion changed no answer: the lines a recorder writes for a guard started as a process.
  if (process.env.GUARD_RECORD) {
    appendFileSync(process.env.GUARD_RECORD, results.map(({ status, stderr }, i) => `${JSON.stringify({ event: part[i], status, stderr })}\n`).join(''));
  }
  return results;
}
