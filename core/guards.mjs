/**
 * omelette-fleet :: core/guards.mjs
 * The record of the guard scripts this install rendered (spec T7): `guards.json`
 * in the fleet home, an object of absolute path → `{ sha256, version }`.
 * `rules --hooks` records each guard it writes or finds up to date; `doctor`
 * reads it to say whether the project's copy is one the mod will run, and
 * `rules --hooks --remove` takes a script's record out with it; the mod
 * (mods/omelette-fleet/hooks/guard.mjs) reads the same file under the same
 * rules, through its engine, and runs a copy only when its bytes still hash to
 * the recorded value — a guard a cloned repository ships is not one of ours.
 */
import { createHash, randomBytes } from 'node:crypto';
import { closeSync, constants, fstatSync, lstatSync, openSync, readSync, realpathSync, renameSync, unlinkSync, writeSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, resolve } from 'node:path';
import { fleetHome, homeError } from './config.mjs';
import { makeFleetHome } from './status.mjs';

export const GUARDS_FILE = 'guards.json';

/** The record's read bound: a guards.json past it is no record at all. */
export const GUARDS_READ_MAX = 1024 * 1024;

/** How much of a guard script doctor hashes: past it the copy is not one we rendered. */
const GUARD_READ_MAX = 4 * 1024 * 1024;

const SHA256 = /^[0-9a-f]{64}$/;

export const guardsPath = (env = process.env) => join(fleetHome(env), GUARDS_FILE);

export const sha256Of = (bytes) => createHash('sha256').update(bytes).digest('hex');

const isObject = (o) => !!o && typeof o === 'object' && !Array.isArray(o);

/**
 * The bytes at `path`, through ONE descriptor opened O_NONBLOCK (a FIFO cannot
 * park the open) that must fstat as a regular file: null for anything else and
 * for a file past `max` bytes, read or announced. THROWS when the open fails.
 */
function readRegularBytes(path, max) {
  const fd = openSync(path, constants.O_RDONLY | (constants.O_NONBLOCK || 0));
  try {
    const st = fstatSync(fd);
    if (!st.isFile() || st.size > max) return null;
    const buf = Buffer.alloc(max + 1);
    let n = 0;
    while (n < buf.length) {
      const got = readSync(fd, buf, n, buf.length - n, null);
      if (got === 0) break;
      n += got;
    }
    return n > max ? null : buf.subarray(0, n);
  } finally {
    try { closeSync(fd); } catch { /* gone */ }
  }
}

/**
 * What guards.json holds, as an object: empty when nothing is at the name.
 * THROWS, naming the file and quoting none of it, when something is there and
 * does not read as one (a link that leads nowhere included), and, reading
 * nothing, under an OMELETTE_HOME that is not absolute: a file there is the
 * directory's doctor stands in, not this install's.
 */
function readGuardsFile(env) {
  const noHome = homeError(env);
  if (noHome) throw new Error(noHome);
  const path = guardsPath(env);
  let bytes;
  try {
    bytes = readRegularBytes(path, GUARDS_READ_MAX);
  } catch (e) {
    if (e && e.code === 'ENOENT' && lstatSync(path, { throwIfNoEntry: false }) === undefined) return {};
    throw new Error(`${path} cannot be read (${(e && e.code) || 'error'})`);
  }
  if (bytes === null) throw new Error(`${path} is not a regular file of ${GUARDS_READ_MAX} bytes at most`);
  let parsed;
  try { parsed = JSON.parse(bytes.toString('utf8')); } catch { throw new Error(`${path} is not valid JSON`); }
  if (!isObject(parsed)) throw new Error(`${path} is not a JSON object`);
  return parsed;
}

/** The entries of a parsed guards.json; one whose key is not absolute or whose sha256 is not 64 lowercase hex digits is dropped. */
function validRecords(parsed) {
  const records = {};
  for (const [key, value] of Object.entries(parsed)) {
    if (!isAbsolute(key) || !isObject(value) || typeof value.sha256 !== 'string' || !SHA256.test(value.sha256)) continue;
    records[key] = { sha256: value.sha256, version: typeof value.version === 'string' ? value.version : '' };
  }
  return records;
}

/**
 * The records in the fleet home's guards.json: absent, not a regular file,
 * past GUARDS_READ_MAX, not JSON or not an object is no record at all, and an
 * invalid entry is dropped (validRecords). Never throws.
 * @returns {Record<string, { sha256: string, version: string }>}
 */
