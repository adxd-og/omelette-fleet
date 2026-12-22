// Audit task I (spec 2026-12-22-audit-fixes-design, «Task I» and its ruling): under profile B a command cannot write the
// copy's .gemini, .agents or .antigravity — data, mode, xattr, owner, times, flags — while unlink stays allowed, and a
// run with a committed .gemini is removed by the call itself. Each row reads the outcome from outside the sandbox.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { nodeEnv, prepareClone, readEnv, regexLiteral, runsRoot } from '../units/mistral/repro.mjs';
import { createUnitRuntime } from '../core/unit.mjs';
import gemini from '../units/gemini/adapter.mjs';
import { ensureHome } from '../units/mistral/home.mjs';

const BASE = realpathSync(mkdtempSync(join(tmpdir(), 'deny-b-')));
const SAVED_TMPDIR = process.env.TMPDIR;
process.env.TMPDIR = BASE;
const made = [BASE];
after(() => {
  if (SAVED_TMPDIR === undefined) delete process.env.TMPDIR; else process.env.TMPDIR = SAVED_TMPDIR;
  for (const d of made) {
    try { execFileSync('/bin/chmod', ['-R', 'u+rwX', d], { timeout: 5_000, stdio: 'ignore' }); } catch { /* gone */ }
    rmSync(d, { recursive: true, force: true });
  }
});

const KERNEL = process.platform === 'darwin' && spawnSync('/usr/bin/sandbox-exec', ['-p', '(version 1)(allow default)', '/usr/bin/true'], { timeout: 5_000 }).status === 0;
const KROW = { timeout: 30_000, skip: !KERNEL };

const ID = { GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t', GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null' };
function gitRepo(dir, files) {
  mkdirSync(dir, { recursive: true });
  const git = (...a) => execFileSync('git', ['-C', dir, ...a], { stdio: 'pipe', env: { ...process.env, ...ID }, timeout: 5_000 }).toString();
  git('init', '-q');
  for (const [p, c] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, p)), { recursive: true });
    if (typeof c === 'object') symlinkSync(c.link, join(dir, p)); else writeFileSync(join(dir, p), c);
  }
  git('add', '-A');
  git('commit', '-qm', 'one');
  return git;
}

/**
 * setattrlist(2) on a path, from /usr/bin/perl (node has no such call): argv is the path, the attrgroup_t common bit and
 * the value's hex. It is what libc's lchmod is made of; FSOPT_NOFOLLOW as lchmod passes it.
 */
const SETATTR = 'my ($p,$bit,$hex)=@ARGV; my $l=pack("S S L5",5,0,hex($bit),0,0,0,0); my $v=pack("H*",$hex); exit(syscall(221,$p,$l,$v,length($v),1)==0?0:1)';
const ACCESSMASK = '0x00020000';
const FNDRINFO = '0x00004000';
/** A uint32 mode, little-endian hex. */
const mode32 = (m) => { const b = Buffer.alloc(4); b.writeUInt32LE(m); return b.toString('hex'); };

let n = 0;
/** A clone with a committed .gemini and the repro wrapper over it, as the adapter builds them. `sh` runs one literal line. */
function world(files = {}) {
  const d = join(BASE, `w${++n}`);
  gitRepo(d, { '.gemini/committed.md': 'committed\n', '.gemini/sub/deep.md': 'deep\n', ...files });
  const run = prepareClone({ cwd: d });
  made.push(run.runDir);
  const fleet = join(BASE, `w${n}-fleet`);
  const { dir } = ensureHome({ home: fleet, profile: 'repro' });
  const env = {
    PATH: '/usr/bin:/bin', HOME: BASE, OMELETTE_FLEET_HOME: realpathSync(fleet), OMELETTE_REPRO_CLONE: run.clone, OMELETTE_REPRO_TMP: run.tmp,
    OMELETTE_REPRO_OUT: run.out, OMELETTE_REPRO_RUNS: realpathSync(runsRoot()), OMELETTE_REPRO_RUN: run.runDir,
    OMELETTE_REPRO_TMPROOT: regexLiteral(realpathSync(tmpdir())), OMELETTE_REPRO_SRC: realpathSync(run.top),
    ...nodeEnv({ home: BASE }), ...readEnv({ tmproot: realpathSync(tmpdir()), run: realpathSync(run.runDir) }),
  };
  const sh = (line, ...args) => spawnSync(join(dir, 'shell.sh'), ['-c', line, 'row', ...args], { env, cwd: run.clone, encoding: 'utf8', timeout: 5_000 });
  return { run, sh };
}

