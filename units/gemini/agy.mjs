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
];

/**
 * Does one line say it: the word `quota` with exceeded, exhausted or reached on either side of it, or `limit` after it? Each
 * word is looked for by itself: one pattern over two of them with `.*` between goes over the line again from every one it
 * starts at, and a long line then holds the whole server.
 */
function lineSaysExhausted(line) {
  const quota = line.search(/\bquota\b/i);
  return quota >= 0 && (/\b(?:exceeded|exhausted|reached)\b/i.test(line) || /\blimit\b/i.test(line.slice(quota)));
}

/** The hard kill sits this far above `--print-timeout`, so agy reports its own timeout first. */
export const HARD_KILL_GRACE_MS = 60000;

/** The JSON object `text` is, whole, or null. */
function objectIn(text) {
  if (text[0] !== '{') return null;
  try { return JSON.parse(text); } catch { return null; }
}

/** Does this object, found among other lines, have one of agy's words (SUCCESS, ERROR, TIMEOUT) as its `status`? */
const hasStatusWord = (o) => !!o && typeof o.status === 'string' && /^[A-Z][A-Z_]*$/.test(o.status);

/** Is it agy's own? It has an answer, an error text or a conversation beside that status: a reply a plain text quotes (`{"status":"OK"}`) and a log line have not. */
const isEnvelope = (o) => hasStatusWord(o) && ['response', 'error', 'conversation_id'].some((k) => typeof o[k] === 'string');

/** Is it a failed run with nothing but an error object beside its status? */
const isErrorObject = (o) => hasStatusWord(o) && !!o.error && typeof o.error === 'object';

/** Is it one that says nothing but how the run ended? Only these words, and only where the output opens or ends on it (parseAgyResult): with text on both sides it is one the text quotes. */
const isBareStatus = (o) => !!o && Object.keys(o).length === 1 && ['SUCCESS', 'ERROR', 'TIMEOUT'].includes(o.status);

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
 * plain text. One that holds a `status` alone, which must open the output or end
 * it, or an error object beside it, is taken only where no fuller one is found:
 * a line of a log may read like it, and the answer stands in the other.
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
  let lesser = null;
  for (const i of openers.slice(-OPENERS_MAX).reverse()) {
    const close = lines.findIndex((l, k) => k > i && l[0] === '}');
    for (const end of [i, close, lines.length - 1]) {
      const o = end < i ? null : objectIn(lines.slice(i, end + 1).join('\n'));
      if (isEnvelope(o)) return o;
      if (isErrorObject(o) || ((i === 0 || end === lines.length - 1) && isBareStatus(o))) lesser ??= o;
    }
  }
  return lesser;
}

/**
 * Where agy's JSON envelope says how a run ended, as against `response`, what the model wrote: agy's changelog names
 * `error` (1.5.22) and `finished_reason` (1.4.11). `error` is read whatever its shape, whole up to FIELD_MAX.
 */
const ERROR_FIELDS = ['status', 'error', 'finished_reason'];

/** The most characters read of one of these fields: its first and its last half of them. What stands between is not read: a refusal or an empty quota named only there goes unseen. */
const FIELD_MAX = 64 * 1024;

/**
 * `s` within FIELD_MAX. A word the cut opened goes with what was cut: the end of a URL or of the home has nothing left by
 * which it would be hidden. A first half that is one word stays.
 */
function bounded(s) {
  if (s.length <= FIELD_MAX) return s;
  const head = s.slice(0, FIELD_MAX / 2);
  const tail = s.slice(-FIELD_MAX / 2);
  // From the end back: a pattern for the last whitespace would start again at each one before it.
  let lastSpace = head.length - 1;
  while (lastSpace >= 0 && !/\s/.test(head[lastSpace])) lastSpace--;
  const firstSpace = tail.search(/\s/);
  return `${lastSpace < 0 ? head : head.slice(0, lastSpace)}\n[...]${firstSpace < 0 ? '' : `\n${tail.slice(firstSpace + 1)}`}`;
}

/** An envelope's field as text, bounded here, before any pattern reads it; '' when it is absent or empty. */
const fieldText = (v) => bounded(typeof v === 'string' ? v : v ? JSON.stringify(v) : '');

/** What the envelope's error fields say (`fields`: these alone), a line each; '' with no envelope. */
export const errorFieldsOf = (parsed, fields = ERROR_FIELDS) => (parsed ? fields.map((k) => fieldText(parsed[k])).filter(Boolean) : []).join('\n');

/** agy's words for a refused tool call (in an envelope's error printed as JSON its quotes are escaped), and the advice it adds, which can stand without them (docs/SECURITY.md). */
const REFUSED = /required the \\?"[^"\n]+" permission/;
const RULE_ADVICE = /allow-rule under permissions\.allow/;

