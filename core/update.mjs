/**
 * omelette-fleet :: core/update.mjs
 * "Is there a newer fleet?" — one unauthenticated GitHub call, cached on disk,
 * and never in the way of a tool call.
 *
 * THE RULES THIS FILE OBEYS, because an update check is the last thing that may
 * break a research run:
 *   - NEVER THROWS where a unit can see it. `cachedCheck` resolves with
 *     `{ latest: null, error }` on every failure — no network, DNS down, a rate
 *     limit, a proxy that answers HTML, a clock that went backwards. Only the
 *     lower-level `checkLatest` rejects, and only the CLI/`cachedCheck` call it.
 *   - NEVER BLOCKS. The startup hook (`announceUpdate`) is fire-and-forget: the
 *     MCP server is already serving before the request is even sent, and a
 *     2.5s AbortController deadline caps the whole exchange.
 *   - ONE ANSWER A DAY. `<home>/update-check.json` holds the last answer for
 *     24h; a fresh cache means no request at all. A check that failed is
 *     remembered there too, and not repeated for an hour.
 *   - OPT-OUT IS ABSOLUTE. OMELETTE_UPDATE_CHECK=0 (or false/off/no) wins over
 *     the config file, so an offline or air-gapped machine can silence it from
 *     the MCP server's own env block — the one place a project cannot reach.
 *
 * WHAT IS COMPARED: the package.json version of THIS checkout against the
 * `tag_name` of the repository's latest GitHub release. Nothing is downloaded
 * and nothing is executed — the answer is a string and a boolean.
 *
 * OMELETTE_PKG_ROOT relocates "this checkout" for tests only (see
 * bin/omelette-fleet.mjs): it is honoured by `packageRoot`, and therefore by
 * `detectInstall` and the `update` command, and by nothing else.
 */
import { randomBytes } from 'node:crypto';
import { closeSync, existsSync, openSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { fleetHome, fleetSettings } from './config.mjs';
import { makeFleetHome, readRegularFile } from './status.mjs';

export const RELEASES_URL = 'https://api.github.com/repos/adxd-og/omelette-fleet/releases/latest';
export const RELEASES_PAGE = 'https://github.com/adxd-og/omelette-fleet/releases/latest';
export const CHECK_FILE = 'update-check.json';
export const DEFAULT_TTL_MS = 24 * 60 * 60 * 1000;
export const DEFAULT_TIMEOUT_MS = 2500;
/** How long a failed check is not repeated. */
const FAILURE_TTL_MS = 60 * 60 * 1000;

/**
 * What a `latest` must look like to be believed — from GitHub or from the
 * cache file. Anything else is unknown: doctor prints `latest` as it is, and a
 * cache or a tag carrying `\u001b[2K` would otherwise reach the terminal
 * (1.4.0 D-2).
 */
export const VERSION_RE = /^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.]+)?$/;

/** This file lives in <root>/core, so the package root is one level up. */
const OWN_ROOT = dirname(dirname(fileURLToPath(import.meta.url)));

/** The package root — OMELETTE_PKG_ROOT (a test hook) wins when it is set. */
export function packageRoot(env = process.env) {
  return String(env.OMELETTE_PKG_ROOT || '').trim() || OWN_ROOT;
}

/** The version in <root>/package.json, or '0.0.0' when it cannot be read. */
export function currentVersion(root = packageRoot()) {
  try {
    const v = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version;
    return typeof v === 'string' && v.trim() ? v.trim() : '0.0.0';
  } catch {
    return '0.0.0';
  }
}

/**
 * THIS package's version, read once at load. Deliberately not `currentVersion()`:
 * the OMELETTE_PKG_ROOT test hook must never change what a running MCP server
 * reports about itself in `initialize`.
 */
export const VERSION = currentVersion(OWN_ROOT);

/**
 * -1 / 0 / 1 for "x.y.z" strings. A leading "v" is ignored and anything that is
 * not a number (a missing part, `1.2.3-rc1`, garbage) counts as 0 — a version
 * we cannot read must never be reported as NEWER than what is installed.
 */
