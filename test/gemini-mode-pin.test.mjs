import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, symlinkSync, truncateSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import unit from '../units/gemini/adapter.mjs';
import { createUnitRuntime } from '../core/unit.mjs';

/** A runtime whose every spawn argv is recorded; each spawn answers a canned stage. `config` adds to the gemini block; `write` opens the ceiling. */
function recordingRuntime(config = {}, { write = false } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'omelette-gemini-mode-pin-'));
  writeFileSync(join(dir, 'fleet.config.json'), JSON.stringify({ units: { gemini: { timeoutS: 30, ...config } } }));
  const env = { ...process.env, OMELETTE_HOME: dir, AGY_BIN: process.execPath, OMELETTE_ALLOW_WRITE: write ? 'gemini' : '', ORION_ALLOW_GEMINI_MUTATE: '' };
  const spawns = [];
  const stub = (o) => {
    spawns.push(o.args);
    const prompt = o.args[o.args.indexOf('-p') + 1];
    if (/Decompose the following research question/.test(prompt)) {
      return Promise.resolve({ stdout: JSON.stringify({ status: 'SUCCESS', response: '{"subquestions":["alpha"]}', structured_output: { subquestions: ['alpha'] } }), stderr: '', code: 0, signal: null, killed: false, capped: false });
    }
    return Promise.resolve({ stdout: JSON.stringify({ status: 'SUCCESS', response: '## Summary\nthe report' }), stderr: '', code: 0, signal: null, killed: false, capped: false });
  };
  const rt = createUnitRuntime(
    {
      ...unit,
      tools: unit.tools.map((t) => (t.run ? { ...t, run: (a, ctx) => t.run(a, { ...ctx, spawn: stub }) } : t)),
    },
    { env },
  );
  return { rt, spawns };
}

/** Assert the argv holds one `--settings`, the unit's whole session object with `allow` as its allow list, and no `--mode`. */
function assertPinned(argv, allow) {
  assert.equal(argv.filter((x) => x === '--settings').length, 1, `one --settings in ${JSON.stringify(argv)}`);
  assert.deepEqual(JSON.parse(argv[argv.indexOf('--settings') + 1]), { agentMode: '', toolPermission: 'request-review', allowNonWorkspaceAccess: false, permissions: { allow } });
  assert.ok(!argv.includes('--mode'), `--mode in ${JSON.stringify(argv)}`);
}

// The unit's own allow list replaces the operator's: without `permissions` in the session object every rule of
// their settings.json ran in a research run (audit 3, gemini-unit #1).
for (const [config, allow] of [[{}, []], [{ allowRead: true }, ['read_file(*)']]]) {
  const under = `with ${JSON.stringify(config)}`;

  test(`a gemini_research spawn pins the Default agent mode and the allow list ${JSON.stringify(allow)} ${under}`, async () => {
    const { rt, spawns } = recordingRuntime(config);
    const r = await rt.callTool('gemini_research', { prompt: 'a question' });
    assert.ok(!r.isError, r.text);
    assert.equal(spawns.length, 1);
    assertPinned(spawns[0], allow);
  });

  test(`every gemini_deep_research stage spawn pins the Default agent mode and the allow list ${JSON.stringify(allow)} ${under}`, async () => {
    const { rt, spawns } = recordingRuntime(config);
    const r = await rt.callTool('gemini_deep_research', { question: 'why' });
    assert.ok(!r.isError, r.text);
    assert.equal(spawns.length, 3, 'decompose, one gather, the synthesis');
    for (const argv of spawns) assertPinned(argv, allow);
  });
}

/** Assert the argv holds `--mode accept-edits` and the unit's own settings: agy's defaults, no allow rule, no agent mode beside the flag. */
function assertAcceptEditsPinned(argv) {
  assert.equal(argv[argv.indexOf('--mode') + 1], 'accept-edits', JSON.stringify(argv));
  assert.equal(argv.filter((x) => x === '--settings').length, 1, `one --settings in ${JSON.stringify(argv)}`);
  assert.equal(argv[argv.indexOf('--settings') + 1], '{"toolPermission":"request-review","allowNonWorkspaceAccess":false,"permissions":{"allow":[]}}');
}

// Under accept-edits a saved `always-proceed` ran a command and a saved `allowNonWorkspaceAccess` wrote outside the cwd
// (agy 1.6.2, 2026-12-22). gemini.allowRead adds no rule to such a run.
test('a gemini_image spawn is accept-edits under the unit\'s own settings, with gemini.allowRead on too', async () => {
  const { rt, spawns } = recordingRuntime({ allowRead: true });
  await rt.callTool('gemini_image', { prompt: 'a cat' });
  assert.equal(spawns.length, 1);
  assertAcceptEditsPinned(spawns[0]);
});

