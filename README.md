# Pi Software Factory

Pi Software Factory is a Pi extension for fixing one bug at a time with recorded evidence. It keeps the agent from editing source before a failing test and from closing a ticket before verification, review, and a retrospective.

```text
TRIAGE → SPEC → RED_TEST → FIX → VERIFY → REVIEW → RETRO → DONE
                            ↑       │        │        │
                            └───────┴────────┴────────┘  evidence rejected
BLOCKED → SPEC                                         /factory replan
```

## Install

You need [Pi](https://pi.dev/), Node.js **22.19 or later**, Git, and the test runner for the repository you want to fix. Use an interactive Pi session or an RPC client for the full loop. Install ego(lite) for browser verification and configure Jev plus a reviewer model for `wide` or `irreversible` tickets.

**Pinned release:**

```bash
pi install git:github.com/RohannShetty/pi-software-factory@v0.5.3
```

Add `-l` to install for the current project only. Start Pi from the **target repository**, not from the package checkout. Use one registration: a global install and a project-local copy can register `factory_state` twice.

**Other channels:** Install a checkout with `pi install <checkout>`, or extract the tarball from [GitHub Releases](https://github.com/RohannShetty/pi-software-factory/releases) and run `pi install <extracted-package-folder>`. The npm package is named `pi-software-factory-gated` but is unpublished.

## Quick start

In the target repository, open Pi and run these in order:

1. `/factory doctor` — check the loaded version, ticket state, ego, Jev, available role models, project docs, and active constraint count.
2. `/factory setup` — choose **Set Jev profile**, **Pick role models**, or **Open settings** as needed. Use Pi's `/login` to configure a missing provider. Install and onboard [ego(lite)](https://lite.ego.app/) for UI tickets.
3. `/factory init` — create the repository docs and answer the agent's questions about real terms and test seams. Use `/factory init --quick` to create the files without the interview. Existing files are preserved.
4. `/factory fix cart total ignores quantity` — start one ticket. Give it a concrete failing case, expected behavior, a targeted test command, and the full verification command.
5. `/factory status` — see which gate is active and what is missing. Use `/factory resume` after reopening Pi. After `DONE`, inspect the diff and evidence before committing.

## Commands

| Command | Use it to |
|---|---|
| `/factory fix <description>` | Start a ticket or continue empty triage. Use `resume` for an existing spec. |
| `/factory init [--quick]` | Create the glossary, example ADR, project context, and human-confirmed constraints file. |
| `/factory status` | Show the signed ticket, risk, commands, evidence, and next action. |
| `/factory resume` | Continue at the current stage without replaying triage. |
| `/factory replan` | Return a `BLOCKED` ticket to `SPEC` with a new plan, the same risk, and prior attempt history. |
| `/factory approve` | Confirm the exact spec of an `irreversible` ticket at `SPEC`. Requires interactive confirmation. |
| `/factory verify` | Prepare the verification prompt, including browser guidance. Use the recorded factory action to advance the gate. |
| `/factory learn [rule]` | Confirm a standing rule. With no argument, offer the latest retro proposal. Interactive only. |
| `/factory setup` | Run diagnostics, initialize docs, pick role models, choose a Jev profile, or open settings. |
| `/factory settings` | Change project settings, show the merged config, or reset the project overrides. |
| `/factory roles` | Pick available Pi models for each role. A model preference does not start a subagent. |
| `/factory doctor` | Diagnose a partial setup without starting a ticket. |
| `/factory update [--apply]` | Check for vendored skill updates. `--apply` requires interactive confirmation and overwrites the vendored copies. It does **not** update the Pi package. |
| `/factory reset` | Abandon the active ticket and back up its state. Interactive only; use `replan` for recoverable failures. |
| `/factory help` | List available commands and gates. |

## Configuration

Settings merge in this order: built-in defaults → package [`factory.config.json`](factory.config.json) → `~/.pi/agent/factory/config.json` → `<repo>/.factory/config.json`. The interactive menu edits the project layer. Resetting it restores the global and package defaults. Keep credentials in Pi auth or environment variables, not in a config file; **Show effective config** displays the merged settings.

### Setup, settings, and roles

- **Setup:** Opening the menu shows diagnostics. **Show checks** dismisses the menu without changing settings. **Initialize project docs** creates templates. **Pick role models**, **Set Jev profile**, and **Open settings** take you directly to those controls.
- **Jev settings:** choose `auto`, `typesafe`, or `opencode-go`; optionally override the model. The low-confidence switch and floor apply to supplied choice confidence or browser evidence probability. Turning off Jev does not let a required gate pass.
- **Ego settings:** set an executable path or leave it blank for auto-detection. **Ego required for UI** controls automatic escalation when the diff contains UI paths. If the spec explicitly declares UI work, browser evidence is required either way. `EGO_BROWSER_PATH` is an environment fallback.
- **Limits:** the menu sets the test timeout. The default is 300 seconds. A spec can override it from 5 seconds to 30 minutes. Config also bounds failed fixes, environment failures, invalid runs, and verification/review recoveries. Default budgets are three per plan; a fourth gate rejection blocks after three recoveries.
- **Roles:** planner, worker, reviewer, researcher, scout, and evidence auditor are model preferences. The required independent reviewer uses a separate process and prefers a different available model from the current session. A single-model install still reviews in a fresh process and warns about the match.

### Jev providers

| Profile | Pi auth | Environment fallback | Default model |
|---|---|---|---|
| `typesafe` | `typesafe` | `TYPESAFE_API_KEY` | `jev-latest` |
| `opencode-go` | `opencode-go` | `OPENCODE_API_KEY` | `jev-1.13-free` |

`auto` tries TypeSafe first, then OpenCode Go. The environment credential takes precedence within its profile. `PI_CODING_AGENT_DIR` selects the Pi auth directory; the default is `~/.pi/agent`. `FACTORY_JEV_PROFILE` and `FACTORY_JEV_MODEL` override the configured profile and model. `opencode-zen` is only a legacy alias for `opencode-go`.

## How it works

A **ticket** is the signed record of one bug. Its **plan** defines acceptance criteria, test and verification commands, risk, and whether browser evidence is required. The **runner** executes the tests. **Evidence** is what lets the ticket cross a gate: test exits, logs, a screenshot, review verdicts, and the retro. The **reviewer** checks the change against the plan; **constraints** are standing rules humans can carry into later tickets.

| Stage | What must happen |
|---|---|
| `TRIAGE` | Inspect the reported behavior without editing the source. |
| `SPEC` | Record acceptance criteria and runnable test commands. If irreversible, wait for the human's approval of this plan and spec. |
| `RED_TEST` | Add or adjust a test that fails for the reported reason. Only test edits are allowed. A command error, passing run, or zero-test run is not red evidence. |
| `FIX` | Make the smallest source change that passes the targeted test without weakening it. |
| `VERIFY` | Run the recorded verification command, check Git evidence and test tampering, and record browser evidence if required. |
| `REVIEW` | Write `.factory/review.md` with `## Standards`, `## Spec`, `## Follow-ups` (`None` or `- [ ] …`), and `Verdict: PASS` or `Verdict: FAIL`. Required tickets also run the fresh-process reviewer. |
| `RETRO` | Write `.factory/retro.md` with `Root cause:` and `Prevention:`. Optionally propose one single-line rule up to 160 characters. |
| `DONE` | The ticket is closed. Start another ticket to work on the next bug. |
| `BLOCKED` | A retry budget is exhausted. Inspect the evidence and use `/factory replan`; do not reset just to retry. |

A malformed screenshot or review artifact can be fixed in place. A real code, test, or gate rejection returns the ticket to `FIX` and clears green evidence; repeated rejections block the plan. The Git fingerprint ties review and retro to the contents verified earlier. Editing those contents invalidates the evidence. A replan keeps the risk tier and attempt history, and an irreversible replan needs fresh approval.

### Risk tiers

| Risk | Requirements |
|---|---|
| `contained` | Local tests and artifacts. An unavailable Jev judge is recorded as skipped, not as a pass. |
| `wide` | A distinct full-suite verification command, a working Jev judge, and a fresh-process independent review. |
| `irreversible` | The wide gates plus interactive `/factory approve` for the exact plan and spec. Headless approval is unavailable. |

### Browser verification, review, and retro

For UI work, the `factory-verify` skill uses ego-browser to follow the acceptance flow. Capture a real screenshot in the target repository, note console or request failures, and submit it with `record_browser`. The harness checks the screenshot structure. Jev receives browser metadata and notes, not image pixels. Do not enter passwords or OTPs for the agent.

The independent reviewer gets the spec, test evidence, and bounded diff via stdin. It has read-only Pi tools, no shell, and must return a structured final verdict. Approved review follow-ups become files in `.factory/tickets/`. The retro does not write standing rules: `/factory learn` confirms, normalizes, deduplicates, and saves them, up to 30. Active rules appear at kickoff, `SPEC`, and `REVIEW`.

### State and project files

| Path in the target repository | Contents |
|---|---|
| `.factory/state.json` | Harness-owned signed state, including the current plan and gate history. |
| `.factory/config.json` | Project settings. Use `/factory settings` or `/factory roles`. |
| `.factory/evidence/` | Test and verification logs; also the suggested screenshot location. |
| `.factory/review.md`, `.factory/retro.md`, `.factory/tickets/` | Review, retrospective, and follow-up tickets. |
| `.factory/metrics.jsonl` | Best-effort terminal records on `DONE` or `BLOCKED`, including risk, time, attempts, and reviewer identity. |
| `GLOSSARY.md`, `docs/adr/`, `docs/factory/PROJECT.md` | Project terminology, decisions, test commands, source roots, and UI surfaces. |
| `docs/factory/CONSTRAINTS.md` | Human-confirmed standing rules. |

Keep `.factory/` out of commits unless you deliberately choose to share selected evidence. Do not edit the signed state or signing key. An integrity error calls for operator inspection and an interactive reset, not a new signature from the agent.

### Operating limits

- Run a ticket from the repository root, with an initial commit. Git evidence is
  not reliable for a change spanning submodules or for a subdirectory-only run.
- File/shell filters are trusted-local controls, not an OS sandbox. Shell globs,
  pipelines, recursive shell search tools (`rg`, `grep`, `find`, `Get-ChildItem`),
  and harness paths are rejected; use the `grep` and `read` tools instead.
- Keep secrets out of the reviewed tree and do not run untrusted code with the
  factory.
- Jev receives browser metadata and notes, not image pixels.
- Review/retro freshness uses file mtime with a two-second filesystem tolerance.
- Metrics are best effort and do not yet measure exploration time or human
  interventions; v0.6 fan-out remains gated on better data.

## Module map

| Module | Responsibility |
|---|---|
| [`extensions/factory/index.ts`](extensions/factory/index.ts) | Registers the `/factory` command, `factory_state`, and the tool/context hooks. |
| [`extensions/factory/actions.ts`](extensions/factory/actions.ts) | Commands, human confirmations, and follow-up ticket files. |
| [`extensions/factory/state-tool.ts`](extensions/factory/state-tool.ts) | Stage actions: set the spec, run tests, verify, review, recover, and record retro. |
| [`extensions/factory/ui.ts`](extensions/factory/ui.ts) | Setup, settings, roles, and doctor. |
| [`extensions/factory/widget.ts`](extensions/factory/widget.ts) | Compact themed factory status card with RPC fallback. |
| [`lib/state.js`](lib/state.js), [`lib/atomic-write.js`](lib/atomic-write.js) | Signed state, stage transitions, budgets, and atomic writes. |
| [`lib/gates.js`](lib/gates.js), [`lib/git-helpers.js`](lib/git-helpers.js), [`lib/shell.js`](lib/shell.js) | Tool and artifact checks, Git diffs and fingerprints, command execution, and logs. |
| [`lib/jev.js`](lib/jev.js), [`lib/jev-gates.js`](lib/jev-gates.js), [`lib/review.js`](lib/review.js), [`lib/ego.js`](lib/ego.js) | Typed judge client and policy, independent reviewer, and browser discovery. |
| [`lib/config.js`](lib/config.js), [`lib/prompt.js`](lib/prompt.js), [`lib/init.js`](lib/init.js), [`lib/constraints.js`](lib/constraints.js), [`lib/metrics.js`](lib/metrics.js) | Settings, stage-aware prompts, project docs, confirmed rules, and outcome metrics. |
| [`skills/`](skills/), [`prompts/`](prompts/), [`tests/`](tests/), [`.github/workflows/`](.github/workflows/) | Factory instructions, vendored skills, regression tests, CI, and release automation. |

The vendored Matt Pocock skills are MIT-licensed copies, not a live dependency. See [vendor provenance](skills/vendor/mattpocock/README.md) before updating them.

## Troubleshooting

- **Duplicate `factory_state`:** Run `pi list`. Keep only the intended global or project-local install and reload Pi.
- **Jev missing or review rejected:** Run `/factory doctor`, confirm Pi auth and role availability, and check the recorded reason. `wide` and `irreversible` cannot skip required judges.
- **Red test passed, found no tests, or was all skipped:** Target a test that executes the bug path. Fix the test command before consuming another attempt.
- **Repo changed since verification:** Re-run the targeted test and verification before review. Do not edit or hand-format source once evidence is recorded.
- **Browser evidence missing:** Use ego-browser to capture the actual acceptance flow. A plain `record_verify` cannot close explicitly UI work.
- **Integrity failure:** Inspect the repository and backups as the operator. Confirm `/factory reset` only if you intend to abandon the active state.

The tool guards and independent reviewer are **not** operating-system sandboxes. Local processes outside Pi can still change files. The signing key is local, and reviewed diffs can be sent to the configured model providers. Keep credentials out of reviewed trees. See [SECURITY.md](SECURITY.md).

## Upgrade and contribute

- **Pinned Git install:** Replace the old pin with the new tag in the same install scope, then `/reload` or restart Pi. Do not leave both copies registered.
- **Local checkout:** Pull the intended revision and reload Pi.
- **Release tarball:** Install the folder extracted from the new release, replacing the old registration.
- **Package development:** From a checkout run `npm ci`, `npm test`, `npm run typecheck`, and `npm pack --dry-run`. The npm tarball does not include this development test suite.

See [Quickstart](docs/QUICKSTART.md), [Changelog](CHANGELOG.md), [Release procedure](docs/RELEASING.md), [Live evidence](docs/EVIDENCE.md), [Audit #4 response](docs/AGY-AUDIT-4-RESPONSE.md), and [Contributing](CONTRIBUTING.md).
