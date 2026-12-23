/**
 * Many PreToolUse events to ONE process: the guard's table rows without a node
 * start for each (spec 2026-12-23, S1). Every event is answered by a fresh
 * instance of the guard's module (guard-batch-run.mjs).
 *
 * For rows whose events need one working directory and one environment of the
 * process (an event names its own `cwd`), find the same files on disk and
 * change none. A row about stdin, a signal, the exit, an
 * environment, a planted git or the time a process takes starts the guard
 * itself, and so does at least one row of every file that uses this. A guard that
 * ends its process, or leaves state on `globalThis`, is red here and not there.
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const RUN = fileURLToPath(new URL('./guard-batch-run.mjs', import.meta.url));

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
 * @param {string} guardPath the rendered guard
 * @param {Array<object|string>} events
 * @param {object} [options] `cwd` and `env` of the child; `timeout` in ms, by
 *   default the 30 s one guard process has at most in these files and half a second more per event
 * @returns {Array<{status: number, stdout: string, stderr: string, cpuMs: number}>}
 *   `cpuMs`: CPU time, user and system, of loading a fresh guard and answering this event; no node start is in it
 */
export function guardBatch(guardPath, events, { cwd, env, timeout = 30_000 + 500 * events.length } = {}) {
  const texts = events.map((e) => (typeof e === 'string' ? e : JSON.stringify(e)));
  const r = spawnSync(process.execPath, [RUN, guardPath], {
    input: JSON.stringify(texts), encoding: 'utf8', cwd, env, timeout, maxBuffer: 64 * 1024 * 1024, stdio: ['pipe', 'pipe', 'pipe', 'pipe'],
  });
  // The last piece is empty, or a line the child was killed in the middle of.
  const results = (r.output?.[3] ?? '').split('\n').slice(0, -1).map((line) => JSON.parse(line));
  if (r.error || r.status !== 0 || results.length !== texts.length || r.stdout || r.stderr) {
    const why = r.error?.code === 'ETIMEDOUT' ? `ran past ${timeout} ms` : r.error?.message ?? (r.signal ? `was killed by ${r.signal}` : `exited ${r.status}`);
    const first = results.length < texts.length ? `; the first event without an answer: ${nameOf(texts[results.length])}` : '';
    assert.fail(`the guard batch ${why} with ${results.length} of ${texts.length} answers${first}\n${r.stdout ?? ''}${r.stderr ?? ''}`);
  }
  // The proof that a conversion changed no answer: the lines a recorder writes for a guard started as a process.
  if (process.env.GUARD_RECORD) {
    appendFileSync(process.env.GUARD_RECORD, results.map(({ status, stderr }, i) => `${JSON.stringify({ event: texts[i], status, stderr })}\n`).join(''));
  }
  return results;
}
