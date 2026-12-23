// honest-runs, fix round F (spec git show 376fc0a:docs/superpowers/specs/2026-12-09-honest-runs-design.md, sections C and E, and the two
// rulings after it): the tester's rows. What the implementer's rows leave to a mutant: the home's account for a PATH entry
// (spelling outside every denied place, a home named by a link, a sibling that only shares a prefix), the twenty archive
// reads that fragments must not use up, a real lane cut met by the print, the stamp forms the compaction gate reads, the
// print's comparison with a handoff dropped for room, and the deps check's git child keeping the operator's excludes.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BILLING_ENV } from '../core/spawn.mjs';
import { handoffStamp, laneArchiveName, newerArchivedHandoff } from '../core/ledger.mjs';
import { HOOK_FILES, renderHookFile } from '../core/rules.mjs';
import { lastHandoffFresh } from '../mods/omelette-fleet/hooks/handoff.mjs';
import { checkDeps, pathWithoutDenied } from '../units/gemini/test-run.mjs';
import { PRINT_MARKER, ledger, printed, project } from './fixtures/ledger-1.7.3.mjs';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const BASE = realpathSync(mkdtempSync(join(tmpdir(), 'tester-hrf-')));
after(() => rmSync(BASE, { recursive: true, force: true }));

// ---- C: the PATH rule, rulings 1 -------------------------------------------------------------------------------------

/** `dir` spelled in no denied place: by /var or /tmp on macOS, where every directory a test makes lies in one; by a link beside it elsewhere. */
function respelled(dir, name) {
  if (dir.startsWith('/private/')) return dir.slice('/private'.length);
  symlinkSync(dir, join(BASE, name));
  return join(BASE, name);
}

test('a PATH entry spelled outside every denied place that resolves into the home is kept, though the home lies under a denied place', () => {
  const T = join(BASE, 'c1-T');
  const home = join(T, 'home'); // the home itself lies under the denied T
  mkdirSync(join(home, '.nvm', 'bin'), { recursive: true });
  const entry = join(respelled(join(home, '.nvm'), 'c1-nvm'), 'bin');
  assert.equal(pathWithoutDenied([entry, '/usr/sbin'].join(':'), { tmproot: T, home }), [entry, '/usr/sbin'].join(':'));
});

test('a home named by a link: an entry spelled under the link and resolving into the real home is kept; one resolving out of it, or into a sibling that shares the prefix, goes', () => {
  const T = join(BASE, 'c2-T');
  const realHome = join(T, 'home');
  const sibling = join(T, 'home-extra'); // shares the home's name as a prefix, is not inside it
  for (const d of [join(realHome, '.nvm', 'bin'), join(sibling, 'bin'), join(T, 'elsewhere', 'bin')]) mkdirSync(d, { recursive: true });
  const link = respelled(realHome, 'c2-home-link');
  symlinkSync(sibling, join(realHome, 'sib')); // inside the home, out of it
  symlinkSync(join(T, 'elsewhere'), join(link, 'out')); // spelled under the home link, resolves to a denied place outside it
  const inherited = [join(link, '.nvm', 'bin'), join(link, 'sib', 'bin'), join(link, 'out', 'bin'), join(sibling, 'bin'), '/usr/sbin'].join(':');
  assert.equal(pathWithoutDenied(inherited, { tmproot: T, home: link }), [join(link, '.nvm', 'bin'), '/usr/sbin'].join(':'));
  assert.equal(pathWithoutDenied(inherited, { tmproot: T, home: realHome }), [join(link, '.nvm', 'bin'), '/usr/sbin'].join(':'));
});

test('an entry spelled outside the denied places that resolves into one outside the home is dropped, with a home given and without', () => {
  const T = join(BASE, 'c3-T');
  const home = join(BASE, 'c3-home');
  mkdirSync(join(T, 'tools', 'bin'), { recursive: true });
  mkdirSync(home);
  const link = join(BASE, 'c3-link');
  symlinkSync(join(T, 'tools'), link);
  const inherited = [join(link, 'bin'), '/usr/sbin', '', 'relative/bin'].join(':');
  assert.equal(pathWithoutDenied(inherited, { tmproot: T, home }), ['/usr/sbin', '', 'relative/bin'].join(':'));
  assert.equal(pathWithoutDenied(inherited, { tmproot: T }), ['/usr/sbin', '', 'relative/bin'].join(':'));
  assert.equal(pathWithoutDenied(inherited, { tmproot: T, home: join(BASE, 'c3-no-such-home') }), ['/usr/sbin', '', 'relative/bin'].join(':'));
});

// ---- E: archive reads and lane fragments ------------------------------------------------------------------------------

