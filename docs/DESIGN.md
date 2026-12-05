# Design: pi-software-factory v0.1

## Goal

Turn one bug report into a verified fix without letting the agent skip the
unglamorous parts. The harness is a Pi package, not a fork. It adds a state
machine, a tool, commands, and a vendored procedure layer from Matt Pocock's
skills.

## Non-goals for v0.2

- A remote orchestrator, queue, or disposable runners.
- Auto-merge or auto-deploy.
- Replacing CI, the ticket tracker, or the git host.
- A custom TUI dashboard.

Those are v2+ concerns. v0.1 is deliberately a local, human-in-the-loop
assistant.

## Vocabulary

Aligned with Matt's `software-factory` skill:

| Term | In this package |
|---|---|
| **Task** | `implement` one bug: spec, red test, fix, verify, review, retro |
| **Trigger** | `/factory fix <description>` |
| **Run** | One pass through the stage machine for one ticket |
| **Runner** | The developer's machine, with Pi as the agent runtime |
| **Ticket tracker** | `.factory/state.json` (repo-native, v0.1) |
| **Git host** | Whatever repo the runner is in |
| **Orchestrator** | The Pi extension |
| **Observability** | `.factory/evidence/*.log` plus the Pi transcript |

Matt's production factory assumes runs never wait for a human. v0.1 does wait:
the human approves the spec and reads the review. That is a deliberate brake,
not an oversight.

## Architecture

```
Pi process
  extensions/factory/index.ts        ~160-line wiring: command, tool, hooks
    extensions/factory/actions.ts    /factory router + approval + follow-ups
    extensions/factory/state-tool.ts factory_state actions + risk gates
    extensions/factory/ui.ts         setup/settings/roles/doctor menus
      |
      +-- lib/state.js      stage machine + signed atomic JSON state
      +-- lib/gates.js      edit/artifact/browser rules
      +-- lib/jev.js        provider-agnostic System One client
      +-- lib/jev-gates.js  one atomic typed question per gate
      +-- lib/review.js     fresh-process independent reviewer
      +-- lib/shell.js      command exec + evidence logs
      +-- lib/ego.js        ego-browser availability + verification prompt
      +-- lib/prompt.js     kickoff and per-turn context
      +-- lib/config.js     defaults + factory.config.json merge
```

State is written atomically to `<repo>/.factory/state.json`. Evidence logs,
review, and retro live beside it. Every state write is signed with an HMAC key
stored outside the repo (`~/.pi/agent/factory/secret`). A hand-edited or truncated
state file fails verification and blocks all transitions until `/factory reset`.

## Stage machine

| Stage | Allowed writes | Exit gate |
|---|---|---|
| `TRIAGE` | none | `set_spec` with acceptance + test command |
| `SPEC` | none | automatic move to RED_TEST |
| `RED_TEST` | test files only | a real failing test; zero tests rejected |
| `FIX` | source + tests | `run_test` exits 0 with at least one test |
| `BLOCKED` | none | `/factory replan` after diagnosis |
| `VERIFY` | `.factory/*` only | test evidence + browser evidence for UI |
| `REVIEW` | `.factory/*` only | `.factory/review.md` exists, Jev says no blocker |
| `RETRO` | `.factory/*` only | `.factory/retro.md` exists |
| `DONE` | none | new ticket required |

`.factory/state.json` is never writable by `edit`, `write`, or `bash`. The
`factory_state` tool is the only writer. The file carries an HMAC signature; a
direct edit fails verification.

Illegal transitions throw. The `tool_call` hook blocks `edit` and `write` that
violate the current stage, and blocks `bash` commands that touch
`.factory/state.json` or `.factory/config.json`. Other shell writes are not fully
mediated in v0.4; a
determined agent could still edit source through `bash` during RED_TEST. This is
documented as a known limitation and is the first v0.4.2 hardening item.

## Why Jev

Jev is a decision model, not a chat model. It takes a `state` and typed
`questions` and returns choices, scores, or `noul` probabilities. The harness
uses it at two gates:

1. **Browser evidence**: is the captured evidence sufficient for every
   acceptance criterion?
2. **Review**: does the review report a blocking defect?

If Jev is unavailable, a `contained` ticket records `skipped` and falls back to
the deterministic checks. `wide` and `irreversible` tickets fail closed. It never
silently passes a required gate. The client supports the project stack: TypeSafe
(Pi `typesafe`, `jev-latest`) and OpenCode Go (Pi `opencode-go`, OpenCode's System
One endpoint, `jev-1.13-free`). `opencode-zen` is a legacy alias. A corrected
Vercel endpoint remains code-only for explicit use; it is not auto-detected or
shown in the menu.

## Why ego(lite)

The verifier needs to see the app, not just the test output. `ego-browser` gives
the agent a real logged-in Chromium Space without hijacking the user's tabs.
The harness only builds the verification prompt and validates the evidence; the
`factory-verify` skill does the driving. Credentials never enter the harness.

## Matt Pocock skills

