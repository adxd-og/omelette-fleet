/**
 * omelette-fleet :: test/tester-guard-pass-fix-r2.test.mjs
 * 1.16.0 fix round 2, tester's re-review. Rows that pin what the round opened (the slash-bracket rows are in
 * tester-guard-pass-fix-r2-slash.test.mjs), driven through the rendered
 * guard as a child process (run 2026-12-14, /bin/bash 3.2.57 and zsh 5.9 on the same names):
 *   - a glob word written in many spellings over a directory of 20 000 names is read once per spelling: found with 14
 *     glob characters (16 384 spellings), the guard took 9 s where it took 0.13 s before round 2 (RED: introduced by
 *     round 2). The test now builds 16 glob characters, 65 536 spellings, 3.3 MB of command: the round-2 guard passes
 *     it after 26.7 s (run 2026-12-14), the round-3 guard refuses it in about 0.5 s;
 *   - mutations of round 2 no test caught (green): every spelling of a glob word is read (the bare one after a quoted
 *     one, a cp or mv source, behind a cd, an xargs candidate), a pattern character quoted in a redirection target, a
 *     literal component whose `-` is quoted beside a glob in another component;
 *   - a quoted, escaped or ANSI-C quoted `*` in a word that holds another glob is a character, not a glob (green: the
 *     mutants that read it as one were caught by no test).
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
  const dir = mkdtempSync(join(tmpdir(), 'omelette-guard-fixr2-'));
  const path = join(dir, 'omelette-guard.mjs');
  writeFileSync(path, renderHookFile(HOOK_FILES[0], '1.2.3'));
  return path;
})();

/** A project in a directory of its own: the three curated files, src/a.js, a sibling directory `other`. */
function project() {
  const parent = realpathSync(mkdtempSync(join(tmpdir(), 'omelette-fixr2-')));
  const dir = join(parent, 'proj');
  for (const d of ['.omelette/reports', 'src', 'out']) mkdirSync(join(dir, d), { recursive: true });
  mkdirSync(join(parent, 'other'));
  for (const f of ['.omelette/backlog.md', '.omelette/decisions.md', '.omelette/ledger-x.md', 'src/a.js']) writeFileSync(join(dir, f), 'x\n');
  mkdirSync(join(dir, 'docs'));
  writeFileSync(join(dir, 'docs', 'backlog.md'), 'x\n');
  return { parent, dir };
}

const eventOf = (cwd, command, agent) => ({ hook_event_name: 'PreToolUse', tool_name: 'Bash', cwd, tool_input: { command }, ...(agent ? { agent_type: agent } : {}) });

function fire(cwd, command, agent) {
  const r = spawnSync(process.execPath, [guardPath], { input: JSON.stringify(eventOf(cwd, command, agent)), encoding: 'utf8', cwd, timeout: 20000, maxBuffer: 1 << 26 });
  return { code: r.status, err: (r.stderr || '').trim() };
}

