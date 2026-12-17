/**
 * omelette-fleet :: test/tester-guard-pass-2-round3.test.mjs
 * Guard pass 2, fix round 3 (the placeholder xargs replaces, the substitutions of a word behind a closer), the tester's
 * rows. Each row ran on 2026-12-17 in /bin/bash 3.2.57 and /bin/zsh 5.9 with macOS' /usr/bin/xargs, real find, rm and sh,
 * in a throwaway copy of a project holding `.omelette/backlog.md` (tester-round3-oracle.mjs, evidence
 * .omelette/evals/checks/2026-12-16/guard-pass-2/tester-round3-*): a REFUSED row removed the backlog in both shells, a
 * PASSING row left it. Every row is fired at the rendered guard as Claude Code fires it (a child process, the event on
 * stdin, exit 2 refuses); no test runs a shell or reads the guard's text.
 *
 * The `-J` test pins what the tester found: the tree of round 3 answered 0 to each of its rows, and both the tree before
 * that round and HEAD (f30c242) refused them — the round loosened the guard; fix round 4 closed it.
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
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'omelette-guard-pass-2-round3-')));
  const guard = join(root, 'omelette-guard.mjs');
  writeFileSync(guard, renderHookFile(HOOK_FILES[0], '1.2.3'));
  const proj = join(root, 'proj');
  for (const dir of [join(proj, '.omelette', 'reports'), join(proj, 'src'), join(root, 'home')]) mkdirSync(dir, { recursive: true });
  writeFileSync(join(proj, '.omelette', 'backlog.md'), '# backlog\n');
  writeFileSync(join(proj, '.omelette', 'ledger-x.md'), '# ledger x\nbranch: main\n');
  writeFileSync(join(proj, 'src', 'a.js'), 'x\n');
  return { guard, proj, env: { PATH: process.env.PATH, HOME: join(root, 'home') } };
}

/** Every row `[command, sentence]` is asked as `agent` (none: the main session); each answered otherwise is named. */
function asked(s, agent, list) {
  const wrong = [];
  for (const [command, sentence] of list) {
    const event = { hook_event_name: 'PreToolUse', tool_name: 'Bash', cwd: s.proj, tool_input: { command }, ...(agent ? { agent_type: agent } : {}) };
    const r = spawnSync(process.execPath, [s.guard], { input: JSON.stringify(event), encoding: 'utf8', cwd: s.proj, timeout: 20000, env: s.env });
    assert.equal(r.signal, null, `the guard hung: ${r.stdout}${r.stderr}`);
    if (r.status !== (sentence ? 2 : 0) || (r.stderr || '').trim() !== sentence) wrong.push(`${JSON.stringify(command)} (${agent || 'main session'}) → ${r.status} ${(r.stderr || '').trim()}`);
  }
  assert.deepEqual(wrong, []);
}

const both = (s, list) => { asked(s, undefined, list); asked(s, CODER, list); };
const SCRIPT = (inner) => `find .omelette -name backlog.md -exec sh -c '${inner}' _ {} ${String.fromCharCode(92)};`;

// xargs replaces the placeholder of its LAST -I or -J and no other (macOS xargs, the line `hi`: `-Ia -Ib echo a b` prints
// `a hi`, `-Ib -Ia echo a b` and `-J b -Ia echo a b` print `hi b`; with `rm`, the backlog goes only where the placeholder
// the rm names is the last one).
test('fix round 3: xargs hands the names to the placeholder of its last -I or -J — the earlier ones are words', () => {
  const s = sandbox();
  both(s, [
    [`echo ${B} | xargs -Ia -Ib rm a`, ''],
    [`echo ${B} | xargs -Ib -Ia rm b`, ''],
    [`echo ${B} | xargs -I a -I b rm a`, ''],
    [`echo ${B} | xargs -J b -Ia rm b`, ''],
    [`echo ${B} | xargs -Ia -Ib -Ic rm a b`, ''],
    [`echo ${B} | xargs -t -Ia -n1 -Ib rm a`, ''],
    [`echo ${B} | env xargs -Ia -Ib rm a`, ''],
    [`echo ${B} | xargs -Ia -Ib env rm a`, ''],
    [`xargs -Ia -Ib rm a <<< ${B}`, ''],
    [SCRIPT('echo "$1" | xargs -Ia -Ib rm a'), ''],
    [SCRIPT('echo "$1" | xargs -Ib -Ia rm b'), ''],
    [`echo ${B} | xargs -Ia -Ib rm b`, CURATED(B)],
    [`echo ${B} | xargs -Ib -Ia rm a`, CURATED(B)],
    [`echo ${B} | xargs -I a -I b rm b`, CURATED(B)],
    [`echo ${B} | xargs -J b -Ia rm a`, CURATED(B)],
    [`echo ${B} | xargs -Ia -Ib -Ic rm c`, CURATED(B)],
    [`echo ${B} | xargs -t -Ia -n1 -Ib rm b`, CURATED(B)],
    [`echo ${B} | env xargs -Ia -Ib rm b`, CURATED(B)],
    [`echo ${B} | xargs -Ia -Ib env rm b`, CURATED(B)],
    [`xargs -Ia -Ib rm b <<< ${B}`, CURATED(B)],
    [SCRIPT('echo "$1" | xargs -Ib -Ia rm a'), CURATED(B)],
    [SCRIPT('echo "$1" | xargs -Ia -Ib rm b'), CURATED(B)],
  ]);
});