/** Does this text name a refused tool call? `strict`: in agy's words for it, not by the advice alone. */
export const saysRefused = (text, { strict = false } = {}) => REFUSED.test(text) || (!strict && RULE_ADVICE.test(text));

/** Which of `lines` names a refused tool call: the last in agy's words for it, else the last with its advice; -1 for none. */
export function refusalAt(lines) {
  const said = lines.findLastIndex((l) => REFUSED.test(l));
  return said >= 0 ? said : lines.findLastIndex((l) => RULE_ADVICE.test(l));
}

/** The first `n` characters of a text, or with `n` under zero its last ones, with no half of a character at either end. */
export const part = (text, n) => (n < 0 ? text.slice(n) : text.slice(0, n)).replace(/^[\udc00-\udfff]|[\ud800-\udbff]$/g, '');

/** What is shown of a line that names a refused tool call, at most `n` characters: its beginning, or, where agy's words for the refusal do not end in that, the part round them. */
export function refusalShown(line, n) {
  const said = REFUSED.exec(line) || RULE_ADVICE.exec(line);
  if (!said || said.index + said[0].length <= n) return part(line, n);
  const before = Math.max(0, Math.floor((n - said[0].length) / 2));
  return part(line.slice(Math.min(said.index - before, line.length - n)), n);
}

/** Why an allow rule of the operator's is no way out of a refusal, for an error and an answer alike. */
export const OWN_LIST = 'the unit runs agy under its own allow list: an allow-rule in settings.json changes nothing here';

/**
 * Why a run did not end well, in agy's own words, each made safe by `safe`: `refusal`, the whole text that names a
 * refused tool call (stderr, else the envelope's `error`); without one `envelope`, its `error` or `finished_reason`,
 * and `stderr`. Beside an `error` stderr is left out; a `finished_reason` is one word, so stderr stays with it. The
 * status is in none of them: the messages name it.
 */
export function reasonOf(parsed, stderr, safe) {
  const [err, error, finished] = [stderr, parsed && parsed.error, parsed && parsed.finished_reason].map((v) => safe(fieldText(v)).trim());
  const refusal = [err, error].find((text) => saysRefused(text));
  if (refusal !== undefined) return { refusal, envelope: '', stderr: '' };
  return { refusal: '', envelope: error || finished, stderr: error ? '' : err };
}

/** The most bytes of a stdout with no envelope that are an error message: one is short, an answer that was paid for is not. */
const ERROR_TEXT_MAX = 2048;

/** Is a stdout with no envelope, whole, short enough to be agy's error message? */
export const isMessage = (stdout) => Buffer.byteLength(stdout, 'utf8') <= ERROR_TEXT_MAX;

/** Does this text say the quota is empty? For what a run says of itself, a successful turn included — never for an answer (adapter.mjs, QUOTA; test.mjs, readRound). */
export const saysExhausted = (text) => EXHAUSTED_PATTERNS.some((re) => re.test(text)) || text.split(/[\n\r\u2028\u2029]/).some(lineSaysExhausted);

/** What agy prints when it cannot sign in. */
const SIGN_IN = /authentication required/i;

/**
 * A URL of any scheme (`https://`, `wss://`, `file://`…), to the next whitespace. The scheme is looked for 31 characters back and
 * no more: without a bound a long run of letters is read again from each of them. A longer run before `://` loses at most
 * its last 31 characters with the URL, and is no URL where those hold no letter.
 */
export const URL_RE = /[a-z][a-z0-9+.-]{0,30}:\/\/\S+/gi;

/** `s` without the brackets and stops at its end; from the end back, since `[…]+$` starts again at each of them inside it. */
function withoutEndStops(s) {
  let end = s.length;
  while (end > 0 && ')].,;:!?'.includes(s[end - 1])) end--;
  return s.slice(0, end);
}

/** Does this text hold agy's sign-in phrase? */
export const saysSignIn = (text) => SIGN_IN.test(text);

/**
 * Does this text hold a sign-in URL: its host accounts.google.com or, unless `ownHost`, `oauth` in its path or query?
 * A path that ends in `/token` is where a signed-in CLI refreshes its token: named in an error, it is a request that
 * failed, not a page to sign in on.
 */
export function holdsSignInUrl(text, { ownHost = false } = {}) {
  return (text.match(URL_RE) || []).some((m) => {
    try {
      // Up to a quote, and without the stop after it: Go writes `Post "https://…/token": dial tcp …`.
      const u = new URL(withoutEndStops(m.split(/["'`<>\\]/)[0]));
      if (/\/token\/?$/i.test(u.pathname)) return false;
      return u.hostname.toLowerCase() === 'accounts.google.com' || (!ownHost && /oauth/i.test(`${u.pathname}${u.search}`));
    } catch { return false; }
  });
}
