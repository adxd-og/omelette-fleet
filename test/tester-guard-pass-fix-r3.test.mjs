/**
 * omelette-fleet :: test/tester-guard-pass-fix-r3.test.mjs
 * 1.16.0 fix round 3, tester's re-review. Rows that kill the mutants of round 3's two caches and of its per-comparison
 * charge that nothing else killed (run 2026-12-14 with scripts/mutants.mjs over every guard test file), driven through
 * the rendered guard as a child process (the bracket-cost row that pins a finding is in tester-guard-pass-fix-r3-brackets.test.mjs):
 *   - the walk cache is keyed by the compiled form of a word (walkKey): two words that compile alike in all but one
 *     part of it are two walks, so a command holding both is refused whichever comes first. Each pair below has one
 *     word that names a curated file and one that does not, and the part the key must carry: zsh's reading of a
 *     component, a `**` that is not a `*`, a negated bracket, a class, a range's end, a `?` that is not a `*`;
 *   - the refusal of the 65 536 spellings comes inside ten times a letter-only control of the same run (the mutant that charges a sixteenth of a step per comparison
 *     is caught by this row alone);
 *   - the `chars` cache (an entry's code points) has no row here: every mutant of it was caught by eight or more files.
 * No pair here is a spelling of one pattern: where two spellings compile to one walk the answer is the same either way
 * (the guard's own tests pin that), so none is asserted.
 * The events of a table share one process (fixtures/guard-batch.mjs), and so do a cost and its control, whose CPU times
 * are compared; the first two rows of the table start a guard each.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { HOOK_FILES, renderHookFile } from '../core/rules.mjs';
import { guardBatch } from './fixtures/guard-batch.mjs';

const guardPath = (() => {
  const dir = mkdtempSync(join(tmpdir(), 'omelette-guard-fixr3-'));
  const path = join(dir, 'omelette-guard.mjs');
  writeFileSync(path, renderHookFile(HOOK_FILES[0], '1.2.3'));
  return path;
})();

/** A project: `.omelette/` with backlog.md, decisions.md, ledger-x.md and a ledger named by an astral character; src/a.js. */
function project() {
  const parent = realpathSync(mkdtempSync(join(tmpdir(), 'omelette-fixr3-')));
  const dir = join(parent, 'proj');
  for (const d of ['.omelette/reports', 'src', 'out']) mkdirSync(join(dir, d), { recursive: true });
  for (const f of ['.omelette/backlog.md', '.omelette/decisions.md', '.omelette/ledger-x.md', '.omelette/ledger-\u{1F600}.md', 'src/a.js']) writeFileSync(join(dir, f), 'x\n');
  return dir;
}

const eventOf = (cwd, command, agent) => ({ hook_event_name: 'PreToolUse', tool_name: 'Bash', cwd, tool_input: { command }, ...(agent ? { agent_type: agent } : {}) });

/** The guard started as a process for each event, as Claude Code starts it. */
const started = (path, events, { cwd }) => events.map((event) => {
  const r = spawnSync(process.execPath, [path], { input: JSON.stringify(event), encoding: 'utf8', cwd, timeout: 10000 });
  assert.equal(r.signal, null, `the guard hung: ${r.stdout}${r.stderr}`);
  return r;
});

// `hit` names a curated file in bash 3.2 or zsh 5.9 (run 2026-12-14), `miss` names none, and both compile to one
// bash reading or to one walk but for the part named.
const PAIRS = [
  ['zsh reading', ".omelette/b'[!]'c*klog.md", '.omelette/b[!]c*klog.md'],
  ['deep `**` against `*`', '*/.omelette/ledger-x.md', '**/.omelette/ledger-x.md'],
  ['negated bracket', '.omelette/ledger-[!x\u{1F600}].md', '.omelette/ledger-[x\u{1F600}].md'],
  ['class', '.omelette/ledger-[[:digit:]].md', '.omelette/ledger-[[:alpha:]].md'],
  ['range end', '.omelette/ledger-[a-c].md', '.omelette/ledger-[a-z].md'],
  ['bracket members', '.omelette/ledger-[y].md', '.omelette/ledger-[x].md'],
  ['`?` against `*`', '.omelette/?ledger-x.md', '.omelette/*ledger-x.md'],
];