// A `-J` that comes last and names no word of the command appends the names, as an xargs with no placeholder does
// (macOS xargs: `-J b rm a` runs `rm a <name>`), where `-I` replaces nothing and appends nothing. The tree before fix
// round 3 refused each row below because it read the earlier `-Ia` too; round 3 read the last placeholder alone and
// answered 0 to each row — the backlog goes in bash 3.2 and zsh 5.9 (tester-round3-f-*) — and round 4 reads such a `-J`
// as appending the names. The lone `-J b rm a` passes in 1.16.0 too and is not a row here: the loosening was the earlier
// `-I` the guard stopped reading.
test('fix round 3: a last -J that the command does not hold appends the names, and the earlier -I no longer makes the row refused', () => {
  const s = sandbox();
  both(s, [
    [`echo ${B} | xargs -Ia -J b rm a`, CURATED(B)],
    [`echo ${B} | xargs -Ia -Jb rm a`, CURATED(B)],
    [`echo ${B} | xargs -I a -J b rm a`, CURATED(B)],
    [`echo ${B} | xargs -Ia -Ib -J c rm a b`, CURATED(B)],
    [`echo ${B} | xargs -t -Ia -J b rm a`, CURATED(B)],
    [`echo ${B} | xargs -Ia -J b -n1 rm -f a`, CURATED(B)],
  ]);
});

// The program is the word the shell runs, in whatever case: on the case-insensitive volume macOS formats by default `RM` and
// `XARGS` are /bin/rm and /usr/bin/xargs, and each row below removed the backlog in bash 3.2 and zsh 5.9 (2026-12-17,
// tester-round3-*). No other test of the guard fires a program name in capitals.
test('fix round 3: a program name in another case is the writer it runs on a case-insensitive volume', () => {
  const s = sandbox();
  both(s, [
    [`RM ${B}`, CURATED(B)],
    [`Rm -f ${B}`, CURATED(B)],
    [`echo ${B} | XARGS rm`, CURATED(B)],
    [`echo ${B} | xargs RM`, CURATED(B)],
    [`( RM ${B} )`, CURATED(B)],
    [`rm -f src/a.js`, ''],
    [`RM -f src/a.js`, ''],
  ]);
});

// A word behind a case pattern's `)` carries ALL the substitutions it holds to its own command, and none of an earlier
// word's: each refused row removed the backlog in bash 3.2 and zsh 5.9 (tester-round3-subs-result.txt). The implementer's
// rows hold one substitution in the word, which a mutant that moves only the first one passes.
test('fix round 3: every substitution of a word behind a closer is the word\'s, and none of an earlier word', () => {
  const s = sandbox();
  const run = (script) => `find .omelette -exec sh -c '${script}' _ {} ${String.fromCharCode(92)};`;
  both(s, [
    [run('case x in (x) f=$(true)$(dirname "$1/x");; esac; rm "$f/backlog.md"'), CURATED(B)],
    [run('case x in (x) f=$(dirname "$1/x")$(true);; esac; rm "$f/backlog.md"'), CURATED(B)],
    [run('case x in (x) case y in (y) f=$(dirname "$1/x");; esac;; esac; rm "$f/backlog.md"'), CURATED(B)],
    [run('f=$(dirname "$1/x"); case x in (x) true;; esac; rm "$f/backlog.md"'), CURATED(B)],
  ]);
});