test('a workspace-write research spawn is accept-edits under the unit\'s own settings, with gemini.allowRead on too', async () => {
  const { rt, spawns } = recordingRuntime({ mode: 'workspace-write', allowRead: true }, { write: true });
  await rt.callTool('gemini_research', { prompt: 'q', cwd: mkdtempSync(join(tmpdir(), 'omelette-gemini-ws-')) });
  assert.equal(spawns.length, 1);
  assertAcceptEditsPinned(spawns[0]);
});

const READ_ONLY_PREAMBLE = 'You are a read-only research assistant. Work from what this prompt gives you and the files it names; use web search when the question needs it — no tool here opens one exact page. Do NOT run terminal commands, they are unavailable. Do NOT run git, deploy, publish, or modify project files. Answer in plain text.';
const EDIT_PREAMBLE = 'You may edit files inside your working directory and nowhere else. Do NOT run terminal commands, they are unavailable. Do NOT run git, deploy or publish. Say which files you changed. Answer in plain text.';

test('a research run is told what its mode lets it do: read-only, or edits inside its directory', async () => {
  const cwd = mkdtempSync(join(tmpdir(), 'omelette-gemini-ws-'));
  for (const [write, preamble] of [[false, READ_ONLY_PREAMBLE], [true, EDIT_PREAMBLE]]) {
    const { rt, spawns } = recordingRuntime({ mode: 'workspace-write' }, { write });
    await rt.callTool('gemini_research', { prompt: 'the question', cwd });
    assert.equal(spawns[0][spawns[0].indexOf('-p') + 1], `${preamble}\n\nthe question`);
  }
});

// What agy 1.6.2 runs unasked, before the prompt, and from where (2026-12-23: docs/SECURITY.md, Threat model). `at` is
// the path the refusal names, from the top of a fresh directory; `cwd` is where under it the run was asked to start;
// `prepare` puts beside it what agy went past on its way up.
const file = (p) => { mkdirSync(dirname(p), { recursive: true }); writeFileSync(p, '{}'); };
const link = (p) => { mkdirSync(dirname(p), { recursive: true }); symlinkSync('/nonexistent/target', p); };
const repo = (p, head = 'ref: refs/heads/main\n') => { for (const d of ['objects', 'refs']) mkdirSync(join(p, d), { recursive: true }); writeFileSync(join(p, 'HEAD'), head); };
const REFUSED = [
  ['a hooks file', { at: '.agents/hooks.json' }],
  ['a hooks file under .agent', { at: '.agent/hooks.json' }],
  ['a hooks file under _agents', { at: '_agents/hooks.json' }],
  ['a hooks file under _agent', { at: '_agent/hooks.json' }],
  ['an MCP file', { at: '.agents/mcp_config.json' }],
  ['a plugin', { at: '.agents/plugins', plant: (p) => file(join(p, 'p', 'hooks.json')) }],
  ['a hooks file that is a link to nowhere', { at: '.agents/hooks.json', plant: link }],
  ['a plugins directory that is a link', { at: '.agents/plugins', plant: link }],
  ['an MCP file no one can read', { at: '.agents/mcp_config.json', plant: (p) => { file(p); chmodSync(p, 0); } }],
  ['a hooks file at the git top above it', { at: '.agents/hooks.json', cwd: 'a/b', git: '.git/HEAD' }],
  ['a hooks file between it and the git top, .git a file as in a worktree', { at: 'a/_agents/hooks.json', cwd: 'a/b', git: '.git' }],
  ['a hooks file above an empty .git directory', { at: '.agents/hooks.json', cwd: 'a', git: '.git', prepare: (top) => mkdirSync(join(top, 'a', '.git')) }],
  ['a hooks file above a .git that links to nowhere', { at: '.agents/hooks.json', cwd: 'a', git: '.git', prepare: (top) => link(join(top, 'a', '.git')) }],
  ['a hooks file above a .git whose HEAD is no HEAD', { at: '.agents/hooks.json', cwd: 'a', git: '.git', prepare: (top) => repo(join(top, 'a', '.git'), 'x') }],
];
for (const [what, { at, cwd = '.', git, plant = file, prepare = () => {} }] of REFUSED) {
  test(`gemini_research starts nothing in a cwd with ${what}, in either mode, and names it`, async () => {
    const top = realpathSync(mkdtempSync(join(tmpdir(), 'omelette-gemini-hooked-')));
    mkdirSync(join(top, cwd), { recursive: true });
    if (git) file(join(top, git));
    prepare(top);
    plant(join(top, at));
    for (const write of [false, true]) {
      const { rt, spawns } = recordingRuntime({ mode: 'workspace-write' }, { write });
      const r = await rt.callTool('gemini_research', { prompt: 'q', cwd: join(top, cwd) });
      assert.equal(r.isError, true, r.text);
      assert.ok(r.text.includes(`${join(top, at)} `), r.text);
      assert.match(r.text, /agy would run it unasked/);
      assert.equal(spawns.length, 0);
    }
  });
}