const xattrs = (p) => execFileSync('/usr/bin/xattr', [p], { encoding: 'utf8', timeout: 5_000 }).split('\n').filter(Boolean).filter((x) => x !== 'com.apple.provenance');
const acl = (p) => execFileSync('/bin/ls', ['-lde', p], { encoding: 'utf8', timeout: 5_000 }).split('\n').slice(1).filter(Boolean);

test('under profile B no xattr, ACL, owner or set-id change lands on a committed config file or its directory', KROW, () => {
  const { run, sh } = world();
  const file = join(run.clone, '.gemini', 'committed.md');
  const dir = join(run.clone, '.gemini');
  const lines = [
    'xattr -w user.planted x .gemini/committed.md', 'xattr -w user.planted x .gemini',
    '/bin/chmod +a "everyone allow write" .gemini/committed.md', '/bin/chmod u+s .gemini/committed.md',
    '/usr/sbin/chown "$(/usr/bin/id -u)" .gemini/committed.md',
  ];
  for (const line of lines) assert.notEqual(sh(line).status, 0, line);
  assert.deepEqual(xattrs(file), []);
  assert.deepEqual(xattrs(dir), []);
  assert.deepEqual(acl(file), []);
  assert.equal(statSync(file).mode & 0o7777, 0o644);
  // The control: the same kinds of change land beside the directory. Not the set-id bits: up to macOS 26 a sandboxed
  // process may set them nowhere (chmod answers EPERM on 15.8 and 26.7; 27.3 lets it), so a plain mode stands in.
  for (const line of [
    'echo x > beside', 'xattr -w user.ok x beside', '/bin/chmod +a "everyone allow write" beside', '/bin/chmod 600 beside',
    '/usr/sbin/chown "$(/usr/bin/id -u)" beside',
  ]) {
    const r = sh(line);
    assert.equal(r.status, 0, `${line}: ${r.stderr}`);
  }
});

test('under profile B no time, mode or Finder info of a committed config changes, by utimes or by setattrlist', KROW, () => {
  const { run, sh } = world();
  const file = join(run.clone, '.gemini', 'committed.md');
  const sub = join(run.clone, '.gemini', 'sub');
  const before = { mtime: statSync(file).mtimeMs, sub: statSync(sub).mode & 0o7777 };
  sh('/usr/bin/touch -t 200001010000 .gemini/committed.md');
  sh('/usr/bin/perl -e "$1" .gemini/sub "$2" "$3"', SETATTR, ACCESSMASK, mode32(0o555));
  sh('/usr/bin/perl -e "$1" .gemini/committed.md "$2" "$3"', SETATTR, FNDRINFO, '41'.repeat(32));
  assert.deepEqual(
    { mtime: statSync(file).mtimeMs, sub: statSync(sub).mode & 0o7777, xattrs: xattrs(file) },
    { ...before, xattrs: [] },
  );
});

