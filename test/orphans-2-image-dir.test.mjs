/**
 * orphans-2 T5, change 1: an image call that left nothing in its directory leaves no directory; one that saved a file
 * keeps it and returns the path. One row per unit, each pinning its own adapter's `finally`. Fake vendor CLIs only.
 * The 1.15.1 panel: the directory goes by one rmdir (releaseWorkDir's `ifEmpty`), so a file is never removed with it.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import geminiUnit from '../units/gemini/adapter.mjs';
import codexUnit from '../units/codex/adapter.mjs';
import { releaseWorkDir, takeWorkDir } from '../core/spawn.mjs';
import { createUnitRuntime } from '../core/unit.mjs';

test('releaseWorkDir with ifEmpty is one rmdir: an empty directory goes; one holding a file — written after any look a check could have taken — keeps it, and nothing throws', () => {
  const empty = takeWorkDir(join(tmpdir(), 'omelette-orphans2-release-'));
  releaseWorkDir(empty, { ifEmpty: true });
  assert.equal(existsSync(empty), false);
  const full = takeWorkDir(join(tmpdir(), 'omelette-orphans2-release-'));
  try {
    writeFileSync(join(full, 'late.png'), 'PNG');
    releaseWorkDir(full, { ifEmpty: true });
    assert.equal(readFileSync(join(full, 'late.png'), 'utf8'), 'PNG');
  } finally { rmSync(full, { recursive: true, force: true }); }
});

/** The unit with its vendor binary replaced by `node <fake>`. */
const wrap = (unit, env, fake) => createUnitRuntime(
  { ...unit, tools: unit.tools.map((t) => (t.run ? { ...t, run: (a, ctx) => t.run(a, { ...ctx, spawn: (o) => ctx.spawn({ ...o, args: [fake, ...o.args] }) }) } : t)) },
  { env },
);

// The fake records its cwd, then saves an image there and answers with its path when the `save` flag file exists, or fails.
const FAKES = {
  gemini: (rec, flag) => [
    'import { existsSync, writeFileSync } from "node:fs";',
    'import { join } from "node:path";',
    `writeFileSync(${JSON.stringify(rec)}, process.cwd());`,
    `if (existsSync(${JSON.stringify(flag)})) {`,
    '  writeFileSync(join(process.cwd(), "img.png"), "PNG");',
    '  process.stdout.write(JSON.stringify({ status: "SUCCESS", response: "Saved it to " + join(process.cwd(), "img.png") }));',
    '} else { process.stderr.write("boom"); process.exit(1); }',
  ],
  codex: (rec, flag) => [
    'import { existsSync, writeFileSync } from "node:fs";',
    'import { join } from "node:path";',
    'let s=""; process.stdin.on("data", (c) => s += c).on("end", () => {',
    '  const args = process.argv.slice(2); const cwd = args[args.indexOf("-C") + 1];',
    `  writeFileSync(${JSON.stringify(rec)}, cwd);`,
    '  const line = (o) => process.stdout.write(JSON.stringify(o) + "\\n");',
    `  if (!existsSync(${JSON.stringify(flag)})) { process.stderr.write("boom"); process.exit(1); }`,
    '  writeFileSync(join(cwd, "image.png"), "PNG");',
    '  line({ type: "item.completed", item: { type: "agent_message", text: join(cwd, "image.png") } });',
    '  line({ type: "turn.completed", usage: { input_tokens: 1, output_tokens: 1 } });',
    '});',
  ],
};
const UNITS = [
  ['gemini', geminiUnit, 'gemini_image', 'AGY_BIN', 'omelette-gemini-image-'],
  ['codex', codexUnit, 'codex_image', 'CODEX_BIN', 'omelette-codex-image-'],
];

for (const [name, unit, tool, binVar, prefix] of UNITS) {
  test(`${tool}: a call that failed with nothing saved leaves no ${prefix}* directory; one that saved a file keeps it and returns its path`, async () => {
    const base = realpathSync(mkdtempSync(join(tmpdir(), 'omelette-orphans2-img-')));
    const tmp = join(base, 'tmp');
    mkdirSync(tmp);
    const rec = join(base, 'cwd.txt');
    const flag = join(base, 'save');
    const fake = join(base, `fake-${name}.mjs`);
    writeFileSync(fake, FAKES[name](rec, flag).join('\n'));
    const rt = wrap(unit, { ...process.env, TMPDIR: tmp, OMELETTE_HOME: base, [binVar]: process.execPath }, fake);
    const dirs = () => readdirSync(tmp).filter((f) => f.startsWith(prefix));
    const saved = process.env.TMPDIR;
    process.env.TMPDIR = tmp; // os.tmpdir() of this process is where the adapter makes its directory
    try {
      const failed = await rt.callTool(tool, { prompt: 'a cat' });
      assert.equal(failed.isError, true, failed.text);
      const ran = readFileSync(rec, 'utf8');
      assert.ok(ran.includes(prefix), ran);
      assert.equal(existsSync(ran), false, `left behind: ${ran}`);
      assert.deepEqual(dirs(), []);

      writeFileSync(flag, '');
      const ok = await rt.callTool(tool, { prompt: 'a cat' });
      assert.ok(!ok.isError, ok.text);
      assert.equal(readFileSync(ok.text, 'utf8'), 'PNG');
      assert.equal(dirname(ok.text), readFileSync(rec, 'utf8'));
      assert.equal(dirs().length, 1);
    } finally {
      if (saved === undefined) delete process.env.TMPDIR; else process.env.TMPDIR = saved;
      rt.shutdown();
      rmSync(base, { recursive: true, force: true });
    }
  });
}
