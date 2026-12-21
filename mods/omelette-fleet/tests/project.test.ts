/**
 * omelette-fleet :: mods/omelette-fleet/tests/project.test.ts
 * The project a session works in, whatever directory its shell stands in
 * (1.17.4): the guard, the compaction gate, the handoff print and the role
 * definitions found from a subdirectory; a definition re-rendered in an open
 * session; and a run on another model than the definition's, said whatever the
 * spawn named. Run by `claude plugin test`. Paths and ids are made up.
 */
import { describe, expect, mock, test } from 'claude-code/testing'
import type { On, SessionStartInput } from 'claude-code'

import { NO_SCRIPT, UNRECORDED, VERIFY_SOURCE } from '../hooks/guard.mjs'

const NOW = Date.UTC(2026, 11, 22, 9, 0, 0)
const HOME = '/home/op'
const WORK = `${HOME}/work`
const SUB = `${WORK}/core/deep`
const NODE_DIR = '/opt/node/bin'
const ENV = { HOME, PATH: NODE_DIR }

const guardIn = (dir: string) => `${dir}/.claude/hooks/omelette-guard.mjs`
const agentIn = (dir: string, role: string) => `${dir}/.claude/agents/${role}.md`
const SHA = 'b'.repeat(64)
/** The fleet home's guards.json recording the guards of `dirs`. */
const recorded = (...dirs: string[]) => ({
  [`${HOME}/.omelette/guards.json`]: JSON.stringify(Object.fromEntries(dirs.map(dir => [guardIn(dir), { sha256: SHA, version: '1.17.4' }]))),
})
/** The `.git` of a repository at `dir`: a directory, as a clone has it. */
const gitIn = (dir: string) => ({ [`${dir}/.git/HEAD`]: 'ref: refs/heads/main' })
/** The `.git` of a worktree or a submodule at `dir`: a file. */
const gitFileIn = (dir: string) => ({ [`${dir}/.git`]: 'gitdir: /elsewhere' })
const definition = (role: string, model: string, effort = 'xhigh') => ['---', `name: ${role}`, `model: ${model}`, `effort: ${effort}`, '---', '', 'body', ''].join('\n')

type Files = Record<string, string>
type Seen = { runs: { argv: readonly string[]; stdin: Record<string, unknown> }[]; logs: string[]; toasts: string[]; models: (string | undefined)[]; tools: number }

type World = {
  /** The disk, by path: a test rewrites a file by assigning it. */
  files: Files
  /** Where the session's shell stands. */
  cwd: string
  /** The session's project root (`$.session.root()`); left out, the engine has none to give. */
  root?: string
  /** What the guard's run answers. */
  ran?: { exitCode: number; stdout?: string; stderr?: string }
  /** What the engine runs a spawn on; left out, the model it was given, else `claude-opus-5-6`. */
  runsOn?: (model: string | undefined, n: number) => string
}

