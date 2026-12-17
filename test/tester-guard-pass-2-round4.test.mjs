/**
 * omelette-fleet :: test/tester-guard-pass-2-round4.test.mjs
 * Guard pass 2, fix round 4 (what a `-J` that no word is hands, what a pair is spent by), the tester's rows. Each refused or
 * passing row of the first test ran on 2026-12-17/18 in /bin/bash 3.2.57 and /bin/zsh 5.9 with macOS' /usr/bin/xargs, real
 * find and rm, in a throwaway copy of a project holding `.omelette/backlog.md` (tester-round3-oracle.mjs, evidence
 * .omelette/evals/checks/2026-12-16/guard-pass-2/tester-round4-*): a REFUSED row removed the backlog in both shells, a
 * PASSING row left it. Every row is fired at the rendered guard as Claude Code fires it (a child process, the event on
 * stdin, exit 2 refuses); no test runs a shell or reads the guard's text.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { HOOK_FILES, renderHookFile } from '../core/rules.mjs';

const B = '.omelette/backlog.md';
const CURATED = (file) => `${file} is appended to, never rewritten; to replace it on purpose, move it first`;
const CODER = 'omelette-coder';

/** The guard as `rules --hooks` writes it; `proj` holds every curated file. */
function sandbox() {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'omelette-guard-pass-2-round4-')));
  const guard = join(root, 'omelette-guard.mjs');
  writeFileSync(guard, renderHookFile(HOOK_FILES[0], '1.2.3'));
  const proj = join(root, 'proj');
  for (const dir of [join(proj, '.omelette', 'reports'), join(proj, 'src'), join(root, 'home')]) mkdirSync(dir, { recursive: true });
  writeFileSync(join(proj, '.omelette', 'backlog.md'), '# backlog\n');
  writeFileSync(join(proj, '.omelette', 'ledger-x.md'), '# ledger x\nbranch: main\n');
  writeFileSync(join(proj, 'src', 'a.js'), 'x\n');
  return { guard, proj, env: { PATH: process.env.PATH, HOME: join(root, 'home') } };
}

const fire = (s, agent, command, timeout = 30000) => {
  const event = { hook_event_name: 'PreToolUse', tool_name: 'Bash', cwd: s.proj, tool_input: { command }, ...(agent ? { agent_type: agent } : {}) };
  const t = Date.now();
  const r = spawnSync(process.execPath, [s.guard], { input: JSON.stringify(event), encoding: 'utf8', cwd: s.proj, timeout, env: s.env });
  return { status: r.status, signal: r.signal, stderr: (r.stderr || '').trim(), ms: Date.now() - t };
};

/** Every row `[command, sentence]` is asked as `agent` (none: the main session); each answered otherwise is named. */
function asked(s, agent, list) {
  const wrong = [];
  for (const [command, sentence] of list) {
    const r = fire(s, agent, command, 20000);
    assert.equal(r.signal, null, `the guard hung on ${JSON.stringify(command)}`);
    if (r.status !== (sentence ? 2 : 0) || r.stderr !== sentence) wrong.push(`${JSON.stringify(command)} (${agent || 'main session'}) → ${r.status} ${r.stderr}`);
  }
  assert.deepEqual(wrong, []);
}

const both = (s, list) => { asked(s, undefined, list); asked(s, CODER, list); };
const SCRIPT = (inner) => `find .omelette -name backlog.md -exec sh -c '${inner}' _ {} ${String.fromCharCode(92)};`;

// A `-J` replaces a word that IS its placeholder; a word that only holds it (`xb`, `bx`, `b/x`) is no placeholder, and the names
// are appended (macOS xargs, the line `.omelette/backlog.md`: `-J b rm xb` runs `rm xb .omelette/backlog.md` — bash 3.2 and
// zsh 5.9 both removed the backlog on each refused row below, tester-round4-script-oracle.json). The implementer's rows
// pin it for a pipeline; the script reader (a `sh -c` script of a find) answered each of these as a placed name in a mutant
// that tests a word for HOLDING the placeholder, which no implementer test caught.
test('fix round 4: a `-J` placeholder that a word of the command only holds is no placeholder, in a pipeline and in a find script', () => {
  const s = sandbox();
  both(s, [
    [SCRIPT('echo "$1" | xargs -J b rm xb'), CURATED(B)],
    [SCRIPT('echo "$1" | xargs -J b rm bx'), CURATED(B)],
    [SCRIPT('echo "$1" | xargs -J b rm b/x'), CURATED(B)],
    [SCRIPT('echo "$1" | xargs -Ia -J b rm xb'), CURATED(B)],
    [SCRIPT('echo "$1" | xargs -J b rm'), CURATED(B)],
    [`echo ${B} | xargs -J b rm xb`, CURATED(B)],
    [`echo ${B} | xargs -J b rm bx`, CURATED(B)],
    [`xargs -J b rm xb <<< ${B}`, CURATED(B)],
    // …and where the last placeholder is an -I (which hands nothing when no word holds it), or the word IS the -J's, the backlog stays
    [SCRIPT('echo "$1" | xargs -J b -Ia rm b'), ''],
    [SCRIPT('echo "$1" | xargs -J c -Ib rm c'), ''],
    [`echo ${B} | xargs -J b -Ia rm b`, ''],
    [`echo ${B} | xargs -J c -Ib rm c`, ''],
    [`xargs -J c -Ib rm c <<< ${B}`, ''],
    // …and a `-J` placeholder a word holds that is not the first of the command's words is still the one the names replace
    // (`cp -f NAME /dev/null` leaves the backlog; a reading that appends the names there would refuse the row)
    [SCRIPT('echo "$1" | xargs -J b cp -f b /dev/null'), ''],
    [`echo ${B} | xargs -J b cp -f b /dev/null`, ''],
  ]);
});