const archived = (p, name, heading, at) => {
  const file = p.write(`.omelette/archive/${name}`, ledger('feat/x', heading, 'state'));
  if (at) utimesSync(file, new Date(at), new Date(at));
  return file;
};

test('fragments of a standing ledger do not use up the twenty archive reads: a real archive older than twenty of them is still read', () => {
  const p = project({ git: false });
  p.write('.omelette/ledger-lane.md', ledger('main', '## Handoff (2026-12-05 08:00 — kept)'));
  for (let i = 0; i < 25; i++) {
    archived(p, laneArchiveName('ledger-lane.md', `2026-11-${String(i + 1).padStart(2, '0')}`), '## Handoff (2026-12-06 — a fragment, newer by its date)', `2026-12-01T00:${String(i).padStart(2, '0')}:00Z`);
  }
  archived(p, 'ledger-plan.md', '## Handoff (2026-12-05 21:00 — plan out)', '2026-10-01T00:00:00Z');
  assert.deepEqual(newerArchivedHandoff(p.dir, { shown: '## Handoff (2026-12-05 08:00 — kept)' }), { name: 'ledger-plan.md', date: '2026-12-05', time: '21:00', title: 'plan out' });
});

test('a name is a fragment only for a standing ledger that is a regular file: a feature branch, a link, or no ledger at all leaves it a candidate; master and trunk make one', () => {
  const heading = '## Handoff (2026-12-05 — cut)';
  const fragment = (plan) => laneArchiveName(`ledger-${plan}.md`, '2026-12-05');
  const p = project({ git: false });
  const shown = '## Handoff (2026-12-05 08:00 — kept)';
  for (const [plan, branch] of [['trunkish', 'trunk'], ['masterish', 'master']]) {
    p.write(`.omelette/ledger-${plan}.md`, ledger(branch, shown));
    archived(p, fragment(plan), heading);
  }
  assert.equal(newerArchivedHandoff(p.dir, { shown }), null, 'master and trunk are standing');
  const q = project({ git: false });
  q.write('.omelette/ledger-feat.md', ledger('feat/feat', shown));
  archived(q, fragment('feat'), heading);
  assert.equal(newerArchivedHandoff(q.dir, { shown })?.name, fragment('feat'), 'a ledger on a feature branch is not cut');
  const r = project({ git: false });
  r.write('.omelette/real.md', ledger('main', shown));
  symlinkSync(join(r.dir, '.omelette', 'real.md'), join(r.dir, '.omelette', 'ledger-linked.md'));
  archived(r, fragment('linked'), heading);
  assert.equal(newerArchivedHandoff(r.dir, { shown })?.name, fragment('linked'), 'a link is no standing ledger');
  const s = project({ git: false });
  archived(s, fragment('gone'), heading);
  assert.equal(newerArchivedHandoff(s.dir, { shown })?.name, fragment('gone'), 'no ledger carries the name now');
});

// ---- E: the stamp forms the compaction gate reads ---------------------------------------------------------------------

test('every form the compaction gate reads as a time, handoffStamp reads as the same date and HH:MM; a one-digit hour pads', () => {
  const forms = [
    ['2026-12-05 21:03', '21:03'], ['2026-12-05\t21:03', '21:03'], ['2026-12-05   21:03', '21:03'], ['2026-12-05 9:05', '09:05'], ['2026-12-05T9:05', '09:05'],
    ['2026-12-05T21:03:09', '21:03'], ['2026-12-05 21:03:09.5', '21:03'], ['2026-12-05T21:03:09.552Z', '21:03Z'], ['2026-12-05 21:03Z', '21:03Z'],
    ['2026-12-05 21:03z', '21:03Z'], ['2026-12-05t21:03', '21:03'], ['2026-12-05 00:00', '00:00'], ['2026-12-05 23:59:59', '23:59'],
  ];
  for (const [form, time] of forms) {
    const heading = `## Handoff (${form} — t)`;
    const [y, mo, d] = form.slice(0, 10).split('-').map(Number);
    const [h, mi] = time.slice(0, 5).split(':').map(Number);
    assert.equal(lastHandoffFresh(heading, Date.UTC(y, mo - 1, d, h, mi)), true, `the gate reads ${form}`);
    assert.deepEqual(handoffStamp(heading), { date: '2026-12-05', time, title: 't' }, form);
  }
});

test('digits and a colon after the date that are no time are no time for handoffStamp either: the heading reads as date-only', () => {
  for (const junk of ['21:3', '21:033', '21:03:4', '021:03']) {
    const s = handoffStamp(`## Handoff (2026-12-05 ${junk} — t)`);
    assert.equal(s?.date, '2026-12-05', junk);
    assert.equal(s?.time, null, junk);
  }
  assert.equal(handoffStamp('## Handoff (2026-12-051 12:00 — t)'), null);
});

