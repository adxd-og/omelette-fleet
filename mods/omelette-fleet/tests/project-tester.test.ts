/**
 * omelette-fleet :: mods/omelette-fleet/tests/project-tester.test.ts
 * Tester's scenarios for audit task 2 (1.17.4), beside project.test.ts: a
 * definition that cannot be read at spawn time, a role the fleet does not
 * guard, and a project nested inside another. Run by `claude plugin test`.
 * Paths and ids are made up.
 */
import { describe, expect, mock, test } from 'claude-code/testing'
import type { On, SessionStartInput } from 'claude-code'

import { UNVERIFIED_EXIT } from '../hooks/guard.mjs'

const HOME = '/home/op'
const WORK = `${HOME}/work`
const INNER = `${WORK}/vendor/inner`
const CODER = 'omelette-coder'

const agentIn = (dir: string, role: string) => `${dir}/.claude/agents/${role}.md`
const definition = (role: string, model: string) => ['---', `name: ${role}`, `model: ${model}`, 'effort: xhigh', '---', '', 'body', ''].join('\n')

type Seen = { models: (string | undefined)[]; toasts: string[]; logs: string[] }

/** The engine beneath: a disk in memory (a path in `unreadable` exists and refuses a read), the spawns and what is said. */
function engineOf(on: On, files: Record<string, string>, cwd: string, unreadable: Set<string> = new Set()): Seen {
  const seen: Seen = { models: [], toasts: [], logs: [] }

  mock.clock(on, { now: Date.UTC(2026, 11, 22, 9, 0, 0) })
  mock.env(on, { HOME })
  on('session.cwd', () => ({ value: cwd }))
  on('session.start', ($, e) => ({ cwd: e.cwd }))
  on('session.usage', () => ({ value: { startedAt: 0, context: { window: 200_000, tokens: 1 }, rateLimits: [] } }) as never)
  on('fs.read', ($, e) => {
    const text = files[e.path]

    return text === undefined || unreadable.has(e.path) ? ({ deny: `EACCES: ${e.path}` } as never) : { value: text }
  })
  on('fs.exists', ($, e) => ({ value: Object.keys(files).some(path => path === e.path || path.startsWith(`${e.path}/`)) }))
  on('ui.status', () => ({ value: undefined }))
  on('ui.log', ($, e) => {
    seen.logs.push(e.text)

    return { value: undefined }
  })
  on('ui.toast', ($, e) => {
    seen.toasts.push(e.text)

    return { value: undefined }
  })
  on('agent.spawn', ($, e) => {
    seen.models.push(e.model)

    return { model: e.model ?? 'claude-opus-5-6', agentId: `agent-${seen.models.length}` }
  })

  return seen
}

const startIn = (cwd: string): SessionStartInput => ({ cwd, surface: 'terminal', isInteractive: true })
const spawnOf = (role: string, model: string) =>
  ({ tool_use_id: 'toolu_s1', prompt: 'p', description: 'd', subagentType: role, model, provider: { plugin: 'project', tier: 'user' }, parentModel: 'claude-fable-5-2', background: false, fork: false }) as never

describe('a definition that cannot be read at spawn time', () => {
  // The definition was good at the session's start; at the spawn it gives no model. The spawn goes on, and the
  // operator either keeps the pin or is told: a haiku coder with no word of it is neither.
  for (const [name, breakIt] of [
    ['cut off mid re-render', (files: Record<string, string>) => { files[agentIn(WORK, CODER)] = '---\nname: omelette-coder\nmodel: claude-op' }],
    ['no longer readable', (_: Record<string, string>, unreadable: Set<string>) => { unreadable.add(agentIn(WORK, CODER)) }],
  ] as const) {
    test(`${name}: the spawn goes through and does not lose its pin without a word`, async ($, on) => {
      const files = { [agentIn(WORK, CODER)]: definition(CODER, 'claude-opus-5-6') }
      const unreadable = new Set<string>()
      const seen = engineOf(on, files, WORK, unreadable)
      await $.session.start(startIn(WORK))
      breakIt(files, unreadable)

      expect(await $.agent.spawn(spawnOf(CODER, 'haiku'))).toMatchObject({ agentId: 'agent-1' })
      expect(seen.models[0] === 'claude-opus-5-6' || seen.toasts.length + seen.logs.length > 0, `reached the engine on ${seen.models[0]}, nothing said`).toBe(true)
    })
  }
})

