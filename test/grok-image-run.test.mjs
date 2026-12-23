/**
 * omelette-fleet :: test/grok-image-run.test.mjs
 * Where a Grok image run stands: a fresh empty directory of its own, gone after
 * the run however it ended, unless an image was saved in it. And no effort on
 * its argv. A script stands in for the CLI.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { createUnitRuntime } from '../core/unit.mjs';
import unit from '../units/grok/adapter.mjs';

/** The unit over a fake CLI that files its argv, its cwd and what the cwd holds, then runs `then`. */
function fakeGrok(then, config = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'omelette-grok-image-run-test-'));
  const records = [];
  const fake = join(dir, 'fake-grok.mjs');
  const seen = join(dir, 'seen.json');
  const saved = join(dir, 'saved.jpg');
  const source = join(dir, 'source.jpg');
  writeFileSync(source, 'JPEG');
  writeFileSync(fake, [
    'import { readdirSync, writeFileSync } from "node:fs";',
    `writeFileSync(${JSON.stringify(seen)}, JSON.stringify({ argv: process.argv.slice(2), cwd: process.cwd(), holds: readdirSync(".") }));`,
    `const saved = ${JSON.stringify(saved)};`,
    then,
  ].join('\n'));
  writeFileSync(join(dir, 'fleet.config.json'), JSON.stringify({ units: { grok: { timeoutS: 5, ...config } } }));
  const rt = createUnitRuntime(
    { ...unit, tools: unit.tools.map((t) => (t.run ? { ...t, run: (a, ctx) => t.run(a, { ...ctx, spawn: (o) => ctx.spawn({ ...o, args: [fake, ...o.args] }) }) } : t)) },
    { env: { ...process.env, OMELETTE_HOME: dir, GROK_BIN: process.execPath }, onResult: (r) => records.push(r) },
  );
  return {
    records,
    saved,
    call: (tool) => rt.callTool(tool, { prompt: 'q', ...(tool === 'grok_image_edit' ? { imagePath: source } : {}) }),
    seen: () => JSON.parse(readFileSync(seen, 'utf8')),
  };
}

test('an image run stands in a fresh empty directory, named by --cwd and gone after it, and sends no effort and records none', async () => {
  for (const tool of ['grok_image', 'grok_image_edit']) {
    const grok = fakeGrok('writeFileSync(saved, "JPEG"); process.stdout.write(saved);', { effort: 'high' });
    const r = await grok.call(tool);
    assert.deepEqual([r.isError, r.text], [undefined, grok.saved]);
    const { argv, cwd, holds } = grok.seen();
    assert.ok(argv.includes('--cwd'), argv.join(' '));
    const named = argv[argv.indexOf('--cwd') + 1];
    assert.equal(cwd, join(realpathSync(dirname(named)), basename(named)), tool);
    assert.notEqual(cwd, process.cwd());
    assert.deepEqual(holds, []);
    assert.ok(!argv.includes('--reasoning-effort'), argv.join(' '));
    assert.equal(grok.records[0].effort, '', 'the configured effort is not claimed');
    assert.ok(!existsSync(cwd), `${cwd} is still there`);
  }
});

test('the directory of an image run that failed or was killed is removed too, whatever else it holds', async () => {
  for (const end of ['process.exit(1);', 'setTimeout(() => {}, 5000);']) {
    const grok = fakeGrok(`if (!process.argv.includes("--cwd")) process.exit(2);\nwriteFileSync("notes.txt", "x"); ${end}`, { timeoutS: 1 });
    const r = await grok.call('grok_image');
    assert.equal(r.isError, true, r.text);
    assert.notEqual(grok.seen().cwd, process.cwd());
    assert.ok(!existsSync(grok.seen().cwd), r.text);
  }
});

test('an image the CLI saved in that directory is the answer and stays on disk, named by the run or not', async () => {
  for (const said of ['process.cwd() + "/made.jpg"', '"done"']) {
    const grok = fakeGrok(`if (!process.argv.includes("--cwd")) process.exit(2);\nwriteFileSync("made.jpg", "JPEG"); process.stdout.write(${said});`);
    const r = await grok.call('grok_image');
    assert.equal(r.isError, undefined, r.text);
    assert.equal(realpathSync(r.text), join(grok.seen().cwd, 'made.jpg'));
  }
});

test('an empty image is no image: the error says so and its directory stays; beside a whole one the answer is partial', async () => {
  const alone = fakeGrok('writeFileSync("cat.jpg", ""); process.stdout.write("Saved it.");');
  const r = await alone.call('grok_image');
  assert.equal(r.isError, true, r.text);
  assert.match(r.text, /the image file it saved is empty \(0 bytes\)/);
  assert.ok(existsSync(join(alone.seen().cwd, 'cat.jpg')));
  const beside = fakeGrok('writeFileSync("cat.jpg", ""); writeFileSync(saved, "JPEG"); process.stdout.write(`Saved ${saved}, then ${process.cwd()}/cat.jpg`);');
  assert.equal((await beside.call('grok_image')).text, beside.saved);
});
