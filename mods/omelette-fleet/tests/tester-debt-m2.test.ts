/**
 * omelette-fleet :: mods/omelette-fleet/tests/tester-debt-m2.test.ts
 * Debt M2: what the task's own rows leave open — a known role that is not a
 * guarded one costs no list call either (spec M2, 5), and every copy of the
 * walk passed over is said by its own path (6). Run by `claude plugin test`.
 * Paths and ids are made up.
 */
import { describe, expect, mock, test } from 'claude-code/testing'
import type { AgentInfo, On } from 'claude-code'

import { unrecordedAt, UNVERIFIED_EXIT } from '../hooks/guard.mjs'

const NOW = Date.UTC(2026, 11, 23, 9, 0, 0)
const HOME = '/home/op'
const WORK = `${HOME}/work`
const SUB = `${WORK}/deep`
const SHA = 'c'.repeat(64)
const guardIn = (dir: string) => `${dir}/.claude/hooks/omelette-guard.mjs`

type Seen = { stdin: Record<string, unknown>[]; logs: string[]; lists: number }

/** The engine beneath the mod: the recorded guards of `dirs`, those of `changed` no longer their bytes, an empty agent list. */
function engineOf(on: On, dirs: readonly string[], changed: readonly string[] = []): Seen {
  const seen: Seen = { stdin: [], logs: [], lists: 0 }
  const records = JSON.stringify(Object.fromEntries(dirs.map(dir => [guardIn(dir), { sha256: SHA, version: '1.18.0' }])))
  const files: Record<string, string> = { [`${HOME}/.omelette/guards.json`]: records, [`${WORK}/.git/HEAD`]: 'ref' }

  for (const dir of dirs) {
    files[guardIn(dir)] = 'guard'
  }

  mock.clock(on, { now: NOW })
  mock.env(on, { HOME, PATH: '/opt/node/bin' })
  on('session.cwd', () => ({ value: SUB }))
  on('session.start', ($, e) => ({ cwd: e.cwd }))
  on('session.usage', () => ({ value: { startedAt: NOW, context: { window: 200_000, tokens: 1_000 }, rateLimits: [] } }) as never)
  on('fs.exists', ($, e) => ({ value: Object.keys(files).some(path => path === e.path || path.startsWith(`${e.path}/`)) }))
  on('fs.read', ($, e) => (files[e.path] === undefined ? ({ deny: `ENOENT: ${e.path}` } as never) : { value: files[e.path] }))
  on('agent.list', () => {
    seen.lists += 1

    return { value: [] as AgentInfo[] }
  })
  on('process.run', ($, e) => {
    seen.stdin.push(JSON.parse(e.init?.stdin ?? 'null'))

    return { value: { exitCode: changed.includes(String(e.argv[3])) ? UNVERIFIED_EXIT : 0, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
  })
  on('ui.status', () => ({ value: undefined }))
  on('ui.log', ($, e) => {
    seen.logs.push(e.text)

    return { value: undefined }
  })
  on('agent.spawn', () => ({ model: 'claude-haiku-5-5', agentId: 'agent-e1' }))
  on('tool.call', () => ({ result: { stdout: 'ok', stderr: '', interrupted: false }, text: 'ok' }))

  return seen
}

const bash = (agentId: string | undefined, id: string) => ({ tool: 'Bash', command: 'ls', tool_use_id: id, ...(agentId && { agentId }) }) as never

describe('tester debt M2', () => {
  test('a role the pane knows that no definition of ours guards costs no list call: its calls carry it', async ($, on) => {
    const seen = engineOf(on, [WORK])
    await $.session.start({ cwd: SUB, surface: 'terminal', isInteractive: true })
    await $.agent.spawn({ tool_use_id: 'toolu_s', prompt: 'look', description: 'look', subagentType: 'Explore', provider: { plugin: 'project', tier: 'user' }, parentModel: 'claude-fable-5-2', background: false, fork: false } as never)
    const before = seen.lists

    await $.tool.call(bash('agent-e1', 'toolu_1'))

    expect(seen.lists - before).toBe(0)
    expect(seen.stdin.map(event => event.agent_type)).toEqual(['Explore'])
  })

  test('two recorded copies of the walk no longer as rendered: each is said by its own path, once', async ($, on) => {
    const seen = engineOf(on, [SUB, WORK, HOME], [guardIn(SUB), guardIn(WORK)])

    await $.tool.call(bash(undefined, 'toolu_1'))
    await $.tool.call(bash(undefined, 'toolu_2'))

    expect(seen.logs).toEqual([unrecordedAt(guardIn(SUB)), unrecordedAt(guardIn(WORK))])
  })
})
