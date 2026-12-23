/**
 * omelette-fleet :: test/keep-clean-templates.test.mjs
 * Spec 2026-12-04 keep-clean, Design C: the rendered rules and definitions
 * carry the line length, the sweep's housekeeping, what the session removes,
 * and what a coder, a tester and a reviewer leave behind.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { renderAgentFile, renderRulesFile } from '../core/rules.mjs';

// Harness 2026-12-10, rules lines 30 and 40: the 400-character number goes (L1),
// the sweep's line is shortened and its keys move to docs/CONFIG.md (L3, prompt audit M5).
const L1 = "- **What is long goes to a file in `.omelette/reports/`,** and the ledger line carries that file's name.";
const L3 = "- **The sweep also prunes `.omelette/`:** a report that no ledger in `.omelette/`, no register line and no backlog line names is deleted after 14 days (`touched-*.md`) or 60 (any other), and a standing ledger (`branch: main`, `master` or `trunk`) grown past its size limit is cut at its last handoff into `.omelette/archive/` — the one rewrite of a curated file, and the sweep's alone. Keys and limits: `docs/CONFIG.md`.";
const L2 = "- **What the session removes itself.** When a plan closes, the plan's large diffs and patches in `.omelette/reports/` go with its branch (git holds them), and the worktrees of merged branches are removed. At a release, the backlog's done items are struck, or moved to `.omelette/archive/backlog-<date>.md`.";
const C1 = '- Before reporting, remove every scratch file and directory this run made outside your report and the files of your task, and never anything this run did not create.';
const CODER_LAST = "then the report's last line: `left behind: none`, or `left behind:` with each scratch file or directory that stays and why.";
const T1 = "Before each report — the first, and the second pass's — remove every scratch file and directory your run made outside your report and your own test file, the second pass's plain copy of the repository included, and never anything your run did not create. Each report's last line is `left behind: none`, or `left behind:` with each one that stays and why.";
const R1 = "Should a run of yours leave a scratch file or directory anyway — a suite run's output, a temp file — remove it before reporting, and only what your run created.";
const R2 = "then the verdict line, then the report's last line: `left behind: none`, or `left behind:` with what your run left and why.";
const R3 = "5. Close with one verdict line: `ship`, `do not ship` or `needs-check` — with `needs-check`, name what must be checked. The verdict ends the review; the report's last line, `left behind:`, follows it.";
const R4 = 'so never use either to create, change, move or delete anything else, save removing what your own run created outside the report.';
// Debt D3, 2026-12-23: the probe rules, after each template's own opening words.
const PROBES = "probe in a real shell runs no loop of any kind, gives every child a timeout of 5 seconds at most and kills its whole process group at the end; read `ps` before you report, and name anything of yours that still runs. Never run `sudo`, `su`, `doas` or anything else that asks for authentication: a probe that hands generated commands to a shell has a directory of your own first on its PATH, with `sudo`, `su` and `doas` stubs in it that exit 1, and no generator names them. Scratch goes to a directory of your own under the temp directory, never the operator's home.";

/** One Markdown section: its heading line up to the next heading of the same or a higher level. */
function section(md, heading) {
  const from = md.indexOf(`\n${heading}\n`);
  assert.notEqual(from, -1, `${heading} present`);
  const next = /\n#{1,2} /g;
  next.lastIndex = from + 1;
  const m = next.exec(md);
  return md.slice(from, m ? m.index : undefined);
}

for (const merge of ['session', 'pr']) {
  test(`"Ledger and handoff" carries the line length after the ledger rule, then the sweep's housekeeping and what the session removes after the plan-close rule, once each (${merge})`, () => {
    const text = renderRulesFile('1.2.0', { merge });
    const all = text.split('\n');
    const own = section(text, '## Ledger and handoff').split('\n');
    for (const line of [L1, L3, L2]) assert.equal(all.filter((l) => l === line).length, 1, line.slice(0, 60));
    const keep = own.findIndex((l) => l.startsWith('- **Keep a ledger from the first step of a plan**'));
    assert.equal(own[keep + 1], L1);
    const closes = own.findIndex((l) => l.startsWith('- **A plan closes when its branch is merged and deleted.**'));
    assert.deepEqual(own.slice(closes + 1, closes + 3), [L3, L2]);
  });
}

test('all five definitions carry the probe rules, in the same words', () => {
  for (const name of ['omelette-coder.md', 'omelette-coder-medium.md', 'omelette-coder-hard.md', 'omelette-tester.md', 'omelette-reviewer.md']) {
    assert.ok(renderAgentFile(name, '1.2.0').includes(PROBES), name);
  }
});

test('the three coders, the tester and the reviewer clear their own scratch and end each report with a `left behind:` line', () => {
  for (const name of ['omelette-coder.md', 'omelette-coder-medium.md', 'omelette-coder-hard.md']) {
    const text = renderAgentFile(name, '1.2.0');
    assert.ok(text.split('\n').includes(C1), `${name}: the scratch rule`);
    assert.ok(text.includes(CODER_LAST), `${name}: the report's last line`);
  }
  assert.ok(renderAgentFile('omelette-tester.md', '1.2.0').split('\n').includes(T1));
  const reviewer = renderAgentFile('omelette-reviewer.md', '1.2.0');
  assert.ok(reviewer.includes(R1), 'the reviewer removes only what its run made');
  assert.ok(reviewer.includes(R2), 'the left-behind line follows the verdict');
  assert.ok(reviewer.split('\n').includes(R3), 'step 5: the verdict ends the review, the left-behind line follows it');
  assert.ok(reviewer.includes(R4), 'the rule against deleting names its one exception');
});
