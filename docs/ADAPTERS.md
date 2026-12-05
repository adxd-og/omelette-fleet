# Adding a unit

A unit is one vendor CLI exposed as one MCP server. Adding one is three files and a test for the unit itself, plus a few places that still name the four shipped units by hand (the CLI, the fleet pane, the child-env scrub); the [checklist](#checklist) lists them. The runtime already owns everything that is not vendor-specific, so an adapter that reaches for `process.stdout`, `readFileSync` on the config, or `child_process` directly is doing the runtime's job.

Read [ARCHITECTURE, "The adapter contract"](ARCHITECTURE.md#the-adapter-contract) first: it is what `defineUnit` validates, and this guide builds on it and on the call path under it.

| Question | Where |
|---|---|
| What does the runtime handle for me vs what do I write myself? | [What the runtime does for you vs what the adapter owns](#what-the-runtime-does-for-you-vs-what-the-adapter-owns) |
| How do I write the model catalog file? | [1. `units/<unit>/models.js`](#1-unitsunitmodelsjs) |
| How do I write the adapter itself? | [2. `units/<unit>/adapter.mjs`](#2-unitsunitadaptermjs) |
| What does `ctx` hand my `run()`, what does `spawn` return, and what may `run()` return? | [What `ctx`, `spawn` and `run()` hand each other](#what-ctx-spawn-and-run-hand-each-other) |
| How does a tool take its default model from its own config key (`modelKey`)? | [2. `units/<unit>/adapter.mjs`](#2-unitsunitadaptermjs) |
| How do I run the CLI under a kernel profile, or send a child's output to a file (`wrap`, `outFd`)? | [What `ctx`, `spawn` and `run()` hand each other](#what-ctx-spawn-and-run-hand-each-other) |
| What do I do when a run's output got capped mid-answer? | [Handle `capped`](#handle-capped) |
| What should my image tool return when the run did not finish? | [Image tools return a bare path](#image-tools-return-a-bare-path) |
| What is a `local` tool, and when should a tool be one? | [The `local` kind](#the-local-kind) |
| How do progress notifications and cancellation work? | [Progress and cancellation](#progress-and-cancellation) |
| Why prefer a streaming CLI format over whole-document JSON? | [Prefer a streaming output format](#prefer-a-streaming-output-format) |
| What does the server entrypoint file need to contain? | [3. `servers/<unit>.mjs`](#3-serversunitmjs) |
| How do I test a unit without the real vendor CLI? | [4. `test/<unit>.test.mjs` — the fake-binary pattern](#4-testunittestmjs--the-fake-binary-pattern) |
| What's the full checklist before a new unit ships, and what does a unit that executes code add, and which core modules do the two that do it share? | [Checklist](#checklist) |

## What the runtime does for you vs what the adapter owns

| The runtime (`core/`) | The adapter (`units/<unit>/`) |
|---|---|
| Config resolution and the write ceiling | Which config keys mean anything for this CLI (`builtin`, `extraSchema`, `envMap`) |
| Model / effort validation against the catalog | The catalog itself, and the routing advice in it |
| The git/deploy intent gate (per tool, via `mutateGate`) | Which tools deserve that gate |
| Status feed start/end, and the spooled record's `usage:` line, from the `usage` you return | Returning `usage` when the CLI reports it |
| Bounded spawn: process group, hard kill, output caps, the env allowlist + billing scrub, ENOENT help | The argv, the sandbox/permission flags, the prompt wrapping, and which env names the CLI needs (`envPassthrough`, `riskEnv`) |
| The auth check on empty-stdout runs | The `auth.detect` regex and the `help` text |
| JSON-RPC, `tools/list`, stderr logging | Nothing — never touch stdin/stdout |
| One bounded retry, when the adapter asks for it | Deciding whether re-issuing this call is safe |
| Progress notifications while a run is in flight, and the request's cancellation policy | Checking `ctx.signal` between stages of a pipeline |
| Answering `local` tools in-process, without a spawn or a feed entry | Declaring a tool `local` when it reads something the runtime already has |

## 1. `units/<unit>/models.js`

Plain ESM, zero deps. It owns the ids that may ever reach a spawn.

```js
export const ACME_MODELS = [
  {
    id: 'acme-2-fast',          // the EXACT string the CLI accepts
    label: 'Acme 2 Fast',
    family: 'acme',
    effort: 'medium',
    tier: 'fast',
    useFor: 'Lookups, short summaries, single-file questions.',
    avoid: 'Multi-file work, long inputs, fact-critical claims.',
  },
];

export const EFFORTS = ['low', 'medium', 'high'];   // omit if effort is baked into the id
export const ALLOWLIST = ACME_MODELS.map((m) => m.id);
export const GUIDE =
  'Pick by task, not by name. acme-2-fast = cheap sweeps … ' +
  'Omit `model` to keep the fleet default.';
```

A model entry's `effort` is applied only when the unit opts in with `pairedEffort: true` in its definition (an omitted effort then takes that model's pairing unless the operator configured an effort, core/unit.mjs, EFFORT); otherwise it is a label that `<unit>_models` prints. `GUIDE` rides in **every** `tools/list` payload — keep it to a paragraph. Record in the file header which CLI version you verified the ids against, on what date, and how. See [ARCHITECTURE.md](ARCHITECTURE.md#how-catalogs-are-curated) for the curation rules.

## 2. `units/<unit>/adapter.mjs`

The whole minimal unit:

```js
import { defineUnit } from '../../core/unit.mjs';
import { makeCatalog } from '../../core/catalog.mjs';
import { partialMark, withPartial } from '../../core/partial.mjs';
import { ACME_MODELS, EFFORTS, GUIDE } from './models.js';

export const catalog = makeCatalog({ models: ACME_MODELS, efforts: EFFORTS, guide: GUIDE, title: 'ACME MODEL CATALOG' });

const READONLY_PREFIX =
  'You are a read-only research assistant. Do NOT modify files, run git, ' +
  'deploy, or publish. Answer in plain text.\n\n';

/** Build the argv for one run. Exported so a test can assert the flags. */
export function buildArgs({ model, effort }) {
  const args = ['--headless', '--read-only', '--output-format', 'json'];
  if (model) args.push('--model', model);
  if (effort) args.push('--effort', effort);
  return args;
}

/** Turn a finished run into text, or throw a clear error. Exported for tests. */
export function interpretAcme(res, { timeoutS, outputCap }) {
  // One parser for both paths: what a finished run returns is also what a
  // killed run salvages — a second parser for the failure path is how they drift.
  const answer = (() => { try { return (JSON.parse(res.stdout || '{}').text || '').trim(); } catch { return ''; } })();
  // The tail cap drops the BEGINNING of stdout: whatever survives is a fragment.
  const cap = (r) => (res.capped ? withPartial(r, partialMark('acme', 'capped', { outputCap })) : r);
  if (res.killed) {
    // One SIGKILL ends a timeout and a cancelled request; `cancelled` says which.
    const mark = res.cancelled ? partialMark('acme', 'cancelled') : partialMark('acme', 'killed', { after: timeoutS });
    if (answer) return cap(withPartial(answer, mark));
    if (res.cancelled) throw new Error('acme cancelled by the client');   // neither bound was reached: do not name one
    throw new Error(`acme hard-killed after ${timeoutS}s with no output (raise acme.timeoutS in the fleet config)`);
  }
  if (!answer) {
    // A capped envelope no longer parses; say so instead of "no stderr".
    if (res.capped) throw new Error(`acme output exceeded the ${outputCap} char cap and the answer envelope was lost — raise acme.outputCap or narrow the task`);
    throw new Error(`acme exited ${res.code}: ${res.stderr.trim().slice(-500) || '(no stderr)'}`);
  }
  return cap(answer);
}

const isDeterministic = (e) => /not authenticated|hard-killed|cancelled by the client|output exceeded|not found in PATH/i.test((e && e.message) || '');

export default defineUnit({
  name: 'acme',
  label: 'Acme',
  instructions: 'This unit: Acme via the acme CLI. Use it for … (one routing line the model sees in the fleet contract).',
  bin: { env: 'ACME_BIN', default: 'acme' },
  riskEnv: ['ACME_API_KEY'],
  envPassthrough: ['ACME_HOME'],   // exact names the CLI needs; never a pattern — defineUnit refuses one
  envMap: { model: 'ACME_DEFAULT_MODEL', timeoutS: 'ACME_TIMEOUT_S' },
  builtin: { timeoutS: 300 },
  supportedModes: { 'read-only': true, 'workspace-write': null },
  auth: { detect: (stderr) => /not signed in/i.test(stderr), help: 'Acme CLI is not authenticated — run `acme login`, then retry.' },
  catalog,
  tools: [
    {
      name: 'acme_research',
      kind: 'research',
      mutateGate: true,
      description: 'Delegate research to Acme. READ-ONLY. ' + GUIDE,
      inputSchema: {
        type: 'object',
        properties: {
          prompt: { type: 'string', description: 'The research question.' },
          model: { type: 'string', enum: catalog.modelEnum(), description: 'Optional. OMIT for the fleet default. ' + GUIDE },
          effort: { type: 'string', enum: catalog.effortEnum(), description: 'Optional reasoning effort.' },
        },
        required: ['prompt'],
      },
      async run(args, ctx) {
        const prompt = String(args.prompt || '').trim();
        if (!prompt) return { text: 'Error: "prompt" is required.', isError: true };
        return ctx.retry(async () => {
          const res = await ctx.spawn({ args: [...buildArgs({ model: ctx.model, effort: ctx.effort }), '-p', READONLY_PREFIX + prompt] });
          return interpretAcme(res, { timeoutS: ctx.cfg.timeoutS, outputCap: ctx.cfg.outputCap });
        }, { skipIf: isDeterministic });
      },
    },
    {
      name: 'acme_models',
      kind: 'catalog',
      description: 'List the Acme models and a route-to / route-away cheat-sheet. No arguments, no spawn.',
      inputSchema: { type: 'object', properties: {} },
    },
  ],
});
```

A tool's shape is `{ name, description, inputSchema, kind, mutateGate?, modelKey?, run(args, ctx) }`. `modelKey` is optional: the config key a call that names no model takes its model from, `model` when omitted. A unit whose second tool should not run on the unit's default (`gemini_test` runs on `gemini.testModel`, Neon, while `gemini_research` stays on `gemini.model`) names it there. It must be one of the unit's config keys (`extraSchema` holds an extra one): `defineUnit` refuses any other, so a typo cannot run the vendor default silently. It is validated against the catalog as `model` is, and it is never shown in `tools/list`.

### What `ctx`, `spawn` and `run()` hand each other

`run(args, ctx)` gets this `ctx` (core/unit.mjs, the header comment):

| `ctx` member | What it is | Local tools get it |
|---|---|---|
| `cfg` | The resolved value bag | yes |
| `mode` | The *effective* mode after the ceiling | yes |
| `model`, `effort` | The resolved model and effort for this call. With `pairedEffort: true` in the definition (codex), a model named with no effort configured brings its catalog pairing, and an `image` tool gets no effort — core/unit.mjs, EFFORT | no |
| `effortFrom` | Which step decided `effort`: `call`, `config` (the operator's), `pairing`, `builtin`, or empty when there is none — read-only, for a log line | no |
| `spawn(o)` | The bounded child-process call (below) | no |
| `retry(fn, { skipIf })` | The one-shot retry | no |
| `log` | stderr logging; stdout is JSON-RPC only | yes |
| `catalog` | The unit's catalog, from `makeCatalog()` | yes |
| `home` | The fleet home (`OMELETTE_HOME`) | yes |
| `signal` | An `AbortSignal` under `cancel: kill`, `undefined` otherwise — see [Progress and cancellation](#progress-and-cancellation) | no |
| `usedModel(id)` | A report, not a setting: call it when the runtime named no model and you chose one yourself (Codex pins the catalog head because `--ignore-user-config` drops the operator's default; deep research names each stage's model) — it reaches only the `model:` line of the spooled result, and the first non-empty string wins | a no-op |

`spawn(o)` accepts `{ args, cwd, stdinText, extraEnv, hardKillMs, outputCap, killGroupOnExit, outFd, wrap }`. Both bounds default to the unit's config (`timeoutS`, `outputCap`) and a call may override either. The last three are for a unit that runs under a kernel profile: `wrap(exe, args)` is called with the located CLI and returns `{ bin, args }`, what actually runs (`gemini_test` puts `/usr/bin/sandbox-exec` and a profile in front of agy; a `wrap` that throws rejects the call, and a wrapper binary that does not exist is named in the error); `outFd` is an open file descriptor that takes the child's stdout and stderr, in order, with no pipe, so `stdout` and `stderr` come back empty and the call ends when the child exits, waiting for no straggler: pass `killGroupOnExit` with it, and the auth check cannot fire; `killGroupOnExit` kills the child's process group when it exits, which is what makes a backgrounded child die with the run. The env allowlist, the billing scrub and the cancel signal hold for a wrapped spawn as for any other. It resolves — it does **not** reject on a non-zero exit, because only you know what an exit code means for this CLI — to:

| `spawn` result field | Means |
|---|---|
| `stdout` | The tail of stdout, at most `outputCap` characters |
| `stderr` | The tail of stderr |
| `code` | The exit code |
| `signal` | The signal the process ended on, or `null` |
| `killed` | The wall-clock SIGKILL fired |
| `capped` | The tail cap dropped the beginning of stdout — see [Handle `capped`](#handle-capped) |
| `cancelled` | `true` marks the kill the CLIENT asked for (the same kill, under `cancel: kill`): neither bound was reached, so "raise `timeoutS`" is the wrong thing to tell an operator |

`run()` returns one of:

| `run()` returns | Means | Status feed |
|---|---|---|
| a string | The answer | `ok` |
| `{ text, isError: true }` | A refusal you make yourself — a missing prompt, a bad `cwd` — so MCP is told it is an error; returning an `Error: …` string without the flag reports a failure to MCP as a success | `error` |
| `{ text, partial: true }` | The third shape: an answer the run did not finish — a success, with the flag carried into the status feed | `ok` (or `cancelled` when the client ended the run) with `partial: true` |
| any of these with `usage` | The token counts the CLI reported — see [Prefer a streaming output format](#prefer-a-streaming-output-format) | `usage` on the `end` event |

Reasons to set `partial: true`:

- a hard kill whose captured text you kept;
- a client cancellation with the same;
- output that hit `outputCap`;
- a stage of a pipeline tool whose own answer came back partial (`gemini_deep_research` states the count in the report and passes the flag out);
- for an image tool, whose text carries no marker at all, any run that did not finish cleanly but had already saved its file.

**Where the run happens.** `spawn`'s `cwd` is the directory the vendor process runs in, and the three research tools take an optional one from the caller: an ABSOLUTE path that must exist and be a directory, validated before any spawn with the wording the review tools use — `Error: "cwd" must be an absolute path (got …)` and `Error: "cwd" is not an existing directory: …`. Pass it to the CLI as well where the CLI has a flag for it (grok `--cwd`, codex `-C`; agy has none and takes the spawn cwd alone), and leave the sandbox alone: `codex_research` is `-s read-only` with a `cwd` exactly as it is without one. Without one, a research run starts in a fresh empty temp directory made for the call and removed afterwards (1.4.0); a review run uses the MCP server's own process cwd. The runtime writes the value onto the spooled record's `cwd:` header, so an answer can be read back knowing where it was produced — which is how `doctor --probe-sandbox` gets a unit to run in a throwaway directory without the CLI process ever changing its own.

### Handle `capped`

`capped: true` means the tail cap dropped characters, and what it drops is the **beginning** of stdout: your parser is reading a fragment. Say so rather than returning it as a whole answer — append a marker to the text and return `partial: true`. Then decide what the truncation cost you. If your CLI's answer arrives as one final object and the cap cut into that object, there is no answer left to hand back — throw an error naming the config key instead of failing open with a fragment (the Grok unit's `[grok: output capped at <N> chars …]` marker and its `raise grok.outputCap or narrow the task` error are the worked example, in `units/grok/adapter.mjs`). If your run was hard-killed as well, answer the kill first: salvaged text is still an answer, and the cap note rides along with it.

All three shipped units read `capped` since 0.3.3, and the three shapes cover most CLIs you will meet: Grok's line-per-event NDJSON (whole lines survive, or the final `result` line is cut open), Codex's line-per-item JSONL (the answer is the last `agent_message`, present or gone), and agy's single JSON envelope (it parses, or it does not — and a capped envelope that no longer parses is the case where failing open would return the middle of an object as prose). Copy whichever matches your CLI.

Export `buildArgs` and the result interpreter. Everything worth testing about an adapter lives in those two pure functions.

### Image tools return a bare path

One exception worth stating, because it looks like a missing marker: **an image tool answers with a bare path by contract.** All four — `gemini_image`, `grok_image`, `grok_image_edit`, `codex_image` — return the file they verified on disk and nothing else. Anything a caller is expected to `stat` must stay a path.

What comes back, per run outcome:

- **Finished cleanly, artifact saved** — the path.
- **Did not finish cleanly — capped, hard-killed, cancelled, a non-zero exit, a vendor status that is not success — and the artifact is there anyway** — the path still comes back bare: `partial: true` carries the incompleteness to the status feed and the spooled record, and no marker is stapled to a string the caller is expected to `stat`. `core/artifact.mjs`'s `unfinishedRun()` is what reads the run's own flags for that, since the marker the interpreter put on the text is exactly what this contract drops.
- **The interpreter threw, and the run had already saved an artifact** — the file outranks the refusal: it comes back, flagged `partial: true`.
- **No artifact, and the run produced nothing to read at all** — the tool fails with the interpreter's own error.
- **No artifact otherwise** — the tool fails with a message naming the bound that explains it (`core/artifact.mjs`'s `artifactMiss`: `raise <unit>.outputCap`, `raise <unit>.timeoutS`, or the client's own cancellation).

Each tool looks where its own run puts files:

| Tool | Where it looks for the file |
|---|---|
| `codex_image` | The fixed `image.png` it asked for in its throwaway cwd |
| `gemini_image` | The newest image file anywhere in its own cwd, up to three directory levels down and never through a symlink (`core/artifact.mjs`'s `newestImage`, since agy names both the file and the directory it puts it in — `generated/image.png` under the run's cwd is the shape seen live) |
| `grok_image`, `grok_image_edit` | The path the run printed, since the xAI CLI saves under its session directory rather than in the run's |

### The `local` kind

A tool whose answer needs no vendor CLI is `kind: 'local'`. It still gets
`run(args, ctx)`, but with a reduced context — `{ cfg, mode, log, catalog, home, usedModel }`
(`usedModel` is a no-op), no `spawn`, no `retry` — because a local tool that spawns is not local. The
runtime answers it directly: it is never tracked by the status feed, never
spooled, and (like a `catalog` read) it still answers while the unit is
`enabled: false`, since what it serves was produced before someone switched the
unit off. Use it for reading back something the fleet already has; use a normal
kind for anything that talks to the vendor.

### Progress and cancellation

Both are the runtime's job, and an adapter only has to stay out of the way.

**Progress.** While a call runs, the runtime sends
`notifications/progress` every 30 seconds to a client that supplied a
`progressToken`, carrying elapsed seconds and one short line. Nothing is sent
without a token and nothing after the response. This is not decoration: a stdio
tool call that sends neither a response nor a progress notification for 30
minutes is aborted for idleness by the client, whatever its wall-clock timeout
says.

**Cancellation.** When the client withdraws a request, the unit's `cancel`
config decides what happens (see [CONFIG.md](CONFIG.md#cancellation)). Under
`kill` the runtime passes an `AbortSignal` down: `ctx.spawn` SIGKILLs the
process group the moment it fires, `ctx.retry` abandons a pending delay, and the
run's result carries `cancelled: true` next to `killed: true`. Under `finish`
nothing is passed down at all and the run ends normally.

What an adapter owns is the space *between* spawns. A pipeline that runs several
stages should check `ctx.signal` before starting the next one:

```js
if (ctx.signal && ctx.signal.aborted) return partialReport;   // undefined under `cancel: finish`
```

Always guard the property access: `ctx.signal` is `undefined` unless the unit is
in `kill` mode. A single-spawn tool needs no check — the spawn itself is already
bound to the signal.

### Prefer a streaming output format

The example above asks for `--output-format json` because it is the shortest thing to write. **If the CLI offers a streaming format, take it instead**, and pick it for the same reason the Grok unit did in 0.3.1.

A hard kill only salvages what the CLI has already written to stdout. A whole-document JSON format has written nothing at that point: it buffers the run and prints one object at the end. Measured on the Grok CLI, 2026-09-06 — `--output-format json` had produced **0 bytes at 20 s** on a question that had visible text in plain mode by 16 s. The salvage path was correct, tested, and had nothing to work with on precisely the runs it exists for. Switching `grok_research` and `grok_code_review` to `--output-format streaming-messages-json --include-partial-messages` — NDJSON, one object per line, written as the answer is produced — left 441 text deltas and 1513 characters recoverable from a 30 s kill.

What that costs you is a line parser instead of one `JSON.parse`, and it comes with three rules worth stating:

- **Still one parser for both paths.** Assemble the answer from the incremental events; when the run finished and the stream carries a final whole message, that message's text wins — it is authoritative, and it is what a complete run should return. A killed run simply never reaches that line and keeps the assembled deltas. Two parsers, one for "finished" and one for "killed", is how the two answers drift apart.
- **Skip the deltas that are not the answer.** Reasoning/thinking deltas and tool-argument fragments arrive on the same stream and must never end up in the text.
- **Tolerate a truncated last line.** A SIGKILL lands mid-write, so the final line is routinely half a JSON object. Skip unparseable lines rather than failing the salvage.

Take usage counts off the stream while you are there, merging across the lines that carry them: a final event reporting only output tokens must not erase the input count an earlier one gave. That is how Grok started reporting `usage` at all. Return them as `{ input, output }` — plus `cachedInput` and `reasoning` if your CLI reports them, as Codex does — and the runtime does the rest: the object goes to the status feed and to the spooled record's `usage: input=<n> output=<n> [cachedInput=<n>] [reasoning=<n>]` line, which `omelette-fleet results --stats` totals. Only a complete input/output pair is written, and a run you report nothing for is counted as unreported rather than as zero, so guessing a count is worse than omitting it.

## 3. `servers/<unit>.mjs`

```js
#!/usr/bin/env node
import { startUnit } from '../core/unit.mjs';
import unit from '../units/acme/adapter.mjs';

startUnit(unit);
```

Register it with `claude mcp add -s user <prefix>-acme -- node /abs/path/servers/acme.mjs`, or add the unit to the CLI's install list (the last [checklist](#checklist) items name the tables). Drive it by hand with `node scripts/mcp-call.mjs servers/acme.mjs acme_models '{}'` — the low-level entry point, which takes a server path rather than a unit name and therefore works before the unit is wired into the CLI. Once it is, `omelette-fleet call acme acme_models '{}'` does the same through `core/client.mjs`. Both keep stdin open until the call answers, and that is on the client's side of the bargain: on stdin EOF a server stops reading, lets the calls already in flight finish (each bounded by that unit's `timeoutS`), flushes stdout and exits. The answer is written, but a `printf | node server` pipeline has usually gone away by then — the response has to be read before the client closes.

## 4. `test/<unit>.test.mjs` — the fake-binary pattern

No vendor CLI is needed to test a unit end to end. Point the binary at `process.execPath` and let a throwaway script play the CLI.

Pure functions first:

```js
import unit, { buildArgs, interpretAcme, catalog } from '../units/acme/adapter.mjs';

test('argv carries the read-only flags and no dangerous ones', () => {
  const a = buildArgs({ model: 'acme-2-fast', effort: 'high' });
  assert.ok(a.includes('--read-only'));
  assert.ok(!a.some((x) => /dangerously/.test(x)));
});
```

Then the whole runtime, against a fake binary:

```js
const dir = mkdtempSync(join(tmpdir(), 'omelette-acme-'));
// A fake CLI that echoes back the argv it received.
const fake = join(dir, 'fake-acme.mjs');
writeFileSync(fake, 'process.stdout.write(JSON.stringify({text:"flags="+process.argv.slice(2).join(" ")}))');
writeFileSync(join(dir, 'fleet.config.json'), JSON.stringify({ units: { acme: { timeoutS: 30 } } }));

const env = { ...process.env, OMELETTE_HOME: dir, ACME_BIN: process.execPath };
// ACME_BIN is `node`, so prepend the fake script to every argv.
const rt = createUnitRuntime(
  { ...unit, tools: unit.tools.map((t) => (t.run ? { ...t, run: (a, ctx) => t.run(a, { ...ctx, spawn: (o) => ctx.spawn({ ...o, args: [fake, ...o.args] }) }) } : t)) },
  { env },
);

const r = await rt.callTool('acme_research', { prompt: 'hello there' });
assert.match(r.text, /--read-only/);
```

Three things that pattern buys you: `OMELETTE_HOME` in a temp dir means the test writes its own config and reads its own status feed; `createUnitRuntime` runs the full call path (config → ceiling → validation → gate → spawn → status) without stdin/stdout; and the fake CLI can assert on the exact flags it received — which is how the read-only posture stays tested rather than asserted. Set `OMELETTE_ALLOW_WRITE` in the test env to exercise the open-ceiling path, and leave it out to prove the closed one.

Remember that the *child* env is an allowlist, not the test's env: a variable you set in `env` reaches the fake CLI only if it is in `ALLOWED_ENV` or named in the unit's `envPassthrough`. That is exactly what makes "this key never reaches the child" testable — have the fake print `process.env.ACME_API_KEY` and assert `undefined`.

Also worth a test each: an unknown model is rejected before any spawn, a disabled unit refuses spawning tools but still serves its catalog, a missing binary produces the actionable message, the auth regex fires only on an empty-stdout run, and a refusal comes back with `isError`.

## Checklist

- [ ] **`riskEnv`** — list every environment variable that could switch this CLI from the subscription to metered API billing, and every one that would widen the CLI's reach past what the toolset says (the grok unit scrubs `GROK_WEB_FETCH_ALLOW_LOCAL` here). Check the vendor's precedence rules; the billing failure mode is silent and costs real money.
- [ ] **`envPassthrough` is exact names.** Start from nothing and add only what a real run needs, one name at a time, each classified from the vendor's documentation: the login needs it, or it is a preference that changes no reach. A name that selects an endpoint, a config file, a credential helper, a hook or an execution path does not go in; the operator has `OMELETTE_ENV_PASSTHROUGH` for it. `defineUnit` refuses a `PREFIX_*` pattern.
- [ ] **Decide about the vendor's config file.** If it can carry executable behaviour — MCP servers, hooks, plugins, a notify command — a filesystem sandbox does not bound it. Ignore it if the CLI has a flag for that (Codex: `--ignore-user-config --ignore-rules`), and then pin the model explicitly, because "the vendor default" now lives in a file you are ignoring.
- [ ] **Auth detection** — a regex on stderr plus a `help` string that names the exact command to run. The runtime only checks it on runs with **empty stdout**, so a real answer that mentions signing in cannot false-positive. Make sure `isDeterministic` treats an auth failure as unretryable.
- [ ] **`supportedModes` honesty** — declare `workspace-write: null` unless the unit actually implements a mode you would defend in [SECURITY.md](SECURITY.md). A unit that declares it and then relies on a prompt to stay read-only is worse than one that refuses. If you do implement it, say precisely what scopes the write, and prefer granting it to one tool with an explicit `cwd`.
- [ ] **Retry only when re-issuing is safe.** `ctx.retry` re-runs on empty output. That is fine for a read-only one-shot; it is not fine for anything that spends metered quota per call (image generation), anything that may already have written, or a deterministic failure. Pass `skipIf` for auth, quota, hard-kill, missing-binary and CLI-error cases.
- [ ] **Fail loudly, never blankly.** An empty answer with a talkative stderr is a bug report, not a shrug — surface the stderr. A run that produced text but exited non-zero, stopped early, or was hard-killed keeps the text and appends a marker (`[<unit>: CLI exited N — treat the answer as partial]`, `[<unit>: hard-killed after <N>s — … raise <unit>.timeoutS …]`); only a failure the parser cannot read an answer out of throws — no text, a vendor-reported failed turn (Codex `turn.failed`), a quota refusal. Build every marker with `partialMark` and append it with `withPartial` from `core/partial.mjs`: the marker and `partial: true` are one operation, and the flag reaches the status feed's `end` event and the spool header — beside `status: "ok"`, or `"cancelled"` when the client is what ended the run. Extract that text with the SAME parsing the success path uses — a second parser for the failure path is how the two drift. Refusals you handle yourself return `isError: true`.
- [ ] **Choose a streaming output format over a whole-document one** where the CLI has both. A format that writes nothing until the run ends leaves the hard-kill salvage above with nothing to salvage — measured, not assumed. See [Prefer a streaming output format](#prefer-a-streaming-output-format).
- [ ] **stdout is JSON-RPC only.** Log through `ctx.log`.
- [ ] **`mutateGate`** on prompt-driven research tools; leave it off where git-reading is a legitimate ask, and off for image prompts.
- [ ] **The CLI's hard-coded unit tables, in `bin/omelette-fleet.mjs`.** The CLI does not discover units. Add yours to `UNITS` and `UNIT_ORDER` (`install`, `doctor`, `show`, `set`, `call` and `results --stats` read them), to `PROBE_TOOL` (the unit's cheapest spawning tool, called by `doctor --probe-sandbox`), and to the `argsFor` table inside `probeLogin` (the argv of the login probe). `probeLogin` has no fallback: for a unit missing from `argsFor` it reads `undefined.join` and throws, and nothing at that point in `doctor` catches it. A unit whose login has no status command answers before that table instead: mistral's login is a Keychain item, so `probeLogin` checks that `~/.vibe/config.toml` or `~/.vibe/.env` exists and reads neither. This is also what makes a missing CLI skipped rather than registered broken.
- [ ] **`BILLING_ENV` in `core/spawn.mjs`.** Copy your `riskEnv` names into it, and a credential your `envPassthrough` admits (a token, not a state directory) into `VENDOR_CREDENTIALS` beside it. `OMELETTE_ENV_PASSTHROUGH` applies to every unit, so a key named only in your own `riskEnv` still reaches the other units' children when the operator passes a matching pattern. Core cannot import the adapters, so these are copies; `test/billing-scrub-1.7.2.test.mjs` checks them against a fixed list of the four shipped units, so add yours to that list too or nothing fails when a name is missing.
- [ ] **The fleet pane's unit list.** `UNITS` in `mods/omelette-fleet/hooks/model.mjs` (read by `feed.mjs`) is `gemini`, `grok`, `codex`, `mistral` (four units since 1.9.0, and the graph needs 71 columns for them). The pane drops a snapshot whose `unit` is not in it, so a fifth unit writes valid schema-2 snapshots and the pane never shows it.
- [ ] **A unit that executes code gets four things the others do not.** A disposable HEAD-only clone, never the working tree. A kernel sandbox under every command the model runs, not a policy beside it. Its own gate, separate from `OMELETTE_ALLOW_WRITE`, because running code in a clone is not writing the tree. And a diff the adapter takes and appends under its own heading, so the model cannot forge it. Nothing is applied. A model-run command reads or writes only what the profile allows; everything the adapter itself runs on the clone (the diff) is isolated from config and hooks the model could have planted. Two units do it: `mistral_security_repro` and `gemini_test`. The pieces they share are core modules, not copies: `core/clone.mjs` (the runs root, the HEAD clone `prepareClone`, `assertRun`, the diff `cloneDiff`/`changedPaths`, the model-text neutraliser, `removeRun`) and `core/seatbelt.mjs` (`SANDBOX_EXEC`, `sandboxExecFound`, `regexLiteral`, `nodeUp`/`nodeReach`/`nodeEnv`, `profileNotLoaded`/`profileRefusal`); the gate is `reproAllowed` in `core/config.mjs`. A profile stays with its unit: core renders none.

The two differ in what runs under the kernel. **`mistral_security_repro`** (`units/mistral/repro.mjs`) runs the vendor CLI outside it and every command the model issues inside it: the gate (`reproAllowed`, `OMELETTE_ALLOW_REPRO` alone), the platform check (`reproSupported`: macOS with `sandbox-exec`), the clone (`prepareClone`), the diff (`cloneDiff`, `appendPatch`) and the cleanup (`removeRun`) are its, re-exported from the core modules under its own names and messages. The two profiles differ in what `buildArgs` hands Vibe. Review passes `--approval-policy ask` (not `accept-edits`, the policy Vibe built to pre-approve file edits: under `ask` a write needs an approval a headless run cannot give, and `read_file` is always allowed by its own default) and one `--enabled-tools read_file` (it reads a file and lists a directory; Vibe 3.2 has no search tool, so a review has no search), and its home carries `enable_auto_approve = false`, which makes `--agent auto-approve` a usage error and which `extractResult` checks in the run's export; `buildArgs` requires exactly that one tool (any other, a repeated one and an empty list are refused), and `extractResult` requires the export's `config.enabled_tools` to be exactly the profile's list (`["read_file"]` review, `["bash"]` repro), refusing otherwise with `mistral: the run did not carry the unit's tool list (enabled_tools=<value>) — Vibe ran with other tools than the unit passed; …`. Repro passes `--agent auto-approve` and `--enabled-tools bash`, since its boundary is the kernel profile. Both pass `--model` as the unit's id behind the prefix `omelette-` (`vibeAlias`, `units/mistral/home.mjs`), and the homes render every alias, `active_model` included, under it: a plain id that is also one of Vibe's own model names is dropped or replaced by Vibe's entry (Vibe 3.2.1). The catalog, the footer and the spool keep the plain id. `extractResult` refuses, never re-run, a run Vibe refused to start (`mistral: Vibe did not start the run (<Vibe's line>) — outcome=…`, an export with no `config` and a non-empty `error.message`), a run whose export or session record names the plain id (`mistral: Vibe ran its own model entry <id> instead of the home's alias for it — …`) and a run whose export holds a warning of a kind the unit does not know (`mistral: Vibe reported a warning this unit does not know (<message>) — the answer is withheld; …`). Export warnings are of three kinds: a denied tool call, counted in the footer as ` · denied=<n>`; a warning with a string message whose `source` is an absolute path outside the unit's own Vibe home, counted as ` · file-warnings=<n>` after it and never refused (a file in the reviewed tree or the operator's `~/.agents/skills` is not a setting of the unit's); anything else (a source under the home, no source, a source not an absolute path, no string message), refused. Every string taken from Vibe (export, session record, stderr) goes through one function before a refusal, the footer or the log prints it (controls, DEL, U+2028/2029, bidi controls, U+200E/200F, U+061C and U+FEFF to spaces, cut at 200 characters, a non-string as its JSON, an absent key as `absent`). A backend failure is retried (review) whatever its message says. The kernel profile is `units/mistral/repro.sb`, read once when the server starts (`units/mistral/profile.mjs`; the CLI imports both adapters, so a package whose `repro.sb` is missing or unreadable starts no command, `doctor` included); the unit's home renders it from that text, and a wrapper (`shell.sh`) runs every `bash` command under `sandbox-exec`, after one `/usr/bin/true` through it, run with the server's environment and the run's variables, that refuses the call when the profile does not load. The spawn passes `killGroupOnExit` (`core/spawn.mjs`), so a process a command backgrounded dies when the run ends, unless it left the group (`setsid`); the run's removal goes through the same wrapper (`clearRun`), so such a process cannot turn it on the operator's files. **`gemini_test`** (`units/gemini/test.mjs`, `test-run.mjs`) runs the vendor CLI itself under a profile rendered per run (profile A, through `ctx.spawn`'s `wrap`), and the one command the call names under the text of `units/mistral/repro.sb` the server read when it started, handed with `-p`, nothing appended and no per-run profile (profile B, also through `ctx.spawn`, with `wrap` and `outFd`; the same read denials as `mistral_security_repro`). The model issues no command: the unit runs it. What each profile allows and misses: [SECURITY, "Mistral"](SECURITY.md#mistral--policy-for-reads-a-kernel-for-every-shell-command) and [SECURITY, "`gemini_test`"](SECURITY.md#gemini--gemini_test-agy-under-a-kernel-the-tests-under-another).
