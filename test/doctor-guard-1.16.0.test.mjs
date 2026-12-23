/**
 * omelette-fleet :: test/doctor-guard-1.16.0.test.mjs
 * 1.16.0 T6.2 and T9's rider (spec .omelette/specs/2026-12-13-guard-pass-design.md): doctor's guard line names the
 * fence tools — Write, Edit, NotebookEdit — no PreToolUse entry matches, and the mod's `enabledPlugins` is read from
 * the project's settings.local.json and settings.json before the user's.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { appendFileSync, chmodSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const BIN = join(import.meta.dirname, '..', 'bin', 'omelette-fleet.mjs');
const PKG_VERSION = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;

function fixture() {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'omelette-doctor116-')));
  const proj = join(dir, 'proj');
  mkdirSync(join(proj, '.claude'), { recursive: true });
  const gone = join(dir, 'no-such-cli');
  const env = { PATH: process.env.PATH, HOME: dir, OMELETTE_HOME: dir, OMELETTE_UPDATE_CHECK: '0', AGY_BIN: gone, GROK_BIN: gone, CODEX_BIN: gone, VIBE_BIN: gone };
  const run = (args, cwd = proj) => spawnSync(process.execPath, [BIN, ...args], { cwd, encoding: 'utf8', env });
  const written = run(['rules', '--hooks']);
  assert.equal(written.status, 0, written.stderr);
  const lines = written.stdout.split('\n');
  const at = lines.indexOf('{ "hooks": {');
  const snippet = JSON.parse(lines.slice(at, at + 6).join('\n'));
  const command = snippet.hooks.PreToolUse[0].hooks[0].command;
  const group = (matcher) => ({ ...(matcher === undefined ? {} : { matcher }), hooks: [{ type: 'command', command }] });
  const projectSettings = join(proj, '.claude', 'settings.json');
  const settings = (preToolUse, extra = {}) => writeFileSync(projectSettings, JSON.stringify({ hooks: { ...snippet.hooks, PreToolUse: preToolUse }, ...extra }));
  const line = (head) => run(['doctor']).stdout.split('\n').find((l) => l.startsWith(`${head} `)) || '';
  const guardLine = () => line('guard');
  /** Every event through one hook: a `command`, or a hook's own fields. */
  const settingsWith = (hook) => writeFileSync(projectSettings, JSON.stringify({ hooks: Object.fromEntries(Object.entries(snippet.hooks)
    .map(([event, groups]) => [event, groups.map((g) => ({ ...g, hooks: [{ type: 'command', ...(typeof hook === 'string' ? { command: hook } : hook) }] }))])) }));
  return { dir, proj, group, settings, settingsWith, guardLine, line, run, projectSettings };
}

test('doctor: the guard line names the fence tools no PreToolUse entry matches', () => {
  const f = fixture();
  for (const [groups, line] of [
    [[f.group('Bash|Write|Edit|NotebookEdit')], 'settings hook wired (PreToolUse Bash|Write|Edit|NotebookEdit, SubagentStop)'],
    [[f.group()], 'settings hook wired (PreToolUse *, SubagentStop)'],
    [[f.group('Bash|Write')], 'settings hook wired (PreToolUse Bash|Write — Edit, NotebookEdit not matched, re-merge the PreToolUse group, SubagentStop)'],
    [[f.group('Bash|Write|Edit')], 'settings hook wired (PreToolUse Bash|Write|Edit — NotebookEdit not matched, re-merge the PreToolUse group, SubagentStop)'],
    [[f.group('Bash'), f.group('Write')], 'settings hook wired (PreToolUse Bash, PreToolUse Write — Edit, NotebookEdit not matched, re-merge the PreToolUse group, SubagentStop)'],
    [[f.group('Bash|Write'), f.group('Edit|NotebookEdit')], 'settings hook wired (PreToolUse Bash|Write, SubagentStop)'],
    [[f.group('Write')], 'settings hook not wired (PreToolUse Write — Bash, Edit, NotebookEdit not matched, re-merge the PreToolUse group, SubagentStop)'],
  ]) {
    f.settings(groups);
    assert.equal(f.guardLine(), `guard         ${line}`, JSON.stringify(groups.map((g) => g.matcher)));
  }
});