export function readGuardRecords(env = process.env) {
  try { return validRecords(readGuardsFile(env)); } catch { return {}; }
}

/**
 * Why guards.json, which is there, does not read — recordGuard refuses over it — or null: it reads, is absent, or the
 * fleet home is not absolute, which is the config's fault to report (homeError) and no fault of a file. Never throws.
 */
export function guardsFault(env = process.env) {
  if (homeError(env)) return null;
  try { readGuardsFile(env); return null; } catch (e) { return e.message; }
}

/** The keys a guard at `path` is recorded under: the resolved path, and its real path when that differs. */
export function guardKeys(path) {
  const keys = [resolve(path)];
  try {
    const real = realpathSync.native(path);
    if (real !== keys[0]) keys.push(real);
  } catch { /* nothing there yet: the resolved path alone */ }
  return keys;
}

/**
 * Records `text` — the bytes rendered for the guard at `path` — under each of
 * guardKeys(path), with `version`: the current records read, the keys set, the
 * whole object written (writeRecords). THROWS on any failure — and before
 * writing when guards.json is there and does not read as an object: a rewrite
 * would lose the record of every other project.
 */
export function recordGuard(path, text, version, env = process.env) {
  const noHome = homeError(env); // no file to mend: the variable is
  if (noHome) throw new Error(noHome);
  let records;
  try { records = validRecords(readGuardsFile(env)); }
  catch (e) { throw new Error(`${e.message}; nothing was written, so the other guards recorded in it are not lost — fix the file, or remove it and render each guard again`); }
  const sha256 = sha256Of(Buffer.from(text, 'utf8'));
  for (const key of guardKeys(path)) records[key] = { sha256, version };
  writeRecords(records, env);
}

/**
 * Drops the record of the guard that was at `path`, which is gone: under the
 * resolved path and the real one (its directory's, since the file has none any
 * more). Nothing recorded, nothing written. THROWS as recordGuard does.
 * @returns {boolean} whether there was a record to drop
 */
export function forgetGuard(path, env = process.env) {
  const records = validRecords(readGuardsFile(env));
  const keys = [resolve(path)];
  try { keys.push(join(realpathSync.native(dirname(path)), basename(path))); } catch { /* the directory is gone too */ }
  const held = keys.filter((key) => Object.hasOwn(records, key));
  if (!held.length) return false;
  for (const key of held) delete records[key];
  writeRecords(records, env);
  return true;
}

/**
 * The whole object to a tmp beside guards.json (`wx`, 0600: a file planted at
 * the tmp fails the write), renamed over it, which replaces a link at the name
 * rather than following it. THROWS, the tmp removed, on any failure.
 */
function writeRecords(records, env) {
  const home = fleetHome(env);
  const target = join(home, GUARDS_FILE);
  makeFleetHome(home);
  const tmp = `${target}.${process.pid}.${randomBytes(6).toString('hex')}.tmp`;
  const fd = openSync(tmp, 'wx', 0o600);
  let open = true;
  try {
    const buf = Buffer.from(`${JSON.stringify(records, null, 2)}\n`, 'utf8');
    for (let off = 0; off < buf.length;) off += writeSync(fd, buf, off, buf.length - off);
    closeSync(fd);
    open = false;
    renameSync(tmp, target);
  } catch (e) {
    if (open) { try { closeSync(fd); } catch { /* gone */ } }
    try { unlinkSync(tmp); } catch { /* gone */ }
    throw e;
  }
}

/**
 * Whether the guard at `path` is one this install recorded: 'absent' when
 * nothing is there; 'recorded' when its bytes (a regular file, 4 MiB at most,
 * read through one O_NONBLOCK descriptor) hash to the value guards.json holds
 * under any of guardKeys(path); 'unrecorded' otherwise.
 * @returns {'absent' | 'recorded' | 'unrecorded'}
 */
export function guardRecordState(path, env = process.env) {
  let bytes;
  try {
    bytes = readRegularBytes(path, GUARD_READ_MAX);
  } catch (e) {
    return e && (e.code === 'ENOENT' || e.code === 'ENOTDIR') ? 'absent' : 'unrecorded';
  }
  if (bytes === null) return 'unrecorded';
  const sha256 = sha256Of(bytes);
  const records = readGuardRecords(env);
  return guardKeys(path).some((key) => records[key]?.sha256 === sha256) ? 'recorded' : 'unrecorded';
}
