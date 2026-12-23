/**
 * omelette-fleet :: units/gemini/agy.mjs
 * What every agy run of the Gemini unit reads off the CLI, shared by the
 * adapter's tools (adapter.mjs) and gemini_test (test.mjs): agy's
 * `--output-format json` envelope with its error fields, the strings that mean
 * the quota is empty or the sign-in failed, and the grace the process-group
 * kill leaves above `--print-timeout`. Its own module so test.mjs never imports the adapter, which imports test.mjs.
 *
 * Zero deps.
 */

/** Exhaustion strings => quota is empty (saysExhausted). */
const EXHAUSTED_PATTERNS = [
  /RESOURCE_EXHAUSTED/i,
  /exhausted your (?:current )?quota/i,
  /\bquota\b.*\b(exceeded|exhausted|reached|limit)\b/i,
  /\b(exceeded|exhausted|reached)\b.*\bquota\b/i,
];

/** The hard kill sits this far above `--print-timeout`, so agy reports its own timeout first. */
export const HARD_KILL_GRACE_MS = 60000;

/** The JSON object `text` is, whole, or null. */
function objectIn(text) {
  if (text[0] !== '{') return null;
  try { return JSON.parse(text); } catch { return null; }
}

/** Is this object, found among other lines, agy's own? It has one of agy's words (SUCCESS, ERROR, TIMEOUT) as its `status`, and an answer, an error or a conversation beside it: a reply a plain text quotes (`{"status":"OK"}`) and a log line have not. */
const isEnvelope = (o) => !!o && typeof o.status === 'string' && /^[A-Z][A-Z_]*$/.test(o.status) && ['response', 'error', 'conversation_id'].some((k) => typeof o[k] === 'string');

/** The most objects looked at, from the end: each look may read the rest of the output. */
const OPENERS_MAX = 100;

/**
 * Parse agy's `--output-format json` payload, or null when stdout holds none.
 * An object that is the whole output is the envelope. Among other lines (a
 * notice before it or after it) it is the LAST one that starts a line and ends
 * one: on that line, at the next line that starts with `}` (a pretty print), or
 * at the end. Only an unindented line starts one, and agy escapes the line
 * breaks of its answer, so an object nested in the envelope or quoted in its
 * `response` is never taken for it; nor is one in a Markdown code block of a
 * plain text.
 * The output cap keeps the TAIL, so an over-cap run arrives with the envelope's
 * start cut off. Null therefore means one of two things, and only the run's
 * `capped` flag tells them apart: a CLI that printed plain text (fail open to
 * it) or an envelope the cap cut open (throw — see interpretAgy).
 */
export function parseAgyResult(out) {
  const s = String(out || '').trim();
  const whole = objectIn(s);
  if (whole) return whole;
  const lines = s.split('\n');
  const openers = [];
  let fenced = false;
  lines.forEach((l, i) => {
    if (/^ {0,3}(?:```|~~~)/.test(l)) fenced = !fenced;
    else if (!fenced && l[0] === '{') openers.push(i);
  });
  for (const i of openers.slice(-OPENERS_MAX).reverse()) {
    const close = lines.findIndex((l, k) => k > i && l[0] === '}');
    for (const end of [i, close, lines.length - 1]) {
      const o = end < i ? null : objectIn(lines.slice(i, end + 1).join('\n'));
      if (isEnvelope(o)) return o;
    }
  }
  return null;
}

/**
 * Where agy's JSON envelope says how a run ended, as against `response`, what the model wrote: agy's changelog names
 * `error` (1.5.22) and `finished_reason` (1.4.11). `error` is read whole, whatever its shape.
 */
const ERROR_FIELDS = ['status', 'error', 'finished_reason'];

/** What the envelope's error fields say, a line each; '' with no envelope. */
export const errorFieldsOf = (parsed) => (parsed ? ERROR_FIELDS.map((k) => parsed[k]).filter(Boolean) : [])
  .map((v) => (typeof v === 'string' ? v : JSON.stringify(v))).join('\n');

/** The most bytes of a stdout with no envelope that are an error message: one is short, an answer that was paid for is not. */
const ERROR_TEXT_MAX = 2048;

/** Is a stdout with no envelope, whole, short enough to be agy's error message? */
export const isMessage = (stdout) => Buffer.byteLength(stdout, 'utf8') <= ERROR_TEXT_MAX;

/** Does this text say the quota is empty? For what a run says of itself, a successful turn included — never for an answer (adapter.mjs, QUOTA; test.mjs, readRound). */
export const saysExhausted = (text) => EXHAUSTED_PATTERNS.some((re) => re.test(text));

/** What agy prints when it cannot sign in, and any URL. */
const SIGN_IN = /authentication required/i;
const URL_RE = /[a-z][a-z0-9+.-]*:\/\/\S+/gi;

/** Does this text hold agy's sign-in phrase? */
export const saysSignIn = (text) => SIGN_IN.test(text);

/** Does this text hold a sign-in URL: its host accounts.google.com or, unless `ownHost`, `oauth` in its path or query? */
export function holdsSignInUrl(text, { ownHost = false } = {}) {
  return (text.match(URL_RE) || []).some((m) => {
    try {
      const u = new URL(m);
      return u.hostname.toLowerCase() === 'accounts.google.com' || (!ownHost && /oauth/i.test(`${u.pathname}${u.search}`));
    } catch { return false; }
  });
}