// Debt U2: the kernel compares the path a write lands on, so a committed link under a config name took a write past the
// deny. The clone holds no such link, the name stays refused, and what the link pointed at stays writable.
test('under profile B a committed link at or under a config name lets no config be planted, and the directory behind it is still written', KROW, () => {
  const { run, sh } = world({ '.agents/skills': { link: '../skills' }, _agents: { link: 'skills' }, 'skills/a.md': 'a\n' });
  assert.deepEqual(run.links, ['.agents/skills', '_agents']);
  for (const line of [
    'echo x > .agents/skills/planted.md', '/bin/mkdir .agents/skills', '/bin/ln -s ../skills .agents/skills', '/bin/ln -s skills _agents', '/bin/mkdir _agents',
    '/bin/mkdir made && /bin/mv made _agents',
  ]) assert.notEqual(sh(line).status, 0, line);
  assert.equal(sh('echo fixed > skills/a.md').status, 0);
  assert.deepEqual(readdirSync(join(run.clone, '.agents')), []);
  assert.deepEqual(readdirSync(join(run.clone, 'skills')), ['a.md']);
  assert.equal(existsSync(join(run.clone, '_agents')), false);
});

// The ruling's last clause: the copy is emptied under this same profile, so nothing a command may do there can stop it.
test('gemini_test: a test command that tries to make a committed config directory read-only still leaves no run behind', KROW, async () => {
  const home = realpathSync(mkdtempSync('/private/tmp/deny-b-home-'));
  made.push(home);
  const fleet = join(home, '.omelette');
  mkdirSync(fleet);
  mkdirSync(join(home, 'Library', 'Keychains'), { recursive: true });
  writeFileSync(join(fleet, 'fleet.config.json'), JSON.stringify({ units: { gemini: {} } }));
  const work = join(BASE, `t${++n}`);
  const lock = [
    'import { spawnSync } from "node:child_process";',
    `spawnSync("/usr/bin/perl", ["-e", ${JSON.stringify(SETATTR)}, ".gemini/sub", "${ACCESSMASK}", "${mode32(0o555)}"], { timeout: 4000 });`,
  ].join('\n');
  const git = gitRepo(work, { '.gemini/sub/deep.md': 'deep\n', 'README.md': 'one\n', 'lock.mjs': lock, '.agents/hooks.json': '{}\n' });
  writeFileSync(join(work, 'README.md'), 'two\n');
  const patch = join(BASE, `t${n}.patch`);
  writeFileSync(patch, git('diff', 'HEAD'));
  const agy = join(BASE, 'fake-agy');
  writeFileSync(agy, [
    `#!${realpathSync(process.execPath)} --preserve-symlinks-main`,
    'process.stdout.write(JSON.stringify({ status: "SUCCESS", response: "DONE", conversation_id: "c-1", usage: { input_tokens: 1, output_tokens: 1 } }));',
  ].join('\n'));
  chmodSync(agy, 0o755);
  const logs = [];
  const unit = {
    ...gemini,
    tools: gemini.tools.map((t) => (t.name === 'gemini_test' ? { ...t, run: (a, ctx) => t.run(a, { ...ctx, log: (l) => logs.push(String(l)) }) } : t)),
  };
  const rt = createUnitRuntime(unit, { env: { PATH: process.env.PATH, HOME: home, OMELETTE_HOME: fleet, AGY_BIN: agy }, onResult: () => {} });
  const saved = { OMELETTE_ALLOW_REPRO: process.env.OMELETTE_ALLOW_REPRO, HOME: process.env.HOME };
  Object.assign(process.env, { OMELETTE_ALLOW_REPRO: '1', HOME: home });
  let r;
  try {
    r = await rt.callTool('gemini_test', { prompt: 'brief', cwd: work, patch, testCommand: ['node', 'lock.mjs'] });
  } finally {
    for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  }
  assert.equal(r.isError, undefined, r.text);
  assert.match(r.text, /test command: exit 0/);
  // Debt U2: what prepareTestRun took out reaches the answer.
  assert.match(r.text, /^_\(taken out of the copy before the run, 1 in all: \.agents\/hooks\.json /m);
  // The call's own removal says so in one log line (a later runs pass may still take what it left).
  assert.deepEqual(logs.filter((l) => l.includes('not removed')), []);
  const root = join(BASE, 'omelette-gemini-test');
  assert.deepEqual(existsSync(root) ? readdirSync(root).filter((d) => d.startsWith('run-')) : [], []);
});