/** The engine beneath the mod: a disk in memory, the shell's directory, the guard's runs, the spawns and the toasts. */
function engineOf(on: On, { files, cwd, root, ran = { exitCode: 0 }, runsOn = model => model ?? 'claude-opus-5-6' }: World): Seen {
  const seen: Seen = { runs: [], logs: [], toasts: [], models: [], tools: 0 }
  const under = (dir: string) => Object.keys(files).filter(path => path.startsWith(`${dir}/`))
  const absent = (path: string) => ({ deny: `ENOENT: ${path}` }) as never

  mock.clock(on, { now: NOW })
  mock.env(on, ENV)
  on('session.cwd', () => ({ value: cwd }))

  if (root !== undefined) {
    on('session.root', () => ({ value: root }))
  }

  on('session.start', ($, e) => ({ cwd: e.cwd }))
  on('session.usage', () => ({ value: { startedAt: NOW, context: { window: 200_000, tokens: 70_000 }, rateLimits: [] } }) as never)
  on('fs.exists', ($, e) => ({ value: files[e.path] !== undefined || under(e.path).length > 0 }))
  on('fs.read', ($, e) => {
    const text = files[e.path]

    return text === undefined ? absent(e.path) : { value: text }
  })
  on('fs.list', ($, e) => {
    const dir = String(e.path)
    const names = [...new Set(under(dir).map(path => path.slice(dir.length + 1).split('/')[0]))]

    return names.length === 0
      ? absent(dir)
      : ({ value: names.map(name => ({ name, kind: files[`${dir}/${name}`] === undefined ? 'dir' : 'file', size: 1, mtimeMs: NOW, isLink: false })) } as never)
  })
  on('process.run', ($, e) => {
    seen.runs.push({ argv: e.argv, stdin: JSON.parse(e.init?.stdin ?? 'null') })

    return { value: { exitCode: ran.exitCode, stdout: ran.stdout ?? '', stderr: ran.stderr ?? '', isStdoutTruncated: false, isStderrTruncated: false } }
  })
  on('ui.status', () => ({ value: undefined }))
  on('ui.log', ($, e) => {
    seen.logs.push(e.text)

    return { value: undefined }
  })
  on('ui.toast', ($, e) => {
    seen.toasts.push(e.text)

    return { value: undefined }
  })
  on('tool.call', () => {
    seen.tools += 1

    return { result: { stdout: 'ok', stderr: '', interrupted: false }, text: 'ok' }
  })
  on('agent.spawn', ($, e) => {
    seen.models.push(e.model)

    return { model: runsOn(e.model, seen.models.length), agentId: `agent-${seen.models.length}` }
  })
  on('turn.step', async function* () {
    return { turnId: 't1', index: 0, answer: '', toolUses: [], stopReason: 'end_turn', usage: null }
  } as never)

  return seen
}

const startIn = (cwd: string): SessionStartInput => ({ cwd, surface: 'terminal', isInteractive: true })
const TRUNCATE = { tool: 'Bash', command: '> ledger-x.md', tool_use_id: 'toolu_1' } as never
const REFUSED = { exitCode: 2, stderr: 'ledger-x.md is appended to, never rewritten' }