// ---- E: the print ----------------------------------------------------------------------------------------------------

const HOME = mkdtempSync(join(tmpdir(), 'omelette-home-hrf-'));
after(() => rmSync(HOME, { recursive: true, force: true }));
function guard() {
  const path = join(mkdtempSync(join(tmpdir(), 'omelette-guard-hrf-')), HOOK_FILES[0]);
  writeFileSync(path, renderHookFile(HOOK_FILES[0], '1.14.6', { enabled: true }, ROOT));
  return path;
}
function print(path, dir) {
  const r = spawnSync(process.execPath, [path], {
    input: JSON.stringify({ cwd: dir, hook_event_name: 'SessionStart', source: 'clear' }), encoding: 'utf8', cwd: dir, timeout: 20_000,
    env: { PATH: process.env.PATH, HOME },
  });
  assert.equal(r.signal, null, `the guard hung: ${r.stdout}${r.stderr}`);
  assert.equal(r.status, 0, r.stderr);
  return printed(r.stdout);
}
const GATE = (heading) => ledger('feat/gate', heading, 'state gate', 'closed 2026-12-05T21:10:00.000Z by sweep — 0 binding rulings → .omelette/decisions.md');

test('a lane cut the start print makes itself leaves a fragment that is no newer handoff, same day and no time', () => {
  const p = project({ git: false });
  const filler = Array.from({ length: 900 }, (_, i) => `line ${i} ${'x'.repeat(90)}`);
  p.write('.omelette/ledger-lane.md', ledger('main', '## Handoff (2026-12-05 — first)', ...filler, '## Handoff (2026-12-05 — second)', 'state second'));
  const out = print(guard(), p.dir);
  assert.ok(!out.includes('newer handoff:'), out.slice(0, 300));
  assert.ok(out.includes('## Handoff (2026-12-05 — second)'), out.slice(0, 300));
  assert.ok(p.read(`.omelette/archive/${laneArchiveName('ledger-lane.md', '2026-12-05')}`).includes('— first)'), 'the sweep did cut the lane');
});

test('a handoff of an untracked ledger that the print drops for room still counts: the line is no earlier than it', () => {
  const p = project({ git: false });
  const block = (tag, date) => [`## Handoff (${date} — ${tag})`, ...Array.from({ length: 39 }, (_, i) => `${tag[0].repeat(99)}${i % 10}`)];
  const a = p.write('.omelette/ledger-a.md', ledger('main', ...block('alpha', '2026-11-04')));
  const b = p.write('.omelette/ledger-b.md', `${['# notes', '', ...block('beta', '2026-11-06')].join('\n')}\n`);
  utimesSync(b, new Date('2026-11-01T00:00:00Z'), new Date('2026-11-01T00:00:00Z'));
  utimesSync(a, new Date('2026-11-02T00:00:00Z'), new Date('2026-11-02T00:00:00Z'));
  p.write('.omelette/decisions.md', `${Array.from({ length: 80 }, (_, i) => `- 2026-11-01 · p · Ruling(binding): ${String(i).padStart(2, '0')} ${'r'.repeat(80)}`).join('\n')}\n`);
  p.write('.omelette/backlog.md', ['| # | What |', '|---|---|', ...Array.from({ length: 60 }, (_, i) => `| ${i} | ${'y'.repeat(60)} |`), ''].join('\n'));
  p.write('.omelette/archive/ledger-old.md', GATE('## Handoff (2026-11-05 — release out)'));
  const out = print(guard(), p.dir);
  assert.ok(!out.includes('beta'), 'beta is dropped for room, as the existing row has it');
  assert.ok(!out.includes('newer handoff:'), `the archived 2026-11-05 is earlier than beta's 2026-11-06: ${out.slice(0, 200)}`);
});