export function compareSemver(a, b) {
  const parts = (v) => {
    const raw = String(v == null ? '' : v).trim().replace(/^v/i, '').split('.');
    return [0, 1, 2].map((i) => {
      const n = Number(raw[i]);
      return Number.isFinite(n) ? n : 0;
    });
  };
  const x = parts(a);
  const y = parts(b);
  for (let i = 0; i < 3; i++) {
    if (x[i] < y[i]) return -1;
    if (x[i] > y[i]) return 1;
  }
  return 0;
}

/** The first `x.y.z` in a vendor CLI's `--version` line, or null. */
export function cliVersionOf(line) {
  const m = /(\d+)\.(\d+)\.(\d+)/.exec(String(line ?? ''));
  return m ? `${m[1]}.${m[2]}.${m[3]}` : null;
}

/**
 * What doctor's `version` line says about a vendor CLI (1.14.7): `note`, appended to the line, when the installed
 * version is above `measured` — the one this release was measured on; `problem` when it is below `floor.version`, the
 * oldest one whose flags the unit passes. A line with no `x.y.z` changes nothing. Newer is never a problem: the CLIs
 * update themselves, by the operator's policy.
 * @param {string} line the version probe's line
 * @param {{cli: string, measured?: string|null, floor?: {version: string, need: string}|null}} o
 * @returns {{note: string, problem: string|null}}
 */
export function cliVersionMarks(line, { cli, measured = null, floor = null } = {}) {
  const v = cliVersionOf(line);
  if (!v) return { note: '', problem: null };
  return {
    note: measured && compareSemver(v, measured) > 0 ? ` · newer than measured ${measured}: read its changelog for changed defaults` : '',
    problem: floor && floor.version && compareSemver(v, floor.version) < 0 ? `${cli} older than ${floor.version}: ${floor.need}` : null,
  };
}

/** Reject as soon as the deadline fires, even for a fetch that ignores the signal. */
function withDeadline(promise, signal, timeoutMs) {
  const aborted = () => new Error(`update check timed out after ${timeoutMs}ms`);
  return Promise.race([
    promise,
    new Promise((_, reject) => {
      if (signal.aborted) { reject(aborted()); return; }
      signal.addEventListener('abort', () => reject(aborted()), { once: true });
    }),
  ]);
}

/**
 * One live call to the GitHub releases API. THROWS on anything unusable — a
 * network failure, a non-2xx answer, a body that is not JSON, a tag that is not
 * a version. Callers that must not fail use `cachedCheck` instead.
 *
 * @param {{current:string, fetchImpl?:Function, timeoutMs?:number, userAgent?:string}} o
 * @returns {Promise<{current:string, latest:string, behind:boolean, url:string}>}
 */
