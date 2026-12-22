import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const read = (p) => readFileSync(join(ROOT, p), 'utf8');

test('the Gemini local-file route names gemini.allowRead', async () => {
  assert.match(read('rules/omelette-fleet.md').split('\n').find((l) => l.startsWith('| Reading local images')), /needs `gemini\.allowRead=true` \(SECURITY, Recommended agy allow-rules\)/);
  const pointer = /needs `gemini\.allowRead=true` in the fleet config; its cost: SECURITY/;
  const gemini = (await import('../units/gemini/adapter.mjs')).default;
  assert.match(gemini.instructions, pointer);
  assert.match(gemini.tools.find((t) => t.name === 'gemini_research').description, pointer);
  const grok = (await import('../units/grok/adapter.mjs')).default;
  assert.match(grok.tools.find((t) => t.name === 'grok_research').description, /gemini_research for images and PDFs \(outside its `cwd`, with `gemini\.allowRead`\)/);
});