test('the walk cache keeps apart words that compile alike but name different files: the pair is refused in either order', () => {
  const dir = project();
  for (const agent of [undefined, 'omelette-coder']) {
    const who = agent ?? 'main thread';
    const rows = PAIRS.flatMap(([part, miss, hit]) => [
      [`rm ${miss}`, 0, `${who}, ${part}: ${miss} alone names no curated file`],
      [`rm ${hit}`, 2, `${who}, ${part}: ${hit} alone names a curated file`],
      ...[`rm ${miss} ${hit}`, `rm ${hit} ${miss}`, `rm -rf ${miss} ${hit}`, `echo x > ${miss} > ${hit}`].map((command) => [command, 2, `${who}, ${part}: ${command} should be refused`]),
    ]);
    const events = rows.map(([command]) => eventOf(dir, command, agent));
    const answers = [...started(guardPath, events.slice(0, 2), { cwd: dir }), ...guardBatch(guardPath, events.slice(2), { cwd: dir })];
    for (const [i, [, code, what]] of rows.entries()) assert.equal(answers[i].status, code, `${what}: ${answers[i].stderr}`);
  }
});

// The shape of round 3's finding: 65 536 spellings of one pattern whose reading is longer than every name it meets. Run
// 2026-12-14, the round-2 guard passed it after 26.7 s; the round-3 guard refuses it in about 0.5 s. The refusal itself
// has to come inside the hook's clock, or the command runs unguarded: a budget sixteen times larger answers the same
// refusal after about eight seconds, which a test asking only for exit 2 does not see.
test('65 536 spellings of one glob over 20 000 names are refused as too much to match, within ten times a letter-only control of the same run, for every caller', () => {
  const dir = project();
  mkdirSync(join(dir, 'big'));
  for (let i = 0; i < 20000; i++) writeFileSync(join(dir, 'big', `f${i}.txt`), 'x');
  const base = 'big/f**0**1**2**3**4**5**6**7.txt';
  const at = [...base].map((c, i) => (c === '*' ? i : -1)).filter((i) => i >= 0);
  const words = [];
  for (let m = 0; m < 1 << at.length; m++) {
    let s = '';
    for (let i = 0; i < base.length; i++) { const b = at.indexOf(i); s += b >= 0 && ((m >> b) & 1) ? `'*'` : base[i]; }
    words.push(s);
  }
  // The bound is relative to a local control of the same run (guard pass 2, T5), never an absolute figure: 1 024 distinct
  // words of `*` and four letters over the same names spend the whole match budget, for the same caller and writer.
  const plain = Array.from({ length: 1024 }, (_, k) => `big/*${String.fromCharCode(97 + (k % 26), 97 + (Math.floor(k / 26) % 26), 97 + (Math.floor(k / 676) % 26), 97)}`);
  for (const agent of [undefined, 'omelette-reviewer']) {
    for (const [make, shown] of [[(w) => `rm ${w.join(' ')}`, 'rm'], [(w) => `mv ${w.join(' ')} out/`, 'mv']]) {
      const who = agent ?? 'main thread';
      const [control, r] = guardBatch(guardPath, [plain, words].map((w) => eventOf(dir, make(w), agent)), { cwd: dir });
      assert.equal(control.status, 2, `${who}: the letter-only ${shown} control spends the budget: ${control.stderr}`);
      assert.match(control.stderr, /too much to match/, `${who}: the control's refusal names the budget`);
      assert.equal(r.status, 2, `${who}: ${shown} of the spellings: exit ${r.status}: ${r.stderr}`);
      assert.match(r.stderr, /too much to match/, `${who}: the refusal names the budget`);
      assert.ok(r.cpuMs <= 10 * control.cpuMs, `${who}: ${shown} refused after ${r.cpuMs} ms of CPU, the letter-only control after ${control.cpuMs} ms: past ten times`);
    }
  }
});