describe('the guard from a subdirectory', () => {
  test('the shell in a subdirectory: the guard rendered at the project root refuses, told where the command runs, and nothing says it is missing', async ($, on) => {
    const seen = engineOf(on, { files: { ...gitIn(WORK), [guardIn(WORK)]: 'guard', ...recorded(WORK) }, cwd: SUB, ran: REFUSED })

    expect(await $.tool.call(TRUNCATE)).toMatchObject({ deny: REFUSED.stderr })
    expect(seen.runs.map(run => run.argv)).toEqual([['node', '-e', VERIFY_SOURCE, guardIn(WORK), SHA]])
    expect(seen.runs[0]?.stdin.cwd, 'a relative path is read where the shell stands').toBe(SUB)
    expect(seen.tools).toBe(0)
    expect(seen.logs).toEqual([])
  })

  test('a copy in the subdirectory that this install did not render is passed over, said once, and the project root\'s answers', async ($, on) => {
    const seen = engineOf(on, { files: { ...gitIn(WORK), [guardIn(SUB)]: 'cloned', [guardIn(WORK)]: 'guard', ...recorded(WORK) }, cwd: SUB, ran: REFUSED })

    expect(await $.tool.call(TRUNCATE)).toMatchObject({ deny: REFUSED.stderr })
    expect(seen.runs.map(run => run.argv[3])).toEqual([guardIn(WORK)])
    expect(seen.logs).toEqual([UNRECORDED])
  })

  test('the nearest rendered guard answers: one further up that this install did not render is not looked at', async ($, on) => {
    const seen = engineOf(on, { files: { ...gitIn(WORK), [guardIn(SUB)]: 'guard', [guardIn(WORK)]: 'cloned', ...recorded(SUB) }, cwd: SUB, ran: REFUSED })

    expect(await $.tool.call(TRUNCATE)).toMatchObject({ deny: REFUSED.stderr })
    expect(seen.runs.map(run => run.argv[3])).toEqual([guardIn(SUB)])
    expect(seen.logs).toEqual([])
  })

  test('the shell outside the project the session is in: the session\'s root still has the guard', async ($, on) => {
    const seen = engineOf(on, { files: { [guardIn(WORK)]: 'guard', ...recorded(WORK) }, cwd: '/tmp/scratch', root: WORK, ran: REFUSED })

    expect(await $.tool.call(TRUNCATE)).toMatchObject({ deny: REFUSED.stderr })
    expect(seen.runs[0]?.stdin.cwd).toBe('/tmp/scratch')
    expect(seen.logs).toEqual([])
  })

  test('outside a project nothing changes: a neighbour\'s guard and one above HOME are not looked up, and the notice is said once', async ($, on) => {
    const seen = engineOf(on, { files: { ...gitIn(WORK), ...gitIn('/home'), [guardIn(WORK)]: 'guard', [guardIn('/home')]: 'guard', ...recorded(WORK, '/home') }, cwd: `${HOME}/other/deep`, ran: REFUSED })

    expect(await $.tool.call(TRUNCATE)).toMatchObject({ text: 'ok' })
    expect(await $.tool.call(TRUNCATE)).toMatchObject({ text: 'ok' })
    expect(seen.runs).toEqual([])
    expect(seen.logs).toEqual([NO_SCRIPT])
  })

  for (const [name, git] of [['a repository of its own', gitIn(SUB)], ['a worktree or a submodule, its .git a file', gitFileIn(SUB)]] as const) {
    test(`the shell in ${name} inside another project's directory: the outer project's guard is not its own`, async ($, on) => {
      const seen = engineOf(on, { files: { ...gitIn(WORK), ...git, [guardIn(WORK)]: 'guard', ...recorded(WORK) }, cwd: `${SUB}/src`, ran: REFUSED })

      expect(await $.tool.call(TRUNCATE)).toMatchObject({ text: 'ok' })
      expect(seen.runs).toEqual([])
      expect(seen.logs).toEqual([NO_SCRIPT])
    })
  }

  test('a directory in no git work tree counts alone: a guard above it is not its own, one in it is', async ($, on) => {
    const files: Files = { [guardIn('/tmp')]: 'guard', ...recorded('/tmp', '/tmp/s/proj') }
    const seen = engineOf(on, { files, cwd: '/tmp/s/proj', ran: REFUSED })

    expect(await $.tool.call(TRUNCATE)).toMatchObject({ text: 'ok' })
    expect(seen.runs).toEqual([])

    files[guardIn('/tmp/s/proj')] = 'guard'
    expect(await $.tool.call(TRUNCATE)).toMatchObject({ deny: REFUSED.stderr })
    expect(seen.runs.map(run => run.argv[3])).toEqual([guardIn('/tmp/s/proj')])
  })
})