describe('which spawns have a definition', () => {
  test('a role the fleet does not guard keeps the model its call names, whatever its own definition says', async ($, on) => {
    const seen = engineOf(on, { [agentIn(WORK, 'my-agent')]: definition('my-agent', 'claude-opus-5-6') }, WORK)
    await $.session.start(startIn(WORK))
    await $.agent.spawn(spawnOf('my-agent', 'haiku'))

    expect(seen.models).toEqual(['haiku'])
    expect(seen.toasts).toEqual([])
  })

  test('a directory nested in one work tree: the nearest definition is the one the spawn is pinned to', async ($, on) => {
    // One `.git`, at WORK, so the walk takes both directories.
    const seen = engineOf(on, { [`${WORK}/.git/HEAD`]: 'ref', [agentIn(WORK, CODER)]: definition(CODER, 'claude-opus-5-5'), [agentIn(INNER, CODER)]: definition(CODER, 'claude-opus-5-6') }, INNER)
    await $.session.start(startIn(INNER))
    await $.agent.spawn(spawnOf(CODER, 'haiku'))

    expect(seen.models).toEqual(['claude-opus-5-6'])
  })
})

describe('what the mutation check found unpinned', () => {
  const GATE = { options: { handoffGate: true } }
  const SKIP = { skip: 'no handoff in the last 30 minutes: write one, then compact again' }
  const COMPACTED = { messages: [{ role: 'user' as const, text: 'the summary', toolUses: [] }] }
  const compact = { trigger: 'auto', messages: [{ role: 'user', text: 'Implement Task 2', toolUses: [] }] } as never
  const ledger = (branch: string) => `# ledger\nbranch: ${branch}\n\n## Handoff (2026-09-01 — old)\nnext: run npm test\n`

  /** The compaction gate's world: a disk (a path in `links` is listed as a link), the shell's directory and HOME; git knows the branch in `repo` alone. */
  function gateOf(on: On, files: Record<string, string>, { cwd, root, home = HOME, fleetHome, repo, links = [] }: { cwd: string; root?: string; home?: string; fleetHome?: string; repo?: string; links?: string[] }): void {
    mock.clock(on, { now: Date.UTC(2026, 11, 22, 9, 0, 0) })
    mock.env(on, { HOME: home, PATH: '/usr/bin', ...(fleetHome !== undefined && { OMELETTE_HOME: fleetHome }) })
    mock.session(on)
    on('session.cwd', () => ({ value: cwd }))

    if (root !== undefined) {
      on('session.root', () => ({ value: root }))
    }

    on('session.usage', () => ({ value: { startedAt: 0, context: { window: 200_000, tokens: 70_000 }, rateLimits: [] } }) as never)
    on('session.compact', () => COMPACTED)
    on('fs.list', ($, e) => {
      const dir = String(e.path)
      const names = [...new Set(Object.keys(files).filter(path => path.startsWith(`${dir}/`)).map(path => path.slice(dir.length + 1).split('/')[0]))]

      return names.length === 0
        ? ({ deny: `ENOENT: ${dir}` } as never)
        : ({ value: names.map(name => ({ name, kind: files[`${dir}/${name}`] === undefined ? 'dir' : 'file', size: 1, mtimeMs: 0, isLink: links.includes(`${dir}/${name}`) })) } as never)
    })
    on('fs.read', ($, e) => (files[e.path] === undefined ? ({ deny: 'ENOENT' } as never) : { value: files[e.path] }))
    on('fs.exists', ($, e) => ({ value: Object.keys(files).some(path => path === e.path || path.startsWith(`${e.path}/`)) }))
    on('process.run', ($, e) => ({ value: { exitCode: e.argv.includes('ls-files') || e.init?.cwd === repo ? 0 : 1, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }))
  }

  // A branch ledger is open by what git says in ITS project: a shell standing in a nested repository, or outside
  // the project, asks another repository and would read the ledger as closed.
  for (const [name, cwd, root] of [['in a subdirectory that is a repository of its own', INNER, WORK], ['outside the project the session is in', '/tmp/scratch', WORK]] as const) {
    test(`a stale branch ledger at the project root, the shell ${name}: the compaction is held`, GATE, async ($, on) => {
      gateOf(on, { [`${WORK}/.git/HEAD`]: 'ref', [`${INNER}/.git/HEAD`]: 'ref', [`${WORK}/.omelette/ledger-x.md`]: ledger('feat/x') }, { cwd, root, repo: WORK })

      expect(await $.session.compact(compact)).toEqual(SKIP)
    })
  }

  test('a HOME written with a trailing slash still ends the walk: the fleet home is no project', GATE, async ($, on) => {
    gateOf(on, { [`${HOME}/.git/HEAD`]: 'ref', [`${HOME}/.omelette/ledger-x.md`]: ledger('main') }, { cwd: `${HOME}/other/deep`, home: `${HOME}/` })

    expect(await $.session.compact(compact)).toEqual(COMPACTED)
  })

  // The fleet home is no project's `.omelette/`, as core/ledger.mjs reads it: a ledger left there holds nothing, wherever the session stands.
  for (const [name, dir, env] of [
    ['HOME, whose .omelette/ is the fleet home', HOME, {}],
    ['HOME, written with a trailing slash', HOME, { home: `${HOME}/` }],
    ['a directory whose .omelette/ OMELETTE_HOME names', WORK, { fleetHome: ` ${WORK}/.omelette/ ` }],
  ] as [string, string, { home?: string; fleetHome?: string }][]) {
    test(`a session standing in ${name}: a stale ledger there holds nothing`, GATE, async ($, on) => {
      gateOf(on, { [`${dir}/.git/HEAD`]: 'ref', [`${dir}/.omelette/ledger-x.md`]: ledger('main') }, { cwd: dir, ...env })

      expect(await $.session.compact(compact)).toEqual(COMPACTED)
    })
  }

  test('OMELETTE_HOME elsewhere: a session standing in HOME keeps its ledger, and the compaction is held', GATE, async ($, on) => {
    gateOf(on, { [`${HOME}/.omelette/ledger-x.md`]: ledger('main') }, { cwd: HOME, fleetHome: '/srv/fleet' })

    expect(await $.session.compact(compact)).toEqual(SKIP)
  })

  test('the shell in HOME, a stale ledger in the fleet home and the session\'s root a project: the project\'s fresh ledger decides', GATE, async ($, on) => {
    gateOf(on, { [`${HOME}/.omelette/ledger-x.md`]: ledger('main'), [`${WORK}/.git/HEAD`]: 'ref', [`${WORK}/.omelette/ledger-y.md`]: fresh }, { cwd: HOME, root: WORK })

    expect(await $.session.compact(compact)).toEqual(COMPACTED)
  })

  // Which one directory the gate reads. The fresh ledger is what tells: a backlog read for a ledger would hold.
  const fresh = '# ledger\nbranch: main\n\n## Handoff (2026-12-22T09:00Z — now)\nnext: run npm test\n'
  const [CORE, DEEP] = [`${WORK}/core`, `${WORK}/core/deep`]

  test('three directories, the nearest with a backlog alone: the middle one\'s ledger decides, the outer one\'s is not read', GATE, async ($, on) => {
    const files: Record<string, string> = { [`${WORK}/.git/HEAD`]: 'ref', [`${DEEP}/.omelette/backlog.md`]: '# x', [`${CORE}/.omelette/ledger-y.md`]: fresh, [`${WORK}/.omelette/ledger-x.md`]: ledger('main') }
    gateOf(on, files, { cwd: DEEP })
    expect(await $.session.compact(compact), 'the middle one fresh, the outer one stale').toEqual(COMPACTED)

    files[`${CORE}/.omelette/ledger-y.md`] = ledger('main')
    files[`${WORK}/.omelette/ledger-x.md`] = fresh
    expect(await $.session.compact(compact), 'the middle one stale, the outer one fresh').toEqual(SKIP)
  })

  for (const [name, near, links] of [
    ['a link', `${CORE}/.omelette/ledger-y.md`, [`${CORE}/.omelette/ledger-y.md`]],
    ['a directory', `${CORE}/.omelette/ledger-y.md/notes.txt`, []],
  ] as [string, string, string[]][]) {
    test(`the nearest ledger-*.md is ${name}: it chooses no project, the outer one's stale ledger holds`, GATE, async ($, on) => {
      gateOf(on, { [`${WORK}/.git/HEAD`]: 'ref', [near]: fresh, [`${WORK}/.omelette/ledger-x.md`]: ledger('main') }, { cwd: CORE, links })

      expect(await $.session.compact(compact)).toEqual(SKIP)
    })
  }

  test('a definition that never parsed in this session: the spawn goes as it was called, and nothing is said of an unread file', async ($, on) => {
    const seen = engineOf(on, { [agentIn(WORK, CODER)]: '---\nname: omelette-coder\nmodel: claude-op' }, WORK)
    await $.session.start(startIn(WORK))
    await $.agent.spawn(spawnOf(CODER, 'haiku'))

    expect(seen.models).toEqual(['haiku'])
    expect(seen.toasts).toEqual([])
  })

  test('a run on the definition\'s model with a [1m] suffix the definition does not carry is not said', async ($, on) => {
    const toasts: string[] = []
    mock.clock(on, { now: 0 })
    mock.env(on, { HOME })
    on('session.cwd', () => ({ value: WORK }))
    on('session.start', ($$, e) => ({ cwd: e.cwd }))
    on('session.usage', () => ({ value: { startedAt: 0, context: { window: 200_000, tokens: 1 }, rateLimits: [] } }) as never)
    on('fs.read', ($$, e) => (e.path === agentIn(WORK, CODER) ? { value: definition(CODER, 'claude-opus-5-6') } : ({ deny: 'ENOENT' } as never)))
    on('ui.status', () => ({ value: undefined }))
    on('ui.toast', ($$, e) => {
      toasts.push(e.text)

      return { value: undefined }
    })
    on('agent.spawn', () => ({ model: 'claude-opus-5-6[1m]', agentId: 'agent-1' }))
    await $.session.start(startIn(WORK))
    await $.agent.spawn({ ...(spawnOf(CODER, '') as object), model: undefined } as never)

    expect(toasts).toEqual([])
  })
})

describe('the walk of the fix round (rulings C1, C2)', () => {
  const CORE = `${WORK}/core`
  const DEEP = `${CORE}/deep`
  const guardIn = (dir: string) => `${dir}/.claude/hooks/omelette-guard.mjs`
  const SHA = 'b'.repeat(64)

  /** A disk whose guards of `dirs` are recorded, the copies in `changed` no longer their recorded bytes; each run noted. */
  function guardWorld(on: On, files: Record<string, string>, dirs: string[], changed: string[] = []) {
    const runs: { guard: string; cwd: unknown }[] = []
    const disk: Record<string, string> = {
      [`${WORK}/.git/HEAD`]: 'ref',
      ...Object.fromEntries(dirs.map(dir => [guardIn(dir), 'guard'])),
      [`${HOME}/.omelette/guards.json`]: JSON.stringify(Object.fromEntries(dirs.map(dir => [guardIn(dir), { sha256: SHA }]))),
      ...files,
    }
    const under = (dir: string) => Object.keys(disk).filter(path => path.startsWith(`${dir}/`))

    mock.clock(on, { now: 0 })
    mock.env(on, { HOME, PATH: '/opt/node/bin' })
    on('session.cwd', () => ({ value: DEEP }))
    on('fs.exists', ($, e) => ({ value: disk[e.path] !== undefined || under(e.path).length > 0 }))
    on('fs.read', ($, e) => (disk[e.path] === undefined ? ({ deny: 'ENOENT' } as never) : { value: disk[e.path] }))
    on('fs.list', ($, e) => {
      const dir = String(e.path)
      const names = [...new Set(under(dir).map(path => path.slice(dir.length + 1).split('/')[0]))]

      return names.length === 0
        ? ({ deny: `ENOENT: ${dir}` } as never)
        : ({ value: names.map(name => ({ name, kind: disk[`${dir}/${name}`] === undefined ? 'dir' : 'file', size: 1, mtimeMs: 0, isLink: false })) } as never)
    })
    on('process.run', ($, e) => {
      // What git tracks: nothing.
      if (e.argv.includes('ls-files')) {
        return { value: { exitCode: 0, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
      }

      const guard = String(e.argv[3])
      runs.push({ guard, cwd: JSON.parse(e.init?.stdin ?? '{}').cwd })

      return { value: { exitCode: changed.includes(guard) ? UNVERIFIED_EXIT : 2, stdout: '', stderr: 'refused by the guard', isStdoutTruncated: false, isStderrTruncated: false } }
    })
    on('ui.status', () => ({ value: undefined }))
    on('ui.log', () => ({ value: undefined }))
    on('tool.call', () => ({ result: { stdout: 'ok', stderr: '', interrupted: false }, text: 'ok' }))
    on('classic.SessionStart', () => ({}))

    return runs
  }

  test('three recorded copies in one walk, the two nearer ones changed since: the third answers', async ($, on) => {
    const runs = guardWorld(on, {}, [DEEP, CORE, WORK], [guardIn(DEEP), guardIn(CORE)])

    expect(await $.tool.call({ tool: 'Bash', command: '> ledger-x.md', tool_use_id: 'toolu_1' } as never)).toMatchObject({ deny: 'refused by the guard' })
    expect(runs.map(run => run.guard)).toEqual([guardIn(DEEP), guardIn(CORE), guardIn(WORK)])
  })

  // The print is as it was: the nearest directory holding a ledger, the backlog OR the register.
  for (const file of ['backlog.md', 'decisions.md']) {
    test(`a nearer .omelette/ holding ${file} alone is still the one the handoff is printed from`, async ($, on) => {
      const runs = guardWorld(on, { [`${WORK}/.omelette/ledger-x.md`]: '# ledger\nbranch: main\n', [`${DEEP}/.omelette/${file}`]: '# x' }, [WORK], [])
      await $.classic.SessionStart({ source: 'compact', cwd: DEEP } as never)

      expect(runs.map(run => run.cwd)).toEqual([DEEP])
    })
  }
})