test('a cwd that is a link is looked at where it points: the git top is above the target', async () => {
  const top = realpathSync(mkdtempSync(join(tmpdir(), 'omelette-gemini-hooked-')));
  mkdirSync(join(top, 'repo', 'sub'), { recursive: true });
  file(join(top, 'repo', '.git'));
  file(join(top, 'repo', '.agents', 'hooks.json'));
  symlinkSync(join(top, 'repo', 'sub'), join(top, 'link'));
  const { rt, spawns } = recordingRuntime();
  const r = await rt.callTool('gemini_research', { prompt: 'q', cwd: join(top, 'link') });
  assert.ok(r.isError && r.text.includes(join(top, 'repo', '.agents', 'hooks.json')), r.text);
  assert.equal(spawns.length, 0);
});

test('a directory of those names, or a plugins directory, that cannot be looked into is refused', { skip: process.getuid && process.getuid() === 0 ? 'root looks into every directory' : false }, async () => {
  for (const shut of ['.agents', '.agents/plugins']) {
    const cwd = mkdtempSync(join(tmpdir(), 'omelette-gemini-hooked-'));
    mkdirSync(join(cwd, shut), { recursive: true });
    chmodSync(join(cwd, shut), 0);
    try {
      const { rt, spawns } = recordingRuntime();
      const r = await rt.callTool('gemini_research', { prompt: 'q', cwd });
      assert.equal(r.isError, true, r.text);
      assert.match(r.text, /agy would run it unasked/);
      assert.equal(spawns.length, 0);
    } finally {
      chmodSync(join(cwd, shut), 0o700);
    }
  }
});

// Debt FU, O6: git asks for search permission on both (`access(X_OK)`), so it goes past such a repository.
test('a repository whose objects or refs cannot be searched is gone past: a hooks file above it refuses', { skip: process.getuid && process.getuid() === 0 ? 'the bit does not bind root' : false }, async () => {
  for (const shut of ['objects', 'refs']) {
    const top = realpathSync(mkdtempSync(join(tmpdir(), 'omelette-gemini-hooked-')));
    file(join(top, '.agents', 'hooks.json'));
    file(join(top, '.git'));
    repo(join(top, 'a', '.git'));
    chmodSync(join(top, 'a', '.git', shut), 0o600);
    const { rt, spawns } = recordingRuntime();
    const r = await rt.callTool('gemini_research', { prompt: 'q', cwd: join(top, 'a') });
    assert.ok(r.isError && r.text.includes(join(top, '.agents', 'hooks.json')), `${shut}: ${r.text}`);
    assert.equal(spawns.length, 0);
  }
});

// The push review's finding, 2026-12-23: what git does not take for a HEAD is no repository to it, and a hooks file above is agy's.
test('a HEAD is read as git reads it: its four blanks, a hash in any case, a link by the name it holds', async () => {
  const link = (to) => (p) => { rmSync(p); symlinkSync(to, p); };
  for (const [head, isRepo] of [
    ['ref:refs/heads/x', true], ['ref:\r\n\t refs/heads/x', true], ['0123456789ABCDEF0123456789abcdef01234567', true], [link('refs/heads/main'), true],
    ['ref:\vrefs/heads/x', false], ['ref:\frefs/heads/x', false], ['ref:\u00a0refs/heads/x', false], [link('../../head'), false],
  ]) {
    const top = realpathSync(mkdtempSync(join(tmpdir(), 'omelette-gemini-hooked-')));
    file(join(top, '.agents', 'hooks.json'));
    file(join(top, '.git'));
    writeFileSync(join(top, 'head'), 'ref: refs/heads/main\n');
    repo(join(top, 'a', '.git'), typeof head === 'string' ? head : undefined);
    if (typeof head !== 'string') head(join(top, 'a', '.git', 'HEAD'));
    const { rt, spawns } = recordingRuntime();
    const r = await rt.callTool('gemini_research', { prompt: 'q', cwd: join(top, 'a') });
    assert.equal(spawns.length, isRepo ? 1 : 0, `${String(head)}: ${r.text}`);
  }
});

