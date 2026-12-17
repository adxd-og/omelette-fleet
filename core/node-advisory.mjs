/**
 * omelette-fleet :: core/node-advisory.mjs
 * The one Node release `doctor` warns about: CVE-2026-143945, JSON.parse
 * memory corruption on certain deeply nested, malformed documents
 * (https://nodejs.org/en/blog/vulnerability/december-2026-json-parse-vulnerability).
 * The units parse vendor CLI output with JSON.parse, and catching the
 * SyntaxError does not help: the process goes on with corrupted memory.
 * Pure: it reads the version string it is given, never process.version itself.
 */

/**
 * @param {*} version a string like process.version ('v26.15.0')
 * @returns {string|null} the warning text on an affected version, else null
 */
export function nodeAdvisory(version) {
  if (typeof version !== 'string') return null;
  let fixed = null;
  const v26 = /^v?26\.(\d+)\.(\d+)/.exec(version);
  if (v26) {
    const minor = Number(v26[1]);
    const patch = Number(v26[2]);
    if (minor < 15 || (minor === 15 && patch < 1)) fixed = '26.15.1';
  }
  const alpha27 = /^v?27\.0\.0-alpha\.(\d+)\.(\d+)\.(\d+)/.exec(version);
  if (alpha27 && Number(alpha27[1]) === 0 && Number(alpha27[2]) < 4) fixed = '27.0.0-alpha.0.4.0';
  if (!fixed) return null;
  return `${version} has CVE-2026-143945 (JSON.parse memory corruption, critical) — upgrade to ${fixed} or newer, then restart the sessions that run the units`;
}