test('doctor: the mod is read from the project\'s settings.local.json, then its settings.json, then the user\'s', () => {
  const f = fixture();
  const all = [f.group('Bash|Write|Edit|NotebookEdit')];
  f.settings(all);
  const user = join(f.dir, '.claude');
  mkdirSync(join(user, 'plugins'), { recursive: true });
  writeFileSync(join(user, 'plugins', 'installed_plugins.json'), JSON.stringify({ version: 2, plugins: { 'omelette-fleet@omelette-fleet': [{ scope: 'user', version: PKG_VERSION }] } }));
  const enabled = ` · mod omelette-fleet enabled, installed ${PKG_VERSION} — the mod answers first`;
  const disabled = ` · mod omelette-fleet installed ${PKG_VERSION}, not enabled — the second delivery is absent`;
  const plugins = (value) => ({ enabledPlugins: { 'omelette-fleet@omelette-fleet': value } });
  const local = join(f.proj, '.claude', 'settings.local.json');

  writeFileSync(join(user, 'settings.json'), JSON.stringify(plugins(true)));
  assert.ok(f.guardLine().endsWith(enabled), `the user's alone: ${f.guardLine()}`);
  writeFileSync(local, JSON.stringify(plugins(false)));
  assert.ok(f.guardLine().endsWith(disabled), `the project's local false wins over the user's true: ${f.guardLine()}`);
  writeFileSync(join(user, 'settings.json'), JSON.stringify(plugins(false)));
  writeFileSync(local, JSON.stringify(plugins(true)));
  assert.ok(f.guardLine().endsWith(enabled), `the project's local true wins over the user's false: ${f.guardLine()}`);
  writeFileSync(local, '{}');
  writeFileSync(join(user, 'settings.json'), JSON.stringify(plugins(true)));
  f.settings(all, plugins(false));
  assert.ok(f.guardLine().endsWith(disabled), `the project's settings.json before the user's: ${f.guardLine()}`);
  f.settings(all, { enabledPlugins: { 'other@x': true } });
  assert.ok(f.guardLine().endsWith(enabled), `a project file naming another plugin falls through to the user's: ${f.guardLine()}`);
});

test('doctor: the mod answers first only when a copy it runs is recorded — after an upgrade the unrecorded home copy runs nothing', () => {
  const f = fixture();
  f.settings([f.group('Bash|Write|Edit|NotebookEdit')]);
  const user = join(f.dir, '.claude');
  mkdirSync(join(user, 'plugins'), { recursive: true });
  writeFileSync(join(user, 'plugins', 'installed_plugins.json'), JSON.stringify({ version: 2, plugins: { 'omelette-fleet@omelette-fleet': [{ scope: 'user', version: PKG_VERSION }] } }));
  writeFileSync(join(user, 'settings.json'), JSON.stringify({ enabledPlugins: { 'omelette-fleet@omelette-fleet': true } }));
  const mod = ` · mod omelette-fleet enabled, installed ${PKG_VERSION}`;
  const first = `${mod} — the mod answers first`;
  const none = `${mod} — no guard copy recorded by this install, the mod runs none: run omelette-fleet rules --hooks`;
  const home = ' · home guard not recorded by this install — the mod will not run it: run omelette-fleet rules --global --hooks';
  const env = { PATH: process.env.PATH, HOME: f.dir, OMELETTE_HOME: f.dir, OMELETTE_UPDATE_CHECK: '0' };
  const rules = (...args) => assert.equal(spawnSync(process.execPath, [BIN, 'rules', ...args], { cwd: f.proj, encoding: 'utf8', env }).status, 0);
  const projectCopy = join(f.proj, '.claude', 'hooks', 'omelette-guard.mjs');
  const homeCopy = join(user, 'hooks', 'omelette-guard.mjs');

  assert.ok(f.guardLine().endsWith(first), `the project copy recorded: ${f.guardLine()}`);
  unlinkSync(projectCopy);
  // The settings hook starts that copy: with it gone the mod is all there is.
  const alone = (line) => line.replace(' · ', 'guard         ');
  assert.equal(f.guardLine(), alone(none), 'no copy at all');
  rules('--global', '--hooks');
  assert.equal(f.guardLine(), alone(first), 'the home copy recorded');
  appendFileSync(homeCopy, '// rendered before guards.json\n');
  assert.equal(f.guardLine(), alone(`${none}${home}`), 'the home copy unrecorded, no project copy');
  rules('--hooks');
  assert.ok(f.guardLine().endsWith(`${first}${home}`), `the project copy recorded again: ${f.guardLine()}`);
});