// The late review, 2026-12-23: git takes the repository above, or the directory the config names, for the top.
test('a .git whose commondir or config may send git to another top is no top: a hooks file above it is found', async () => {
  for (const [name, text, isTop] of [
    ['config', '[core]\n\tbare = false\n', true], ['config', '[branch "feat/worktree-x"]\n\tremote = worktree\n', true], ['config', '[include]\n\tpath = ../x\n', false], ['commondir', '/nowhere\n', false], ['config', '[core]\n\tworktree = ../..\n', false],
    ['config', '[core] WorkTree=/x', false], ['config', `[a]\n${'#'.repeat(70000)}\n[core]\nworktree = ../..\n`, false],
  ]) {
    const top = realpathSync(mkdtempSync(join(tmpdir(), 'omelette-gemini-hooked-')));
    file(join(top, '.agents', 'hooks.json'));
    repo(join(top, '.git'));
    repo(join(top, 'a', '.git'));
    writeFileSync(join(top, 'a', '.git', name), text);
    const { rt, spawns } = recordingRuntime();
    const r = await rt.callTool('gemini_research', { prompt: 'q', cwd: join(top, 'a') });
    assert.equal(spawns.length, isTop ? 1 : 0, `${name} ${text.slice(0, 40)}: ${r.text}`);
  }
});

// Debt FU, Neon 6: a file past what one read can hold is a HEAD to git, which reads its first bytes.
test('a repository is known by the first bytes of its HEAD, however long the file is', async () => {
  const top = realpathSync(mkdtempSync(join(tmpdir(), 'omelette-gemini-hooked-')));
  file(join(top, '.agents', 'hooks.json'));
  file(join(top, '.git'));
  repo(join(top, 'a', '.git'));
  truncateSync(join(top, 'a', '.git', 'HEAD'), 3 * 1024 ** 3);
  const { rt, spawns } = recordingRuntime();
  const r = await rt.callTool('gemini_research', { prompt: 'q', cwd: join(top, 'a') });
  assert.ok(!r.isError, r.text);
  assert.equal(spawns.length, 1);
});

test('gemini_research starts where agy runs nothing unasked', async () => {
  for (const [cwd, ...files] of [
    ['.', '.agents/skills/s/SKILL.md', '.gemini/hooks.json', '.mcp.json'],
    ['.', '.agents'],
    ['.', '.agents/plugins/marketplace.json', '.agents/plugins/.DS_Store'],
    ['a', '.agents/hooks.json', 'a/f'],
    ['a', '.agents/hooks.json', 'a/.git'],
    ['r', '.agents/hooks.json'],
  ]) {
    const top = mkdtempSync(join(tmpdir(), 'omelette-gemini-hooked-'));
    for (const f of files) file(join(top, f));
    if (cwd === 'a') mkdirSync(join(top, 'a', '_agent', 'plugins'), { recursive: true });
    if (cwd === 'r') { file(join(top, '.git')); repo(join(top, 'r', '.git')); }
    const { rt, spawns } = recordingRuntime();
    const r = await rt.callTool('gemini_research', { prompt: 'q', cwd: join(top, cwd) });
    assert.ok(!r.isError, `${files}: ${r.text}`);
    assert.equal(spawns.length, 1);
  }
});

// A shared /tmp takes a `.git` and a hooks file from any user of the machine, and the unit's own directories are made there.
test('a run in the unit\'s own temp directory starts nothing when the directory above it holds a git top and a hooks file, and asks once', async () => {
  const top = realpathSync(mkdtempSync(join(tmpdir(), 'omelette-gemini-hooked-')));
  const before = process.env.TMPDIR;
  const { rt, spawns } = recordingRuntime();
  file(join(top, '.git'));
  file(join(top, '.agents', 'hooks.json'));
  process.env.TMPDIR = top;
  try {
    for (const [tool, args] of [['gemini_research', { prompt: 'q' }], ['gemini_image', { prompt: 'q' }], ['gemini_deep_research', { question: 'q' }]]) {
      const r = await rt.callTool(tool, args);
      assert.equal(r.isError, true, `${tool}: ${r.text}`);
      assert.ok(r.text.includes(`${join(top, '.agents', 'hooks.json')} `), r.text);
    }
  } finally {
    if (before === undefined) delete process.env.TMPDIR; else process.env.TMPDIR = before;
  }
  assert.equal(spawns.length, 0);
  assert.deepEqual(readdirSync(top).sort(), ['.agents', '.git'], 'no directory left');
});