describe('the ledgers from a subdirectory', () => {
  const GATE = { options: { handoffGate: true } }
  const COMPACTED = { messages: [{ role: 'user' as const, text: 'the summary', toolUses: [] }] }
  const SKIP = { skip: 'no handoff in the last 30 minutes: write one, then compact again' }
  const STALE = '# ledger\nbranch: main\n\n## Handoff (2026-09-01 — old)\nnext: run npm test\n'
  const compact = { trigger: 'auto', messages: [{ role: 'user', text: 'Implement Task 2', toolUses: [] }] } as never

  function gateOf(on: On, world: World): Seen {
    mock.session(on)
    on('session.compact', () => COMPACTED)

    return engineOf(on, world)
  }

  for (const cwd of [WORK, SUB, `${WORK}/.omelette/reports`]) {
    test(`a stale ledger at the project root, the shell in ${cwd}: the compaction is held`, GATE, async ($, on) => {
      gateOf(on, { files: { ...gitIn(WORK), [`${WORK}/.omelette/ledger-x.md`]: STALE, [`${WORK}/.omelette/reports/x.md`]: 'x', [`${SUB}/a.mjs`]: 'a' }, cwd })

      expect(await $.session.compact(compact)).toEqual(SKIP)
    })
  }

  test('an .omelette/ in the subdirectory that holds reports alone is no project: the root\'s ledger still holds', GATE, async ($, on) => {
    gateOf(on, { files: { ...gitIn(WORK), [`${WORK}/.omelette/ledger-x.md`]: STALE, [`${SUB}/.omelette/reports/x-review.md`]: 'x' }, cwd: SUB })

    expect(await $.session.compact(compact)).toEqual(SKIP)
  })

  test('a project inside another, with a backlog and no ledger, has no handoff to ask for: the outer one\'s ledger is not its own', GATE, async ($, on) => {
    gateOf(on, { files: { ...gitIn(WORK), [`${WORK}/.omelette/ledger-x.md`]: STALE, [`${SUB}/.omelette/backlog.md`]: '# backlog' }, cwd: SUB })

    expect(await $.session.compact(compact)).toEqual(COMPACTED)
  })

  test('outside a project nothing changes: what lies in the fleet home (~/.omelette) is no project\'s ledger', GATE, async ($, on) => {
    gateOf(on, { files: { ...gitIn(HOME), [`${HOME}/.omelette/ledger-x.md`]: STALE }, cwd: `${HOME}/other/deep` })

    expect(await $.session.compact(compact)).toEqual(COMPACTED)
  })

  for (const [name, git] of [['a repository of its own', gitIn(SUB)], ['a worktree or a submodule, its .git a file', gitFileIn(SUB)]] as const) {
    test(`the shell in ${name} inside another project's directory: the outer project's ledger holds nothing`, GATE, async ($, on) => {
      gateOf(on, { files: { ...gitIn(WORK), ...git, [`${WORK}/.omelette/ledger-x.md`]: STALE }, cwd: `${SUB}/src` })

      expect(await $.session.compact(compact)).toEqual(COMPACTED)
    })
  }

  test('a subdirectory of a worktree, its .git a file, finds the ledger at the worktree\'s root', GATE, async ($, on) => {
    gateOf(on, { files: { ...gitFileIn(WORK), [`${WORK}/.omelette/ledger-x.md`]: STALE }, cwd: SUB })

    expect(await $.session.compact(compact)).toEqual(SKIP)
  })

  test('a directory in no git work tree counts alone: an .omelette/ above it holds nothing, its own does', GATE, async ($, on) => {
    const files: Files = { '/tmp/.omelette/ledger-x.md': STALE }
    gateOf(on, { files, cwd: '/tmp/s/proj' })
    expect(await $.session.compact(compact)).toEqual(COMPACTED)

    files['/tmp/s/proj/.omelette/ledger-x.md'] = STALE
    expect(await $.session.compact(compact)).toEqual(SKIP)
  })

  test('a SessionStart in a directory in no git work tree: the guard prints for that directory, not for an .omelette/ above it', async ($, on) => {
    const seen = engineOf(on, { files: { '/tmp/.omelette/ledger-x.md': STALE, [guardIn('/tmp/s/proj')]: 'guard', ...recorded('/tmp/s/proj') }, cwd: '/tmp/s/proj' })
    on('classic.SessionStart', () => ({}))
    await $.classic.SessionStart({ source: 'compact', cwd: '/tmp/s/proj' } as never)

    expect(seen.runs.map(run => run.stdin.cwd)).toEqual(['/tmp/s/proj'])
  })

  test('a SessionStart from a subdirectory: the guard prints for the project that holds the ledgers', async ($, on) => {
    const print = '--- omelette-fleet · read before continuing ---\nnext: run npm test'
    const stdout = JSON.stringify({ hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext: print } })
    const seen = engineOf(on, { files: { ...gitIn(WORK), [guardIn(WORK)]: 'guard', [`${WORK}/.omelette/ledger-x.md`]: STALE, ...recorded(WORK) }, cwd: SUB, ran: { exitCode: 0, stdout } })
    on('classic.SessionStart', () => ({}))

    expect(await $.classic.SessionStart({ source: 'compact', cwd: SUB } as never)).toEqual({ additionalContext: [print] })
    expect(seen.runs.map(run => run.stdin.cwd)).toEqual([WORK])
  })
})

const spawnOf = (role: string, more: Record<string, unknown> = {}) =>
  ({
    tool_use_id: 'toolu_s1',
    prompt: 'Run the suite',
    description: 'Run the suite',
    subagentType: role,
    provider: { plugin: 'project', tier: 'user' },
    parentModel: 'claude-fable-5-2',
    background: false,
    fork: false,
    ...more,
  }) as never