test('doctor: the guard is wired when its script is what the command runs, not verified when it is only named, and text for a program that prints is no hook', () => {
  const f = fixture();
  const script = join(f.proj, '.claude', 'hooks', 'omelette-guard.mjs');
  const TOOLS = 'PreToolUse Bash|Write|Edit|NotebookEdit, SubagentStop';
  const EVENTS = 'PreToolUse, PreCompact, SessionStart, SubagentStop';
  const HOOKS = '"$CLAUDE_PROJECT_DIR"/.claude/hooks';
  for (const dir of [join(f.dir, 'x'), join(f.dir, 'a b'), join(f.proj, 'bare')]) {
    mkdirSync(dir);
    writeFileSync(join(dir, 'omelette-guard.mjs'), '');
  }
  writeFileSync(join(f.proj, 'omelette-guard.mjs'), '');
  chmodSync(join(f.proj, 'omelette-guard.mjs'), 0o755);
  const NODE = join(f.dir, 'my node', 'bin', 'node');
  mkdirSync(join(NODE, '..'), { recursive: true });
  writeFileSync(NODE, '');
  const GONE = join(f.dir, 'old node', 'bin', 'node');
  const seen = (hook) => {
    const command = JSON.stringify(hook);
    f.settingsWith(hook);
    const { stdout, status } = f.run(['doctor']);
    const at = (head) => stdout.split('\n').find((l) => l.startsWith(`${head} `)) || '';
    assert.equal(status, 0, `${command}: no word of these is a fault`);
    return { hooks: at('hooks'), guard: at('guard'), next: at('next') };
  };
  for (const command of [
    `node ${script}`,
    `node \\\n  ${script}`,
    `node "${script.replace('guard.mjs', 'gu\\\nard.mjs')}"`,
    'node "$HOME"/x/omelette-guard.mjs',
    `node -r a.mjs --require b.mjs --import c.mjs --env-file .env --loader l.mjs --conditions dev -C dev --no-warnings ${script}`,
    { command: 'node', args: ['--no-warnings', script] },
    { command: NODE, args: ['-r', 'a.mjs', join(f.dir, 'a b', 'omelette-guard.mjs')] },
    { command: 'node', args: ['${CLAUDE_PROJECT_DIR}/.claude/hooks/omelette-guard.mjs'] },
    'node ~/x/omelette-guard.mjs',
    'node ${HOME}/x/omelette-guard.mjs;',
    'node ~/"a b"/omelette-guard.mjs',
    `node "${join(f.dir, 'a b')}/omelette-guard.mjs"`,
    'node .claude/hooks/omelette-guard.mjs',
    `node ${HOOKS}/omelette-guard.mjs 2>&1`,
    `node ${HOOKS}/omelette-guard.mjs >&2`,
    `2>/dev/null node ${HOOKS}/omelette-guard.mjs`,
    `node "$CLAUDE_PROJECT_DIR"/.claude/hooks/omelette-guard.mjs`,
    `"${NODE}" '${script}'`,
    `node --no-warnings --max-old-space-size=200 -- ${script} 2>/dev/null`,
  ]) {
    const s = seen(command);
    assert.ok(s.hooks.includes(`(wired: ${EVENTS})`), `${JSON.stringify(command)}: ${s.hooks}`);
    assert.equal(s.guard, `guard         settings hook wired (${TOOLS})`, JSON.stringify(command));
  }
  for (const command of [
    `sh run-guard.sh ${script}`,
    `test -f ${script} && node ${script}`,
    `node --check ${script}`,
    `node other.mjs ${script}`,
    `cat ${script} | node`,
    `echo "$(node ${script})"`,
    `node "${script}`,
    `node --import ${script}`,
    `node -r a.mjs --check ${script}`,
    { command: 'sh', args: ['-c', `node ${script}`] },
    // It runs, and what it answered can be lost.
    `node ${script} || true`,
    `node ${script}; exit 0`,
    `node ${script} | tee log`,
    `node ${script} &`,
    { command: `node ${script}`, async: true },
    { command: 'node', args: [script], async: true },
    { command: `node ${script}`, asyncRewake: true },
    // `&` and `>` to dash; the group's `&` and `|`; no event on stdin; not every call.
    `node ${script} &>/dev/null`,
    `(node ${script}) &`,
    `(node ${script}) | tee log`,
    `node ${script} </dev/null`,
    { command: `node ${script}`, if: 'Bash(rm *)' },
    // Whether Claude Code puts the project in before the shell reads the quotes is not known.
    "node '${CLAUDE_PROJECT_DIR}/.claude/hooks/omelette-guard.mjs'",
    `cat ${script} 2>&1 | node`,
    `node < ${script}`,
    // Which file that is, doctor does not know.
    'node "$ELSEWHERE"/omelette-guard.mjs',
    'node .claude/*/omelette-guard.mjs',
    'node.exe "C:\\Users\\me\\omelette-guard.mjs"',
    'node $CLAUDE_PROJECT_DIR/$SUB/omelette-guard.mjs',
    { command: 'node', args: [`"${script}"`] },
    { command: 'node', args: ['$HOME/x/omelette-guard.mjs'] },
    { command: 'node', args: ['$CLAUDE_PROJECT_DIR/.claude/hooks/omelette-guard.mjs'] },
    { command: '~/x/omelette-guard.mjs', args: [] },
  ]) {
    const s = seen(command);
    assert.ok(s.hooks.includes(`(wired, not verified: ${EVENTS} — the command names omelette-guard.mjs and may not run it, or may lose its exit code)`), `${JSON.stringify(command)}: ${s.hooks}`);
    assert.equal(s.guard, `guard         settings hook wired, not verified (${TOOLS})`, command);
    assert.doesNotMatch(s.next, /hooks snippet/, `${command}: nothing to paste`);
  }
  for (const command of [
    'echo omelette-guard.mjs is great',
    `/bin/cat '${script}' > /dev/null`,
    `printf %s ${script}; true ${script}`,
    `: ${script}`,
    `true # node ${script}`,
    { command: 'echo', args: ['$(node', script] },
    `echo '$(node ${script})'`,
  ]) {
    const s = seen(command);
    assert.match(s.hooks, /\(NOT wired — paste the snippet/, JSON.stringify(command));
    assert.equal(s.guard, '', JSON.stringify(command));
  }
  const gone = join(f.dir, 'moved', 'omelette-guard.mjs');
  for (const [command, why] of [
    [`node ${gone}`, `runs node on ${gone}, and no such file is there`],
    [`node ${gone} || true`, `runs node on ${gone}, and no such file is there`],
    [{ command: 'node', args: [gone] }, `runs node on ${gone}, and no such file is there`],
    ['node "$CLAUDE_PROJECT_DIR"/hooks/omelette-guard.mjs', 'runs node on $CLAUDE_PROJECT_DIR/hooks/omelette-guard.mjs, and no such file is there'],
    [`node "${join(f.dir, '\u001b[2Jx')}/omelette-guard.mjs"`, `runs node on ${f.dir}/\\u001b[2Jx/omelette-guard.mjs, and no such file is there`],
    ['node "~/x/omelette-guard.mjs"', 'runs node on ~/x/omelette-guard.mjs, and the shell does not expand ~ in quotes'],
    [`node '$HOME/x/omelette-guard.mjs'`, 'runs node on $HOME/x/omelette-guard.mjs, and the shell does not expand $HOME in single quotes'],
    [`node '\${HOME}/x/omelette-guard.mjs'`, 'runs node on ${HOME}/x/omelette-guard.mjs, and the shell does not expand ${HOME} in single quotes'],
    // A node that an upgrade took away starts nothing.
    [`"${GONE}" ${script}`, `starts ${GONE}, and no such file is there`],
    [{ command: GONE, args: [script] }, `starts ${GONE}, and no such file is there`],
    [`'node ${script}'`, `starts "node ${script}" as one program with no node before it, and that is no executable file`],
    [{ command: `node ${script}`, args: [] }, `starts "node ${script}" as one program with no node before it, and that is no executable file`],
    [`"${join(f.dir, 'a b')}/omelette-guard.mjs"`, `starts "${join(f.dir, 'a b')}/omelette-guard.mjs" as one program with no node before it, and that is no executable file`],
    // A name with no slash is looked for on PATH, and the executable one in the project is not there.
    ['omelette-guard.mjs', 'starts omelette-guard.mjs with no node before it, and that is no executable file'],
  ]) {
    const s = seen(command);
    assert.ok(s.hooks.includes(`(NOT wired (PreToolUse ${why}) — paste the snippet`), `${JSON.stringify(command)}: ${s.hooks}`);
    assert.equal(s.guard, '', JSON.stringify(command));
  }
});

test('doctor below the project\'s root: a hook on the root\'s own copy is not called missing', () => {
  const f = fixture();
  const sub = join(f.proj, 'packages', 'a');
  mkdirSync(join(f.proj, '.git'));
  mkdirSync(join(sub, '.claude'), { recursive: true });
  assert.equal(f.run(['rules', '--global', '--hooks']).status, 0);
  for (const command of ['node "$CLAUDE_PROJECT_DIR"/.claude/hooks/omelette-guard.mjs', 'node .claude/hooks/omelette-guard.mjs']) {
    f.settingsWith(command);
    writeFileSync(join(f.dir, '.claude', 'settings.json'), readFileSync(f.projectSettings));
    const hooks = f.run(['doctor'], sub).stdout.split('\n').find((l) => l.startsWith('hooks '));
    assert.match(hooks, /global: .*\(wired, not verified: /, command);
    assert.doesNotMatch(hooks, /no such file/, command);
  }
});

test('doctor: a hook that cannot run is named only for an event no other settings file wires', () => {
  const f = fixture();
  const local = join(f.proj, '.claude', 'settings.local.json');
  f.settings([f.group()]);
  const good = JSON.parse(readFileSync(f.projectSettings, 'utf8'));
  const dead = (event) => writeFileSync(local, JSON.stringify({ hooks: { [event]: [{ matcher: 'Bash', hooks: [{ type: 'command', command: `node ${join(f.dir, 'moved', 'omelette-guard.mjs')}` }] }] } }));
  delete good.hooks.SubagentStop;
  writeFileSync(f.projectSettings, JSON.stringify(good));
  dead('PreToolUse');
  assert.doesNotMatch(f.line('hooks'), /no such file/, 'settings.json wires PreToolUse');
  dead('SubagentStop');
  assert.match(f.line('hooks'), /SubagentStop runs node on .*, and no such file is there/);
});

test('doctor: a hook that starts the script with no node before it is not wired and says why, until the file is executable', { skip: process.platform === 'win32' && 'POSIX mode bits' }, () => {
  const f = fixture();
  const script = join(f.proj, '.claude', 'hooks', 'omelette-guard.mjs');
  const bare = [script, `"${script}"`, '"$CLAUDE_PROJECT_DIR"/.claude/hooks/omelette-guard.mjs', '.claude/hooks/omelette-guard.mjs || true', { command: script, args: [] }];
  for (const hook of bare) {
    f.settingsWith(hook);
    assert.match(f.line('hooks'), /\(NOT wired \(PreToolUse starts omelette-guard\.mjs with no node before it, and that is no executable file\) — paste the snippet/, JSON.stringify(hook));
    assert.equal(f.guardLine(), '', JSON.stringify(hook));
  }
  f.settingsWith('"$ELSEWHERE"/omelette-guard.mjs');
  assert.match(f.line('hooks'), /\(wired, not verified: /, 'which file that is, doctor does not know');
  chmodSync(script, 0o755);
  for (const hook of bare) {
    f.settingsWith(hook);
    assert.match(f.guardLine(), String(hook).includes('||') ? /settings hook wired, not verified \(/ : /settings hook wired \(/, JSON.stringify(hook));
  }
});

test('doctor: a hook whose "timeout" is a string is not wired and says why: Claude Code does not load it', () => {
  const f = fixture();
  const command = `node ${join(f.proj, '.claude', 'hooks', 'omelette-guard.mjs')}`;
  f.settingsWith({ command, timeout: '10' });
  assert.match(f.line('hooks'), /\(NOT wired \(the "timeout" of the PreToolUse hook is a string, and Claude Code does not load it\) — paste the snippet/);
  assert.equal(f.guardLine(), '');
  f.settingsWith({ command, timeout: 10 });
  assert.match(f.guardLine(), /settings hook wired \(/);
});

test('doctor: one entry that runs the guard is enough for its event to be wired, whatever stands beside it', () => {
  const f = fixture();
  const named = { ...f.group('Bash'), hooks: [{ type: 'command', command: 'sh wrap.sh omelette-guard.mjs' }] };
  f.settings([named, f.group('Bash|Write|Edit|NotebookEdit')]);
  assert.match(f.line('hooks'), /\(wired: PreToolUse, PreCompact, SessionStart, SubagentStop\)/);
  assert.match(f.guardLine(), /settings hook wired \(/);
  // The one that runs it does not see Bash: the event rests on the other.
  f.settings([named, f.group('Write|Edit|NotebookEdit')]);
  assert.match(f.line('hooks'), /\(wired: PreCompact, SessionStart, SubagentStop · wired, not verified: PreToolUse — /);
  assert.match(f.guardLine(), /settings hook wired, not verified \(/);
});

test('doctor prints no more than 80 characters of a matcher, and two that begin alike keep what each sees', () => {
  const f = fixture();
  const long = `(${'x'.repeat(3000)}|Bash|Write|Edit|NotebookEdit)`;
  const other = `(${'x'.repeat(3000)}|Write)`;
  f.settings([f.group(long), f.group(other)]);
  const shown = `PreToolUse (${'x'.repeat(78)}…`;
  assert.equal(f.guardLine(), `guard         settings hook wired (${shown}, ${shown}, SubagentStop)`);
  f.settings([f.group(`(${'y'.repeat(3000)}`)]);
  assert.ok(f.line('hooks').includes(`PreToolUse matcher "(${'y'.repeat(77)}… is not a valid regex`), f.line('hooks').slice(0, 300));
});

test('doctor: disableAllHooks turns the guard line off and names the file, the project\'s value before the user\'s and the local file first', () => {
  const f = fixture();
  const all = [f.group('Bash|Write|Edit|NotebookEdit')];
  const user = join(f.dir, '.claude', 'settings.json');
  const local = join(f.proj, '.claude', 'settings.local.json');
  mkdirSync(join(f.dir, '.claude'), { recursive: true });
  const off = (path) => `guard         off: disableAllHooks in ${path}`;
  f.settings(all);
  writeFileSync(user, JSON.stringify({ disableAllHooks: true }));
  assert.equal(f.guardLine(), off(user));
  const hooks = f.line('hooks');
  assert.match(hooks, /^hooks {9}project: .*\(wired: PreToolUse, PreCompact, SessionStart, SubagentStop\) · global: /, 'each file\'s state all the same');
  assert.ok(hooks.endsWith(` · off: disableAllHooks in ${user}`), hooks);
  assert.equal(f.line('handoff'), `handoff       off: disableAllHooks in ${user}`);
  writeFileSync(f.projectSettings, '{}');
  assert.equal(f.guardLine(), off(user), 'whatever is wired: the mod\'s hooks do not run either');
  // A SessionStart matched on compact alone is no news while nothing runs.
  f.settings(all);
  const compact = JSON.parse(readFileSync(f.projectSettings, 'utf8'));
  compact.hooks.SessionStart[0].matcher = 'compact';
  writeFileSync(f.projectSettings, JSON.stringify(compact));
  assert.doesNotMatch(f.run(['doctor']).stdout, /SessionStart misses/);
  writeFileSync(user, '{}');
  assert.match(f.run(['doctor']).stdout, /SessionStart misses/);
  writeFileSync(user, JSON.stringify({ disableAllHooks: true }));
  f.settings(all, { disableAllHooks: false });
  assert.match(f.line('handoff'), /stamp and print on/);
  assert.match(f.guardLine(), /settings hook wired/, 'a false in the project overrides the user\'s true');
  writeFileSync(local, JSON.stringify({ disableAllHooks: true }));
  assert.equal(f.guardLine(), off(local));
  f.settings(all, { disableAllHooks: true });
  writeFileSync(local, JSON.stringify({ disableAllHooks: false }));
  assert.match(f.guardLine(), /settings hook wired/);
  writeFileSync(local, JSON.stringify({ disableAllHooks: 'yes' }));
  assert.equal(f.guardLine(), off(f.projectSettings), 'what is no boolean sets nothing');
});

test('doctor: while disableAllHooks is in force, the step that merges the snippet takes it out of its file first', () => {
  const f = fixture();
  const user = join(f.dir, '.claude', 'settings.json');
  mkdirSync(join(f.dir, '.claude'));
  assert.equal(f.run(['rules', '--agents']).status, 0);
  writeFileSync(join(f.dir, '.claude.json'), JSON.stringify({ mcpServers: { 'omelette-codex': { command: 'node', args: [join(import.meta.dirname, '..', 'servers', 'codex.mjs')] } } }));
  writeFileSync(join(f.dir, 'fleet.config.json'), JSON.stringify({ units: { gemini: { enabled: false }, grok: { enabled: false }, codex: { enabled: false }, mistral: { enabled: false } } }));
  const merge = 'merge the hooks snippet into .claude/settings.json (rules --hooks prints it)';
  assert.equal(f.line('next'), `next          ${merge}`);
  writeFileSync(user, JSON.stringify({ disableAllHooks: true }));
  assert.equal(f.line('next'), `next          take disableAllHooks out of ${user}, which switches every hook off, then ${merge}`);
});

test('doctor over a guards.json that does not read names the file and why, and its advice works', () => {
  const f = fixture();
  const G = join(f.dir, 'guards.json');
  f.settings([f.group('Bash|Write|Edit|NotebookEdit')]);
  writeFileSync(join(f.dir, '.claude.json'), JSON.stringify({ mcpServers: { 'omelette-codex': { command: 'node', args: [join(import.meta.dirname, '..', 'servers', 'codex.mjs')] } } }));
  writeFileSync(join(f.dir, 'fleet.config.json'), JSON.stringify({ units: { gemini: { enabled: false }, grok: { enabled: false }, codex: { enabled: false }, mistral: { enabled: false } } }));
  writeFileSync(G, '{ s3cret,');
  const fault = `${G} is not valid JSON`;
  assert.ok(f.guardLine().endsWith(` · ${fault}, so which guards this install recorded is not known: fix the file, or remove it and run omelette-fleet rules --hooks`), f.guardLine());
  assert.equal(f.line('next'), `next          ${fault}: fix the file, or remove it and run omelette-fleet rules --hooks in each project`);
  assert.doesNotMatch(f.run(['doctor']).stdout, /s3cret|not recorded by this install/);
  // Nothing calls the guard, no mod is named and no unit is registered: the line names the file all the same.
  const kept = readFileSync(f.projectSettings);
  f.settings([f.group()], { disableAllHooks: true });
  assert.equal(f.guardLine(), `guard         off: disableAllHooks in ${f.projectSettings} · ${fault}, so which guards this install recorded is not known: fix the file, or remove it and run omelette-fleet rules --hooks`);
  writeFileSync(f.projectSettings, '{}');
  rmSync(join(f.dir, '.claude.json'));
  assert.equal(f.guardLine(), `guard         ${fault}, so which guards this install recorded is not known: fix the file, or remove it and run omelette-fleet rules --hooks`);
  writeFileSync(f.projectSettings, kept);
  assert.equal(f.run(['rules', '--hooks']).status, 1, 'the advice alone is refused');
  rmSync(G);
  assert.equal(f.run(['rules', '--hooks']).status, 0);
  assert.doesNotMatch(f.guardLine(), /guards\.json|not recorded/);
});