Vendored unmodified under `skills/vendor/mattpocock/` at commit
`fe3b143d813e0d9f0b22531e4e4c5f239745d643` (MIT).

| Stage | Upstream skill |
|---|---|
| Spec alignment | `grill-with-docs`, `to-spec`, `to-tickets`, `triage` |
| Reproduce | `diagnosing-bugs` |
| Red/green | `tdd` |
| Review | `code-review` |
| Retro | `retro` |
| Vocabulary | `software-factory` |
| PR | `pr` |
| Supporting | `grilling`, `domain-modeling`, `codebase-design`, `writing-for-agents`, `handoff`, `implement`, `setup-matt-pocock-skills`, `loop-me` |

Our `factory-fix` skill is a thin wrapper: it supplies the gate order and calls
the upstream procedures. We do not edit upstream files.

## Settings and setup

`/factory setup` is the first-run walkthrough: it checks ego, Jev, and every role
model, then offers the role picker. `/factory doctor` prints the same checks at
any time. `/factory settings` writes `.factory/config.json`, which overrides
package and global config. `/factory roles` opens a model picker backed by
`ctx.modelRegistry.getAvailable()`.

Config layers, lowest priority first:

1. package `factory.config.json`
2. `~/.pi/agent/factory/config.json`
3. project `.factory/config.json`

`.factory/config.json` is harness-managed. Direct writes from `edit`, `write`, or
`bash` are blocked, because changing it could weaken a gate.

## Updating

Vendored skills are copies, not a live dependency. `/factory update` compares the
vendored commit with upstream; `/factory update --apply` clones, copies the
selected directories, and rewrites `VENDORED.json`.

Package updates depend on install type: local path means `git pull`, git/npm
means `pi update --extensions`. An exact npm pin does not move.

## Brakes

Matt's factory model names three brakes. v0.1 has all three:

- **Automated checks**: the test command is run by the harness, not claimed by
  the agent.
- **Automated review**: `code-review` skill plus a separate review artifact.
- **Human review**: the human approves the spec and reads the review before the
  ticket is marked done.

The loop is capped by `limits.maxFixAttempts`, `maxEnvFailures`,
`maxInvalidRuns`, and `maxRecoveries`. Exhaustion moves the ticket to `BLOCKED`;
`/factory replan` is the human recovery path.

## Failure modes

| Failure | Behaviour |
|---|---|
| Agent writes source during RED_TEST | `edit`/`write` blocked with a reason |
| Agent writes `.factory/state.json` directly | `edit`/`write` and `bash` blocked; HMAC check rejects any edit that gets through |
| Agent forges a DONE state | Signature fails; all transitions blocked until reset |
| Test passes before the fix | `run_test` rejects it; stage stays RED_TEST |
| Agent deletes the test to go green | Review gate should catch it; v0.2 adds a diff check |
| Jev down or unconfigured | Gate records `skipped`; deterministic checks still apply |
| ego-browser missing | Verification reports the missing dependency; no false pass |
| Agent claims done without evidence | State machine has no path to DONE without artifacts |

## Acceptance criteria for v0.4.0

1. `npm test` passes 44 unit and integration tests.
2. The extension loads through Pi's jiti loader and registers the command, tool,
   and hooks.
3. A full loop on the sandbox bug reaches DONE using only the tool, with no LLM.
4. A live Jev call from the TypeSafe profile returns a typed answer.
5. A live Pi RPC run on the sandbox reached DONE with 7 `factory_state` calls, a
   signed state file, a structured `Verdict: PASS` review, and a recorded retro,
   using `opencode-go/deepseek-v4.1-flash` in 119 seconds.
6. ego(lite) opened the sandbox, captured a 10,496-byte PNG, and the gate accepted
   it; a text file renamed to `.png` was rejected.
7. The sandbox's own tests fail before the fix and pass after it.
8. The package manifest lists the extension, prompts, and 21 skills, and every
   vendored skill is unmodified.
9. `/factory doctor`, `/factory settings`, and `/factory setup` resolve without
   throwing in a mock UI.
10. `/factory update --check` compares the vendored commit with upstream.

## Roadmap after the AGY audit

The independent audit changed the sequence. See [ROADMAP.md](ROADMAP.md) and
[AGY-AUDIT.md](AGY-AUDIT.md).

- **v0.4.0** — tighten the single loop: retry cap + `BLOCKED` + `/factory replan`,
  zero-test guard, baseline diff, Jev review payload, expanded test-command
  guard.
- **v0.4.1** — AGY audit #2 correctness patch: `planVersion`, browser VERIFY
  checks, strict Jev choices, git/test-output hardening, env-failure cap.
- **v0.5.0** — decomposition, risk tiers, fresh-process independent review,
  Jev confidence floor, capped learning edge.
- **v0.6.0** — read-only parallel scouts only.
- **v1.0** — parallel writers/worktrees only if metrics demand it.

The AGY audit is correct that v0.5's splitter + worktrees + merge node is
premature for a single-ticket state file. It is deferred, not cancelled.
