/**
 * omelette-fleet :: test/tester-debt-C7.test.mjs
 *
 * Debt plan C7 (two small parsers). Two rows beside the implementer's:
 *   1. an edit's SOURCE image is never the answer, also when the caller spelled
 *      its path with a leading `//` — the token is now collapsed to one slash
 *      before it is compared with the excluded path;
 *   2. "the scanner's own node at a path with a space" is that binary and no
 *      other: a path that merely begins with it, or holds it as an argument, is
 *      not a node's row.
 *
 * No real vendor binary; no network.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import unit from '../units/grok/adapter.mjs';
import { createUnitRuntime } from '../core/unit.mjs';
import { classifyStragglers, parsePs } from '../core/stragglers.mjs';

test('grok_image_edit: the source spelled //path is not handed back, though the answer names it after the new file', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'omelette-debt-c7-'));
  const source = `/${join(dir, 'source.jpg')}`; // `//…/source.jpg`: absolute, the same file
  const saved = join(dir, 'edited.jpg');
  writeFileSync(source, 'JPEG'); // written just now: the `since` gate does not exclude it
  const fake = join(dir, 'fake-grok.mjs');
  writeFileSync(fake, [
    'import { writeFileSync } from "node:fs";',
    `writeFileSync(${JSON.stringify(saved)}, "JPEG");`,
    `process.stdout.write("Saved to " + ${JSON.stringify(saved)} + " (edited from " + ${JSON.stringify(source)} + ")");`,
  ].join('\n'));
  writeFileSync(join(dir, 'fleet.config.json'), JSON.stringify({ units: { grok: { timeoutS: 5 } } }));
  const rt = createUnitRuntime(
    { ...unit, tools: unit.tools.map((t) => (t.run ? { ...t, run: (a, ctx) => t.run(a, { ...ctx, spawn: (o) => ctx.spawn({ ...o, args: [fake, ...o.args] }) }) } : t)) },
    { env: { ...process.env, OMELETTE_HOME: dir, GROK_BIN: process.execPath } },
  );
  const r = await rt.callTool('grok_image_edit', { prompt: 'make it blue', imagePath: source });
  assert.equal(r.isError, undefined, r.text);
  assert.equal(r.text, saved);
});

test("a server row is not a node's when the scanner's own spaced node only begins its first word, or is its argument", (t) => {
  const own = process.execPath;
  t.after(() => { process.execPath = own; });
  process.execPath = '/opt/My Tools/bin/node';
  const uid = typeof process.getuid === 'function' ? process.getuid() : 0;
  const rows = parsePs([
    ` 4270     1 ${uid}       03:00 /opt/My Tools/bin/node /opt/fleet/servers/gemini.mjs`,
    ` 4271     1 ${uid}       02:00 /opt/My Tools/bin/node-gyp /opt/fleet/servers/grok.mjs`,
    ` 4272     1 ${uid}       01:00 vim /opt/My Tools/bin/node /opt/fleet/servers/codex.mjs`,
  ].join('\n'));
  assert.deepEqual(classifyStragglers(rows, { roots: ['/opt/fleet'], self: 1 }).map((s) => s.pid), [4270]);
});