test('a title and a name of nothing but tag characters (nine characters each once escaped) leave the print inside its cap, the line first', () => {
  const p = project({ git: false });
  const block = (tag) => [`## Handoff (2026-11-04 — ${tag})`, ...Array.from({ length: 39 }, (_, i) => `${tag[0].repeat(99)}${i % 10}`)];
  p.write('.omelette/ledger-a.md', ledger('main', ...block('alpha')));
  p.write('.omelette/ledger-b.md', ledger('main', ...block('beta')));
  p.write('.omelette/decisions.md', `${Array.from({ length: 80 }, (_, i) => `- 2026-11-01 · p · Ruling(binding): ${String(i).padStart(2, '0')} ${'r'.repeat(80)}`).join('\n')}\n`);
  p.write('.omelette/backlog.md', ['| # | What |', '|---|---|', ...Array.from({ length: 60 }, (_, i) => `| ${i} | ${'y'.repeat(60)} |`), ''].join('\n'));
  const tags = String.fromCodePoint(...Array.from({ length: 200 }, (_, i) => 0xe0041 + (i % 26)));
  p.write(`.omelette/archive/ledger-${String.fromCodePoint(...Array.from({ length: 50 }, () => 0xe0041))}.md`, GATE(`## Handoff (2026-11-05 — ${tags})`));
  const out = print(guard(), p.dir);
  assert.ok(Buffer.byteLength(PRINT_MARKER + out, 'utf8') <= 9500, `${Buffer.byteLength(PRINT_MARKER + out, 'utf8')} bytes`);
  assert.ok(out.startsWith('newer handoff: .omelette/archive/ledger-\\u{e0041}'), out.slice(0, 120));
  assert.ok(out.split('\n', 1)[0].endsWith('…)'), 'the title is cut to 119 characters and an ellipsis before it is escaped');
  assert.equal([...out.split('\n', 1)[0].matchAll(/\\u\{e00[0-9a-f]{2}\}/g)].length, 50 + 119, 'every tag character shown once, none halved');
});

test('an undated handoff in the root beside a dated one does not hide the line; the dated one decides', () => {
  const p = project({ git: false });
  p.write('.omelette/ledger-a.md', ledger('main', '## Handoff (no date here)', 'state a'));
  p.write('.omelette/ledger-b.md', ledger('main', '## Handoff (2026-12-05 15:00 — b)', 'state b'));
  p.write('.omelette/archive/ledger-gate.md', GATE('## Handoff (2026-12-05 21:03 — gate)'));
  assert.ok(print(guard(), p.dir).startsWith('newer handoff: .omelette/archive/ledger-gate.md (2026-12-05 21:03 — gate)\n'));
});

// ---- the deps check's git child ---------------------------------------------------------------------------------------

test('the deps check hands its check-ignore child no billing key, leaves the server\'s own environment whole, and still reads the global excludes', { skip: process.platform === 'win32' }, () => {
  const dir = join(BASE, 'deps');
  const fakeBin = join(dir, 'bin');
  mkdirSync(fakeBin, { recursive: true });
  const rec = join(dir, 'git-env');
  const real = execFileSync('/usr/bin/which', ['git'], { encoding: 'utf8', timeout: 5_000 }).trim();
  writeFileSync(join(fakeBin, 'git'), `#!/bin/bash -p\n/usr/bin/env -0 >> ${JSON.stringify(rec)}\nexec ${JSON.stringify(real)} "$@"\n`);
  chmodSync(join(fakeBin, 'git'), 0o755);
  const top = join(dir, 'work');
  mkdirSync(top, { recursive: true });
  const git = (...a) => execFileSync(real, ['-C', top, ...a], { stdio: 'pipe', timeout: 5_000, env: { PATH: process.env.PATH, HOME: dir, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' } });
  git('init', '-q');
  writeFileSync(join(top, 'README.md'), 'demo\n');
  git('add', '-A');
  git('-c', 'user.name=t', '-c', 'user.email=t@example.invalid', '-c', 'commit.gpgsign=false', 'commit', '-qm', 'one');
  mkdirSync(join(top, 'globaldeps'), { recursive: true });
  writeFileSync(join(dir, 'ignore'), 'globaldeps/\n');
  writeFileSync(join(dir, '.gitconfig'), `[core]\n\texcludesFile = ${join(dir, 'ignore')}\n`);
  const names = [...BILLING_ENV, 'HOME', 'PATH'];
  const saved = Object.fromEntries(names.map((k) => [k, process.env[k]]));
  Object.assign(process.env, Object.fromEntries(BILLING_ENV.map((k) => [k, `sk-${k}`])), { HOME: dir, PATH: `${fakeBin}:${saved.PATH}` });
  try {
    assert.deepEqual(checkDeps({ top, deps: ['globaldeps'], root: dir }), ['globaldeps'], 'accepted on the global excludes alone');
    for (const k of BILLING_ENV) assert.equal(process.env[k], `sk-${k}`, `${k} is still the server's`);
  } finally {
    for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  }
  const seen = readFileSync(rec, 'utf8').split('\0').map((kv) => kv.slice(0, kv.indexOf('=')));
  assert.ok(seen.includes('HOME'), 'the recording git ran');
  assert.deepEqual(BILLING_ENV.filter((k) => seen.includes(k)), [], 'a git child received a billing key');
});
