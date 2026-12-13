/**
 * orphans-2 T5, the session's ruling on the first rider: the image call's work directory is kept when it holds at least
 * one entry — a file the model saved under another name included — and removed only when it is empty. Fake vendor CLIs.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import geminiUnit from '../units/gemini/adapter.mjs';
import codexUnit from '../units/codex/adapter.mjs';
import { createUnitRuntime } from '../core/unit.mjs';

const wrap = (unit, env, fake) => createUnitRuntime(
  { ...unit, tools: unit.tools.map((t) => (t.run ? { ...t, run: (a, ctx) => t.run(a, { ...ctx, spawn: (o) => ctx.spawn({ ...o, args: [fake, ...o.args] }) }) } : t)) },
  { env },
);

// The fake saves `note.txt` (never an image, never the name the prompt asked for) into its cwd; `MODE` says how it ends.
const GEMINI = [
  'import { writeFileSync } from "node:fs";',
  'import { join } from "node:path";',
  'writeFileSync(join(process.cwd(), "note.txt"), "x");',
  'if (process.env.FAKE_MODE === "fail") { process.stderr.write("boom"); process.exit(1); }',
  'process.stdout.write(JSON.stringify({ status: "SUCCESS", response: "I wrote my notes, no picture" }));',
];
const CODEX = [
  'import { writeFileSync } from "node:fs";',
  'import { join } from "node:path";',
  'process.stdin.resume(); process.stdin.on("end", () => {',
  '  const args = process.argv.slice(2); const cwd = args[args.indexOf("-C") + 1];',
  '  writeFileSync(join(cwd, "note.txt"), "x");',
  '  if (process.env.FAKE_MODE === "fail") { process.stderr.write("boom"); process.exit(1); }',
  '  const line = (o) => process.stdout.write(JSON.stringify(o) + "\\n");',
  '  line({ type: "item.completed", item: { type: "agent_message", text: "I wrote my notes, no picture" } });',
  '  line({ type: "turn.completed", usage: { input_tokens: 1, output_tokens: 1 } });',
  '});',
];
const UNITS = [
  ['gemini', geminiUnit, 'gemini_image', 'AGY_BIN', 'omelette-gemini-image-', GEMINI],
  ['codex', codexUnit, 'codex_image', 'CODEX_BIN', 'omelette-codex-image-', CODEX],
];

for (const [name, unit, tool, binVar, prefix, fakeSrc] of UNITS) {
  for (const mode of ['fail', 'ok']) {
    test(`${tool}: a ${mode === 'fail' ? 'failed' : 'finished'} run that saved only a file under another name keeps its directory`, async () => {
      const base = realpathSync(mkdtempSync(join(tmpdir(), 'omelette-tester-orphans2-img-')));
      const tmp = join(base, 'tmp');
      mkdirSync(tmp);
      const fake = join(base, `fake-${name}.mjs`);
      writeFileSync(fake, fakeSrc.join('\n'));
      const rt = wrap(unit, { ...process.env, TMPDIR: tmp, OMELETTE_HOME: base, [binVar]: process.execPath, FAKE_MODE: mode }, fake);
      const saved = process.env.TMPDIR;
      process.env.TMPDIR = tmp;
      try {
        const r = await rt.callTool(tool, { prompt: 'a cat' });
        assert.equal(r.isError, true, r.text);
        const dirs = readdirSync(tmp).filter((f) => f.startsWith(prefix));
        assert.equal(dirs.length, 1, `directories: ${dirs}`);
        assert.deepEqual(readdirSync(join(tmp, dirs[0])), ['note.txt']);
        assert.equal(existsSync(join(tmp, dirs[0], 'note.txt')), true);
      } finally {
        if (saved === undefined) delete process.env.TMPDIR; else process.env.TMPDIR = saved;
        rt.shutdown();
        rmSync(base, { recursive: true, force: true });
      }
    });
  }
}

// A directory that cannot be listed is KEPT (session ruling): what cannot be seen is not removed, and removing a locked,
// non-empty one would throw out of the `finally` and replace the call's own answer. The run chmods its cwd to 000 —
// empty (FAKE_FILE unset) or after saving `note.txt` (set) — and fails.
const SKIP_UNLISTABLE = process.platform === 'win32' || (process.getuid && process.getuid() === 0);
const UNLISTABLE = {
  gemini: [
    'import { chmodSync, writeFileSync } from "node:fs";',
    'import { join } from "node:path";',
    'if (process.env.FAKE_FILE) writeFileSync(join(process.cwd(), "note.txt"), "x");',
    'chmodSync(process.cwd(), 0o000);',
    'process.stderr.write("boom"); process.exit(1);',
  ],
  codex: [
    'import { chmodSync, writeFileSync } from "node:fs";',
    'import { join } from "node:path";',
    'process.stdin.resume(); process.stdin.on("end", () => {',
    '  const args = process.argv.slice(2); const cwd = args[args.indexOf("-C") + 1];',
    '  if (process.env.FAKE_FILE) writeFileSync(join(cwd, "note.txt"), "x");',
    '  chmodSync(cwd, 0o000);',
    '  process.stderr.write("boom"); process.exit(1);',
    '});',
  ],
};
for (const [name, unit, tool, binVar, prefix] of UNITS) {
  for (const withFile of [false, true]) {
    test(`${tool}: ${withFile ? "a non-empty" : "an empty"} directory the run left unlistable is kept, and the call's own error stands`, { skip: SKIP_UNLISTABLE }, async () => {
      const base = realpathSync(mkdtempSync(join(tmpdir(), 'omelette-tester-orphans2-img-')));
      const tmp = join(base, 'tmp');
      mkdirSync(tmp);
      const fake = join(base, `fake-${name}.mjs`);
      writeFileSync(fake, UNLISTABLE[name].join('\n'));
      const rt = wrap(unit, { ...process.env, TMPDIR: tmp, OMELETTE_HOME: base, [binVar]: process.execPath, ...(withFile ? { FAKE_FILE: '1' } : {}) }, fake);
      const saved = process.env.TMPDIR;
      process.env.TMPDIR = tmp;
      try {
        const r = await rt.callTool(tool, { prompt: 'a cat' });
        assert.equal(r.isError, true, r.text);
        assert.doesNotMatch(r.text, /EACCES|ENOTEMPTY|EPERM|rmdir|unlink/, `the removal's error replaced the call's own: ${r.text}`);
        assert.equal(readdirSync(tmp).filter((f) => f.startsWith(prefix)).length, 1, 'the directory stays');
      } finally {
        for (const f of readdirSync(tmp)) { try { chmodSync(join(tmp, f), 0o700); } catch { /* gone */ } }
        if (saved === undefined) delete process.env.TMPDIR; else process.env.TMPDIR = saved;
        rt.shutdown();
        rmSync(base, { recursive: true, force: true });
      }
    });
  }
}
