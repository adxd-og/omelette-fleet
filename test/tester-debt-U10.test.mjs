/**
 * omelette-fleet :: test/tester-debt-U10.test.mjs
 * A Grok image saved in the run's own directory is paid for: the caller is told
 * where it is, and the path the tool answers is still there. And which file is
 * the answer: the one the run names, never an edit's source, never an old one.
 * A script stands in for the CLI.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createUnitRuntime } from '../core/unit.mjs';
import unit from '../units/grok/adapter.mjs';

/**
 * The unit over a fake CLI that runs `body` in the run's directory; `made()` is the path it noted. The body has
 * `source`, the image an edit is given, and `outside`, a path for a result of its own outside the run's directory.
 */
function fakeGrok(body, config = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'omelette-tester-u10-'));
  const fake = join(dir, 'fake-grok.mjs');
  const note = join(dir, 'made.txt');
  const source = join(dir, 'source.jpg');
  const outside = join(dir, 'result.jpg');
  writeFileSync(source, 'JPEG');
  writeFileSync(fake, [
    'import { mkdirSync, writeFileSync } from "node:fs";',
    'import { join } from "node:path";',
    `const made = (p) => writeFileSync(${JSON.stringify(note)}, p);`,
    `const source = ${JSON.stringify(source)};`,
    `const outside = ${JSON.stringify(outside)};`,
    body,
  ].join('\n'));
  writeFileSync(join(dir, 'fleet.config.json'), JSON.stringify({ units: { grok: { timeoutS: 4, ...config } } }));
  const rt = createUnitRuntime(
    { ...unit, tools: unit.tools.map((t) => (t.run ? { ...t, run: (a, ctx) => t.run(a, { ...ctx, spawn: (o) => ctx.spawn({ ...o, args: [fake, ...o.args] }) }) } : t)) },
    { env: { ...process.env, OMELETTE_HOME: dir, GROK_BIN: process.execPath } },
  );
  return {
    source,
    outside,
    call: (tool = 'grok_image') => rt.callTool(tool, { prompt: 'q', ...(tool === 'grok_image_edit' ? { imagePath: source } : {}) }),
    made: () => readFileSync(note, 'utf8'),
  };
}

const SAVE = 'const p = join(process.cwd(), "1.jpg"); writeFileSync(p, "JPEG"); made(p);';

// grok_image's description: "a run that was capped, killed or cancelled with the file already saved returns that path".
test('a run hard-killed before it printed anything, with its image saved in its directory, answers that path', async () => {
  const grok = fakeGrok(`${SAVE} setTimeout(() => {}, 5000);`);
  const r = await grok.call();
  assert.ok(existsSync(grok.made()), 'the image is kept');
  assert.equal(r.text.endsWith('/1.jpg') && !r.isError, true, r.text);
});

test('a run that printed nothing and ended by itself does not keep its image without saying where', async () => {
  for (const code of [0, 1]) {
    const grok = fakeGrok(`${SAVE} process.exitCode = ${code};`);
    const r = await grok.call();
    assert.ok(existsSync(grok.made()), 'the image is kept');
    assert.ok(r.text.includes('/1.jpg'), `exit ${code}: ${r.text}`);
  }
});

test('the path an image run answers is still on disk, however deep in the run\'s directory the image is', async () => {
  const grok = fakeGrok([
    'const d = join(process.cwd(), "a", "b", "c", "d"); mkdirSync(d, { recursive: true });',
    'const p = join(d, "1.jpg"); writeFileSync(p, "JPEG"); made(p); process.stdout.write(p);',
  ].join('\n'));
  const r = await grok.call();
  assert.equal(r.isError, undefined, r.text);
  assert.ok(r.text.endsWith('/a/b/c/d/1.jpg'), r.text);
  assert.ok(existsSync(r.text), `answered a path that is gone: ${r.text}`);
});

test('the image a run names outranks another file in its directory, so a copy of the source left there is not the answer', async () => {
  const grok = fakeGrok('writeFileSync("source.jpg", "JPEG"); writeFileSync(outside, "JPEG"); process.stdout.write(outside);');
  const r = await grok.call('grok_image_edit');
  assert.equal(r.isError, undefined, r.text);
  assert.equal(r.text, grok.outside);
});

test('an edit run that names only its source is an error, however newly the source was written', async () => {
  const grok = fakeGrok('process.stdout.write(source);');
  const r = await grok.call('grok_image_edit');
  assert.equal(r.isError, true, r.text);
});

test('an image older than the run is not its answer, though the run names it', async () => {
  const grok = fakeGrok('process.stdout.write(outside);');
  writeFileSync(grok.outside, 'JPEG');
  const hourAgo = new Date(Date.now() - 3_600_000);
  utimesSync(grok.outside, hourAgo, hourAgo);
  const r = await grok.call();
  assert.equal(r.isError, true, r.text);
});
