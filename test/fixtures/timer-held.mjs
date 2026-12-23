/**
 * How long a leftover timer holds a process, whatever the machine's load: a row
 * that says «no timer of 1 or 2 s outlives the work» compares its run with a
 * control that no timer can hold, not with a clock (spec 2026-12-23, T6 amended).
 */

/**
 * For node's `--import`: every setTimeout of the process is unref'd, whichever way it is set (the global, `node:timers`,
 * `node:timers/promises`, `promisify`), so the same work ends with no timer to wait for.
 */
const UNREF = `
import timers from 'node:timers';
import promises from 'node:timers/promises';
import { syncBuiltinESMExports } from 'node:module';
import { promisify } from 'node:util';
const set = timers.setTimeout, wait = promises.setTimeout;
promises.setTimeout = (ms, value, options) => wait(ms, value, { ...options, ref: false });
timers.setTimeout = Object.assign((...a) => set(...a).unref(), { [promisify.custom]: promises.setTimeout });
globalThis.setTimeout = timers.setTimeout;
syncBuiltinESMExports();`;
export const UNHELD = `data:text/javascript,${encodeURIComponent(UNREF)}`;

/**
 * The fastest of three runs less the fastest of three controls, in ms, taken in turns: each call returns, or resolves
 * with, its own time. A timer that holds the run makes it the timer's length, give or take the machine's noise: a row
 * asks for less than half of it.
 */
export async function heldMs(run, control) {
  let [ran, free] = [Infinity, Infinity];
  for (let k = 0; k < 3; k++) {
    ran = Math.min(ran, await run());
    free = Math.min(free, await control());
  }
  return ran - free;
}