describe('the definitions a spawn is pinned to', () => {
  const CODER = 'omelette-coder'

  for (const [name, cwd, root] of [['in a subdirectory', SUB, undefined], ['again (a reload) with the shell outside the project', '/tmp/scratch', WORK]] as const) {
    test(`a session started ${name} pins to the definition at the project root`, async ($, on) => {
      const seen = engineOf(on, { files: { ...gitIn(WORK), [agentIn(WORK, CODER)]: definition(CODER, 'claude-opus-5-6') }, cwd, root })
      await $.session.start(startIn(cwd))
      await $.agent.spawn(spawnOf(CODER, { model: 'haiku' }))

      expect(seen.models).toEqual(['claude-opus-5-6'])
    })
  }

  test('a session in a repository of its own is not pinned to the definition of the project around it', async ($, on) => {
    const seen = engineOf(on, { files: { ...gitIn(WORK), ...gitIn(SUB), [agentIn(WORK, CODER)]: definition(CODER, 'claude-opus-5-6') }, cwd: SUB })
    await $.session.start(startIn(SUB))
    await $.agent.spawn(spawnOf(CODER, { model: 'haiku' }))

    expect(seen.models).toEqual(['haiku'])
    expect(seen.toasts).toEqual([])
  })

  test('a definition cut off mid re-render: each spawn is pinned to the last one read, said once per role; a whole one again is the one that counts', async ($, on) => {
    const REVIEWER = 'omelette-reviewer'
    const CUT_OFF = '---\nname: omelette-coder\nmodel: claude-op'
    const unread = (role: string, model: string) => `${role}: its definition could not be read for a model, so the last one read is used (${model})`
    const files: Files = { [agentIn(WORK, CODER)]: definition(CODER, 'claude-opus-5-5'), [agentIn(WORK, REVIEWER)]: definition(REVIEWER, 'claude-opus-5-5') }
    const seen = engineOf(on, { files, cwd: WORK, runsOn: model => model ?? 'claude-opus-5-5' })
    await $.session.start(startIn(WORK))
    files[agentIn(WORK, CODER)] = definition(CODER, 'claude-sonnet-5-6')
    await $.agent.spawn(spawnOf(CODER, { model: 'sonnet' }))
    seen.toasts.length = 0

    files[agentIn(WORK, CODER)] = CUT_OFF
    files[agentIn(WORK, REVIEWER)] = CUT_OFF
    await $.agent.spawn(spawnOf(CODER, { model: 'haiku' }))
    await $.agent.spawn(spawnOf(CODER, { model: 'haiku' }))
    await $.agent.spawn(spawnOf(REVIEWER))
    expect(seen.models.slice(1)).toEqual(['claude-sonnet-5-6', 'claude-sonnet-5-6', undefined])
    expect(seen.toasts).toEqual([
      unread(CODER, 'claude-sonnet-5-6'),
      'pinned omelette-coder to claude-sonnet-5-6',
      'pinned omelette-coder to claude-sonnet-5-6',
      unread(REVIEWER, 'claude-opus-5-5'),
    ])

    files[agentIn(WORK, CODER)] = definition(CODER, 'claude-opus-5-6')
    await $.agent.spawn(spawnOf(CODER, { model: 'haiku' }))
    expect(seen.models.at(-1)).toBe('claude-opus-5-6')
  })

  test('a session started elsewhere does not fall back on the definitions of the one before it', async ($, on) => {
    const seen = engineOf(on, { files: { [agentIn(WORK, CODER)]: definition(CODER, 'claude-opus-5-6') }, cwd: WORK })
    await $.session.start(startIn(WORK))
    await $.agent.spawn(spawnOf(CODER))
    await $.session.start(startIn('/tmp/scratch'))
    await $.agent.spawn(spawnOf(CODER, { model: 'haiku' }))

    expect(seen.models).toEqual([undefined, 'haiku'])
    expect(seen.toasts).toEqual([])
  })

  test('a definition re-rendered in an open session is the one the next spawn is pinned to', async ($, on) => {
    const files: Files = { [agentIn(WORK, CODER)]: definition(CODER, 'claude-opus-5-5') }
    const seen = engineOf(on, { files, cwd: WORK })
    await $.session.start(startIn(WORK))
    await $.agent.spawn(spawnOf(CODER, { model: 'haiku' }))

    files[agentIn(WORK, CODER)] = definition(CODER, 'claude-opus-5-6')
    await $.agent.spawn(spawnOf(CODER, { model: 'claude-opus-5-6' }))
    await $.agent.spawn(spawnOf(CODER, { model: 'haiku' }))

    expect(seen.models).toEqual(['claude-opus-5-5', 'claude-opus-5-6', 'claude-opus-5-6'])
    expect(seen.toasts).toEqual(['pinned omelette-coder to claude-opus-5-5', 'pinned omelette-coder to claude-opus-5-6'])
  })

  test('the effort flag compares an agent with the definition it was spawned from: a re-render flags neither the one running nor the next', async ($, on) => {
    const files: Files = { [agentIn(WORK, CODER)]: definition(CODER, 'claude-opus-5-6', 'xhigh') }
    const seen = engineOf(on, { files, cwd: WORK })
    const step = async (agentId: string, effort: string) => {
      const stream = $.turn.step({ turnId: 't1', index: 0, model: 'claude-opus-5-6', effort, messageCount: 3, agentId } as never)

      while (!(await stream.next()).done);
    }
    await $.session.start(startIn(WORK))
    await $.agent.spawn(spawnOf(CODER))

    files[agentIn(WORK, CODER)] = definition(CODER, 'claude-opus-5-6', 'medium')
    await $.agent.spawn(spawnOf(CODER))
    await step('agent-1', 'xhigh')
    await step('agent-2', 'medium')
    expect(seen.toasts).toEqual([])

    await step('agent-2', 'xhigh')
    expect(seen.toasts).toEqual(['effort xhigh on omelette-coder (definition says medium)'])
  })
})

