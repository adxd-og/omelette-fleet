/**
 * omelette-fleet :: test/cli-versions.test.mjs
 * orphans E (spec docs/superpowers/specs/2026-12-09-orphans-design.md, E): each unit states the vendor CLI version
 * the release was measured on — the last row of MEASUREMENTS' vendor CLI matrix — and doctor's version line reads it
 * and the unit's floor.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import codex from '../units/codex/adapter.mjs';
import gemini from '../units/gemini/adapter.mjs';
import grok from '../units/grok/adapter.mjs';
import mistral from '../units/mistral/adapter.mjs';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));

// Spec E: «The release step that adds the matrix row also sets `measured`; a test compares the descriptors with the matrix's last row.»
test("each unit's measured is its CLI's version in the last row of the vendor CLI matrix", () => {
  const lines = readFileSync(join(ROOT, 'docs', 'MEASUREMENTS.md'), 'utf8').split('\n');
  const head = lines.indexOf('| omelette-fleet | agy | grok | codex-cli | vibe |');
  assert.ok(head >= 0, 'the matrix header, in the order agy, grok, codex-cli, vibe');
  const rows = [];
  for (let i = head + 2; i < lines.length && lines[i].startsWith('|'); i++) rows.push(lines[i]);
  const last = rows.at(-1).split('|').slice(1, -1).map((c) => c.trim());
  assert.deepEqual(
    { gemini: gemini.measured, grok: grok.measured, codex: codex.measured, mistral: mistral.measured },
    { gemini: last[1], grok: last[2], codex: last[3], mistral: last[4] },
    `the matrix's last row: ${rows.at(-1)}`,
  );
});