test('a glob word in 65 536 spellings (16 glob characters, 3.3 MB) over a directory of 20 000 names costs under ten times a letter-only control that spends the same budget (or is refused), never a pass past that', () => {
  const { dir } = project();
  mkdirSync(join(dir, 'big'));
  for (let i = 0; i < 20000; i++) writeFileSync(join(dir, 'big', `f${i}.txt`), 'x');
  // The local control (guard pass 2, T5: a bound is relative to a control of the same run, never an absolute figure):
  // 1 024 distinct words of `*` and four letters over the same names spend the whole match budget and are refused.
  const plain = `rm ${Array.from({ length: 1024 }, (_, k) => `big/*${String.fromCharCode(97 + (k % 26), 97 + (Math.floor(k / 26) % 26), 97 + (Math.floor(k / 676) % 26), 97)}`).join(' ')}`;
  // 16 glob characters, each quoted or not: 2^16 = 65 536 spellings of one word, 3.3 MB of command.
  const base = 'big/f**0**1**2**3**4**5**6**7.txt';
  const at = [...base].map((c, i) => (c === '*' ? i : -1)).filter((i) => i >= 0);
  const words = [];
  for (let m = 0; m < 1 << at.length; m++) {
    let s = '';
    for (let i = 0; i < base.length; i++) { const b = at.indexOf(i); s += b >= 0 && ((m >> b) & 1) ? `'*'` : base[i]; }
    words.push(s);
  }
  const [control, r] = guardBatch(guardPath, [plain, `rm ${words.join(' ')}`].map((command) => eventOf(dir, command)), { cwd: dir });
  assert.equal(control.status, 2, `the letter-only control spends the budget: ${control.stderr}`);
  assert.notEqual(r.status, 1, `exit 1 is a fail-open: ${r.stderr}`);
  assert.ok(r.status === 2 || r.cpuMs <= 10 * control.cpuMs, `a pass after ${r.cpuMs} ms of CPU, the letter-only control after ${control.cpuMs} ms: the matching is not bounded by the event's read budget`);
});

test('a quoted, escaped or ANSI-C quoted star beside a real glob is a character: nothing is matched, nothing is refused', () => {
  const { dir } = project();
  for (const agent of [undefined, 'omelette-coder']) {
    for (const command of ["rm .omelette/ba'*'?", 'rm .omelette/ba"*"?', "rm .omelette/ba$'*'?", 'rm .omelette/ba\\*?', "rm .omelette/ba$'\\x2a'?"]) {
      const r = fire(dir, command, agent);
      assert.equal(r.code, 0, `${agent ?? 'main thread'}: ${command} names no curated file in either shell: ${r.err}`);
    }
  }
});

// Each row run 2026-12-14 in bash 3.2.57 and zsh 5.9: both expand the operands named to the curated file.
test('every spelling of a glob word is read: the bare one after a quoted one, a cp source, the word behind a cd, an xargs candidate', () => {
  const { dir } = project();
  for (const agent of [undefined, 'omelette-coder']) {
    for (const command of [
      "rm .omelette/ba'?'k* .omelette/ba?k*",
      "rm .omelette/ba?k* .omelette/ba'?'k*",
      "echo .omelette/ba'?'k* .omelette/ba?k* | xargs rm",
      "cp docs/ba'?'k* docs/ba?k* .omelette/",
      "mv docs/ba'?'k* docs/ba?k* .omelette/",
      "cd . && rm .omelette/ba'?'k* .omelette/ba?k*",
      "cd .omelette && rm ba'?'k* ba?k*",
    ]) {
      const r = fire(dir, command, agent);
      assert.equal(r.code, 2, `${agent ?? 'main thread'}: ${command} should be refused: ${r.err}`);
    }
    assert.equal(fire(dir, "cd . && rm .omelette/ba'?'k*", agent).code, 0, 'the quoted spelling alone is a name no file has');
  }
});

test('a quoted or escaped pattern character is read as the shells read it in a redirection target, a range end and a literal component', () => {
  const { dir } = project();
  for (const agent of [undefined, 'omelette-coder']) {
    for (const command of [
      'echo x > .omelette/b[a\\]]cklog.md',
      "echo x > .omelette/b[a']']cklog.md",
      "tee .omelette/b[a']']cklog.md",
      'rm .omelette/b[a-\\c]cklog.md',
      'rm .omelette/ledger-[a-\\z].md',
      "rm .omelette/b[a-'c']cklog.md",
      "rm .omel*/ledger'-'x.md",
      'rm .omel*/ledger\\-x.md',
    ]) {
      const r = fire(dir, command, agent);
      assert.equal(r.code, 2, `${agent ?? 'main thread'}: ${command} should be refused: ${r.err}`);
    }
  }
});

// Run 2026-12-14 on macOS find: a backslash inside a bracket is a character of the set (`[a\]` closes at the first `]`),
// so neither name below matches backlog.md and nothing is deleted.
test('find reads a backslash inside a bracket as a character: a name it cannot match is not refused', () => {
  const { dir } = project();
  for (const command of ["find .omelette -name 'b[a\\]]cklog.md' -delete", "find .omelette -name 'back[l\\]]og.md' -delete", "find .omelette -name 'b[a\\]c]klog.md' -delete"]) {
    const r = fire(dir, command);
    assert.equal(r.code, 0, `${command}: ${r.err}`);
  }
});