describe('a spawn that runs on another model than its definition\'s', () => {
  const CODER = 'omelette-coder'
  const REVIEWER = 'omelette-reviewer'
  const FILES = { [agentIn(WORK, CODER)]: definition(CODER, 'claude-opus-5-6'), [agentIn(WORK, REVIEWER)]: definition(REVIEWER, 'claude-opus-5-6') }
  const said = (role: string, model: string, own = 'claude-opus-5-6') => `${role} runs on ${model}, not its definition's ${own}: the session's forced subagent model or the client's own alias decided it`

  for (const model of [undefined, 'opus', 'claude-opus-5-6', 'sonnet']) {
    test(`a spawn that names ${model ?? 'no model'} and runs on a forced one: said`, async ($, on) => {
      const seen = engineOf(on, { files: FILES, cwd: WORK, runsOn: () => 'claude-haiku-5-5' })
      await $.session.start(startIn(WORK))
      await $.agent.spawn(spawnOf(REVIEWER, model === undefined ? {} : { model }))

      expect(seen.toasts).toEqual([said(REVIEWER, 'claude-haiku-5-5')])
    })
  }

  test('a client whose own opus is another model than the definition\'s: said of the spawn on the alias, not of one on the definition\'s id', async ($, on) => {
    const seen = engineOf(on, { files: FILES, cwd: WORK, runsOn: model => (model === 'opus' ? 'claude-opus-5-5' : 'claude-opus-5-6') })
    await $.session.start(startIn(WORK))
    await $.agent.spawn(spawnOf(CODER, { model: 'claude-opus-5-6' }))
    expect(seen.toasts).toEqual([])

    await $.agent.spawn(spawnOf(CODER, { model: 'opus' }))
    expect(seen.toasts).toEqual([said(CODER, 'claude-opus-5-5')])
  })

  test('said once per role and model, whatever each spawn named', async ($, on) => {
    const seen = engineOf(on, { files: FILES, cwd: WORK, runsOn: (model, n) => (n > 4 ? 'claude-sonnet-5-6' : 'claude-haiku-5-5') })
    await $.session.start(startIn(WORK))
    await $.agent.spawn(spawnOf(REVIEWER))
    await $.agent.spawn(spawnOf(REVIEWER, { model: 'opus' }))
    await $.agent.spawn(spawnOf(REVIEWER, { model: 'sonnet' }))
    await $.agent.spawn(spawnOf(CODER))
    await $.agent.spawn(spawnOf(REVIEWER))

    expect(seen.toasts).toEqual([said(REVIEWER, 'claude-haiku-5-5'), said(CODER, 'claude-haiku-5-5'), said(REVIEWER, 'claude-sonnet-5-6')])
  })

  test('nothing is said of a run on the definition\'s own model, of a fork or a resume, or of a role with no definition', async ($, on) => {
    const seen = engineOf(on, { files: FILES, cwd: WORK, runsOn: (model, n) => (n === 1 ? 'claude-opus-5-6' : 'claude-haiku-5-5') })
    await $.session.start(startIn(WORK))
    await $.agent.spawn(spawnOf(CODER))
    await $.agent.spawn(spawnOf(CODER, { fork: true }))
    await $.agent.spawn(spawnOf(CODER, { resume: { agentId: 'agent-1' } }))
    await $.agent.spawn(spawnOf('omelette-tester'))
    await $.agent.spawn(spawnOf('Explore'))

    expect(seen.toasts).toEqual([])
  })

  test('a definition with a [1m] suffix the engine drops from its answer is run on its own model', async ($, on) => {
    const seen = engineOf(on, { files: { [agentIn(WORK, CODER)]: definition(CODER, 'claude-opus-5-6[1m]') }, cwd: WORK, runsOn: () => 'claude-opus-5-6' })
    await $.session.start(startIn(WORK))
    await $.agent.spawn(spawnOf(CODER))
    await $.agent.spawn(spawnOf(CODER, { model: 'haiku' }))

    expect(seen.toasts).toEqual(['pinned omelette-coder to claude-opus-5-6[1m]'])
  })

  for (const [own, model] of [['opus', 'claude-opus-5-5'], ['opus[1m]', 'claude-opus-5-5'], ['sonnet', 'claude-sonnet-5-5[1m]'], ['opus', 'us.anthropic.claude-opus-5-5-v1:0']] as const) {
    test(`a definition whose model is the alias ${own} runs on its own model as ${model}, whichever generation the client reads the alias as`, async ($, on) => {
      const seen = engineOf(on, { files: { [agentIn(WORK, CODER)]: definition(CODER, own) }, cwd: WORK, runsOn: () => model })
      await $.session.start(startIn(WORK))
      await $.agent.spawn(spawnOf(CODER))
      expect(seen.toasts).toEqual([])

      await $.agent.spawn(spawnOf(CODER, { model: 'haiku' }))
      expect(seen.toasts).toEqual([`pinned omelette-coder to ${own}`])
    })
  }

  test('a definition whose model is an alias, run on a model of another family: said', async ($, on) => {
    const seen = engineOf(on, { files: { [agentIn(WORK, CODER)]: definition(CODER, 'opus') }, cwd: WORK, runsOn: () => 'claude-haiku-5-5' })
    await $.session.start(startIn(WORK))
    await $.agent.spawn(spawnOf(CODER))

    expect(seen.toasts).toEqual([said(CODER, 'claude-haiku-5-5', 'opus')])
  })

  test('a definition that inherits names the parent\'s model: a run on it is not said, a run on another is', async ($, on) => {
    const seen = engineOf(on, { files: { [agentIn(WORK, CODER)]: definition(CODER, 'inherit') }, cwd: WORK, runsOn: (model, n) => (n === 1 ? 'claude-fable-5-2' : 'claude-haiku-5-5') })
    await $.session.start(startIn(WORK))
    await $.agent.spawn(spawnOf(CODER))
    expect(seen.toasts).toEqual([])

    await $.agent.spawn(spawnOf(CODER))
    expect(seen.toasts).toEqual([said(CODER, 'claude-haiku-5-5', 'claude-fable-5-2')])
  })
})
