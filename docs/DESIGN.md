# Design: pi-software-factory v0.1

## Goal

Turn one bug report into a verified fix without letting the agent skip the
unglamorous parts. The harness is a Pi package, not a fork. It adds a state
machine, a tool, commands, and a vendored procedure layer from Matt Pocock's
skills.

## Non-goals for v0.1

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
  extensions/factory/index.ts
    /factory command
    factory_state tool
    tool_call gate (edit/write)
    before_agent_start context injection
      |
      +-- lib/state.js      stage machine + atomic JSON state
      +-- lib/gates.js      edit/artifact/browser rules
      +-- lib/jev.js        provider-agnostic System One client
      +-- lib/ego.js        ego-browser availability + verification prompt
      +-- lib/prompt.js     kickoff and per-turn context
      +-- lib/config.js     defaults + factory.config.json merge
```

State is written atomically to `<repo>/.factory/state.json`. Evidence logs,
review, and retro live beside it.

## Stage machine

| Stage | Allowed writes | Exit gate |
|---|---|---|
| `TRIAGE` | none | `set_spec` with acceptance + test command |
| `SPEC` | none | automatic move to RED_TEST |
| `RED_TEST` | test files only | `run_test` exits non-zero |
| `FIX` | source + tests | `run_test` exits 0 |
| `VERIFY` | `.factory/*` only | test evidence + browser evidence for UI |
| `REVIEW` | `.factory/*` only | `.factory/review.md` exists, Jev says no blocker |
| `RETRO` | `.factory/*` only | `.factory/retro.md` exists |
| `DONE` | none | new ticket required |

Illegal transitions throw. The `tool_call` hook blocks `edit` and `write` that
violate the current stage. Shell writes are not fully mediated in v0.1; this is
documented as a known limitation.

## Why Jev

Jev is a decision model, not a chat model. It takes a `state` and typed
`questions` and returns choices, scores, or `noul` probabilities. The harness
uses it at two gates:

1. **Browser evidence**: is the captured evidence sufficient for every
   acceptance criterion?
2. **Review**: does the review report a blocking defect?

If Jev is unavailable, the gate records `skipped` and falls back to the
deterministic checks. It never silently passes. The client supports TypeSafe,
OpenCode Zen, OpenRouter, Vercel AI Gateway, and a custom base URL. Provider
selection is by explicit profile or first configured key.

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

## Brakes

Matt's factory model names three brakes. v0.1 has all three:

- **Automated checks**: the test command is run by the harness, not claimed by
  the agent.
- **Automated review**: `code-review` skill plus a separate review artifact.
- **Human review**: the human approves the spec and reads the review before the
  ticket is marked done.

The loop is capped in spirit by `limits.maxFixAttempts` (config), though v0.1
does not yet hard-stop repeated failures. v0.2 should enforce it and escalate to
a human.

## Failure modes

| Failure | Behaviour |
|---|---|
| Agent writes source during RED_TEST | `edit`/`write` blocked with a reason |
| Test passes before the fix | `run_test` rejects it; stage stays RED_TEST |
| Agent deletes the test to go green | Review gate should catch it; v0.2 adds a diff check |
| Jev down or unconfigured | Gate records `skipped`; deterministic checks still apply |
| ego-browser missing | Verification reports the missing dependency; no false pass |
| Agent claims done without evidence | State machine has no path to DONE without artifacts |

## Acceptance criteria for v0.1

1. `npm test` passes 17+ unit tests.
2. The extension loads through Pi's jiti loader and registers command, tool, and
   hooks.
3. A full loop on the sandbox bug reaches DONE using only the tool, with no LLM.
4. A live Jev call from the TypeSafe profile returns a typed answer.
5. The sandbox's own tests fail before the fix and pass after it.
6. The package manifest lists the extension, prompts, and 20 skills, and every
   vendored skill is unmodified.

## v0.2 candidates

- Hard cap on fix attempts and escalation.
- `git diff` guard: reject test deletions, skips, and weakened assertions.
- `code-review` subagent invocation from the extension.
- Parallel lanes in separate git worktrees.
- A PR task and a GitHub Actions trigger.
- Cost and token rollup per run.
- Disposable runner mode (container or microVM).