export async function checkLatest({
  current, fetchImpl = globalThis.fetch, timeoutMs = DEFAULT_TIMEOUT_MS, userAgent,
} = {}) {
  if (typeof fetchImpl !== 'function') throw new Error('update check: no fetch implementation available');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), Math.max(1, Number(timeoutMs) || DEFAULT_TIMEOUT_MS));
  // An update check must never hold the process open by itself.
  if (timer.unref) timer.unref();
  try {
    const res = await withDeadline(fetchImpl(RELEASES_URL, {
      signal: controller.signal,
      redirect: 'follow',
      headers: {
        Accept: 'application/vnd.github+json',
        'User-Agent': userAgent || `omelette-fleet/${current || '0.0.0'}`,
      },
    }), controller.signal, timeoutMs);
    if (!res || typeof res !== 'object') throw new Error('update check: empty response');
    if (res.ok === false) throw new Error(`update check: GitHub answered ${res.status}${res.statusText ? ` ${res.statusText}` : ''}`);
    const body = await withDeadline(res.json(), controller.signal, timeoutMs);
    const tag = body && typeof body === 'object' ? (body.tag_name || body.name) : null;
    const latest = String(tag == null ? '' : tag).trim().replace(/^v/i, '');
    if (!VERSION_RE.test(latest)) throw new Error(`update check: unusable release tag ${JSON.stringify(tag == null ? null : String(tag))}`);
    const url = body && typeof body.html_url === 'string' && body.html_url ? body.html_url : RELEASES_PAGE;
    return { current, latest, behind: compareSemver(current, latest) < 0, url };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Read through one O_NOFOLLOW | O_NONBLOCK fd that must fstat as a regular file
 * (core/status.mjs `readRegularFile`): a link to a FIFO at the cache's name
 * would otherwise block the read inside server start, and no catch interrupts that.
 * @returns {{checkedAt:number|null, latest:string|null, url:string, failedAt:number|null}|null}
 *   checkedAt: when the last answer came; null when the file holds none, only
 *   failedAt, when the last check failed. Null: no cache.
 */
function readCache(file) {
  try {
    const text = readRegularFile(file);
    if (text === null) return null;
    const raw = JSON.parse(text);
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    const checkedAt = Number(raw.checkedAt);
    const latest = typeof raw.latest === 'string' ? raw.latest.trim() : '';
    const failedAt = Number.isFinite(raw.failedAt) ? raw.failedAt : null;
    if (!Number.isFinite(checkedAt) || !latest) return failedAt === null ? null : { checkedAt: null, latest: null, url: RELEASES_PAGE, failedAt };
    // A fresh cache whose `latest` is not a version stays a cache — no request
    // until it expires — but its answer is unknown, never the string.
    return { checkedAt, latest: VERSION_RE.test(latest) ? latest : null, url: typeof raw.url === 'string' && raw.url ? raw.url : RELEASES_PAGE, failedAt };
  } catch {
    return null; // absent, unreadable or garbage — all mean "no cache"
  }
}

/**
 * tmp + rename, 0600: a half-written cache would be read as garbage on the next
 * start. The tmp name is unpredictable and opened O_EXCL (`wx`), so a file or
 * link planted at it fails the open instead of being followed — and a tmp we
 * did not create is never removed. renameSync replaces a symlink at the cache's
 * own name with our regular file rather than following it — that is the intent.
 */
function writeCache(file, data) {
  let tmp = null;
  let fd = null;
  try {
    makeFleetHome(dirname(file));
    const name = `${file}.${process.pid}.${randomBytes(6).toString('hex')}.tmp`;
    fd = openSync(name, 'wx', 0o600);
    tmp = name; // ours from here on: any later failure removes it
    writeFileSync(fd, JSON.stringify(data, null, 2) + '\n');
    closeSync(fd);
    fd = null;
    renameSync(tmp, file);
    return true;
  } catch {
    if (fd !== null) { try { closeSync(fd); } catch { /* gone */ } }
    if (tmp !== null) { try { unlinkSync(tmp); } catch { /* gone */ } }
    return false; // a cache we cannot write is a slower check, not a failure
  }
}

/**
 * The check every caller should use. NEVER THROWS and never fetches more often
 * than the TTL, or within an hour of a fetch that failed. A failed fetch keeps
 * the previous answer and returns it, with `error` beside it — a rate limit at
 * 09:00 must not cost the answer that was already good at 08:00. `ttlMs` 0 asks
 * every time and wants the live answer: its failure is `latest: null`, and
 * leaves the file alone. Under a home that is not an absolute path there is no
 * cache to read or write: it would lie in whatever directory this was started in.
 *
 * @param {{home?:string, current:string, ttlMs?:number, fetchImpl?:Function,
 *          now?:(()=>number)|number, timeoutMs?:number, userAgent?:string}} o
 * @returns {Promise<{current:string, latest:string|null, behind:boolean, url?:string,
 *                    cached?:boolean, checkedAt?:number, error?:string}>}
 *   checkedAt: when the held answer came; with `error` beside it, `latest` is that old answer.
 */
export async function cachedCheck({
  home, current, ttlMs = DEFAULT_TTL_MS, fetchImpl, now, timeoutMs, userAgent,
} = {}) {
  try {
    const dir = home || fleetHome();
    const file = isAbsolute(dir) ? join(dir, CHECK_FILE) : null;
    const at = typeof now === 'function' ? Number(now()) : (Number.isFinite(now) ? Number(now) : Date.now());
    const stamp = Number.isFinite(at) ? at : Date.now();
    const ttl = Number.isFinite(Number(ttlMs)) ? Number(ttlMs) : DEFAULT_TTL_MS;

    const cached = file && readCache(file);
    // A cache stamped in the future (a clock that moved) is stale, not eternal.
    const within = (since, ms) => since !== null && stamp >= since && stamp - since < ms;
    const answer = (held) => ({
      current,
      latest: held.latest,
      behind: held.latest ? compareSemver(current, held.latest) < 0 : false,
      url: held.url,
      cached: true,
      checkedAt: held.checkedAt,
    });
    if (cached && within(cached.checkedAt, ttl)) return answer(cached);
    if (cached && ttl > 0 && within(cached.failedAt, FAILURE_TTL_MS)) {
      return { ...answer(cached), error: 'the last update check failed less than an hour ago' };
    }

    let fresh;
    try {
      fresh = await checkLatest({ current, fetchImpl, timeoutMs, userAgent });
    } catch (e) {
      if (!(ttl > 0) || !file) throw e;
      // Read again: another server may have got its answer while this one waited.
      const held = readCache(file);
      if (held && within(held.checkedAt, ttl)) return answer(held);
      const good = held && held.latest ? { checkedAt: held.checkedAt, latest: held.latest, url: held.url } : {};
      writeCache(file, { ...good, failedAt: stamp });
      if (!held || !held.latest) throw e;
      return { ...answer(held), error: (e && e.message) || String(e) };
    }
    if (file) writeCache(file, { checkedAt: stamp, latest: fresh.latest, url: fresh.url });
    return { ...fresh, cached: false };
  } catch (e) {
    return { current, latest: null, behind: false, error: (e && e.message) || String(e) };
  }
}

const OFF_WORDS = new Set(['0', 'false', 'off', 'no']);

/**
 * Is the check allowed to run at all? The env switch is the hard one — it is
 * set on the machine, outside every project — and the config key is the soft
 * one. Anything else (unset, "1", nonsense) leaves the default in force.
 *
 * @param {{env?:object, config?:{updateCheck?:boolean}}} o
 *   config: a `fleetSettings()` result (or anything with `updateCheck`); read
 *   from the fleet config file when omitted.
 */
export function updateCheckEnabled({ env = process.env, config } = {}) {
  const raw = String(env.OMELETTE_UPDATE_CHECK == null ? '' : env.OMELETTE_UPDATE_CHECK).trim().toLowerCase();
  if (raw && OFF_WORDS.has(raw)) return false;
  const settings = config && typeof config === 'object' ? config : fleetSettings(env);
  return settings.updateCheck !== false;
}

/** 'git' for a checkout that can be pulled, 'npm' for an installed package. */
export function detectInstall(pkgRoot = packageRoot()) {
  return existsSync(join(pkgRoot, '.git')) ? 'git' : 'npm';
}

/**
 * The startup hook, extracted so it can be tested without stdin/stdout. Logs at
 * most ONE line, and only when there really is something newer. RESOLVES ON
 * EVERY PATH — `startUnit` attaches `.then` only, so a rejection here would
 * become an unhandled rejection in a live MCP server.
 */
export async function announceUpdate({ home, current, env = process.env, log = () => {}, fetchImpl, now, ttlMs } = {}) {
  try {
    if (!updateCheckEnabled({ env })) return null;
    const r = await cachedCheck({ home, current, fetchImpl, now, ttlMs });
    if (r && r.behind && r.latest) {
      log(`update: omelette-fleet ${r.latest} is available (you run ${current}) — run \`omelette-fleet update\``);
    }
    return r;
  } catch {
    return null; // an update check is never a reason for a unit to misbehave
  }
}
