# pi-software-factory

A Pi package that adds a gated bug-fix loop to any repository:

> npm package: **`pi-software-factory-gated`**. The npm name
> `pi-software-factory` is owned by another publisher; the GitHub repository
> keeps the shorter name.

```
TRIAGE -> SPEC -> RED_TEST -> FIX -> VERIFY -> REVIEW -> RETRO -> DONE
```

The harness enforces the order. The agent cannot edit source before there is an
agreed definition of done, and cannot claim success without a passing test and,
for UI changes, browser evidence.

## Install

Git, pinned:

```bash
pi install git:github.com/RohannShetty/pi-software-factory@v0.5.1
```

The npm package is unpublished. Use the Git tag, a GitHub Release tarball
(extract it, then install the folder), or a local checkout.

Local checkout:

```bash
pi install D:/github_softwares/pi-software-factory
```

Or try one run without changing settings:

```bash
pi -e D:/github_softwares/pi-software-factory
```

Do not load the same package twice (for example a global git install and a
project-local install). Pi reports a `factory_state` tool conflict. Use one
channel per machine or per project.

Then, inside a repository:

```text
/factory fix cart total ignores quantity
```

## Commands

| Command | What it does |
|---|---|
| `/factory fix <description>` | Starts or resumes one bug-fix loop |
| `/factory init` | Creates a glossary, ADR, project context, and constraints file |
| `/factory status` | Shows stage, spec, evidence, next action |
| `/factory resume` | Continues the active ticket at its current stage |
| `/factory learn [rule]` | Asks a human to accept a rule or the latest retro proposal |
| `/factory replan` | Re-specs a BLOCKED ticket, preserving attempts |
| `/factory approve` | Human sign-off for an `irreversible` ticket at SPEC |
| `/factory setup` | Walkthrough: ego, Jev, role models |
| `/factory settings` | Edit project settings |
| `/factory roles` | Pick a model for each role |
| `/factory doctor` | Check package, state, ego, Jev, models, vendor |
| `/factory update [--apply]` | Check or update vendored skills |
| `/factory verify` | Run test and browser verification |
| `/factory reset` | Clears the current ticket |
| `/factory help` | Lists commands and gates |

## Gates

1. **SPEC** — acceptance criteria and a test command must exist.
2. **RED_TEST** — the test must fail before source edits are allowed.
3. **FIX** — source edits allowed; the test must pass to advance.
4. **VERIFY** — test evidence required; browser evidence required for UI changes.
5. **REVIEW** — `.factory/review.md` must contain `## Standards`, `## Spec`,
   `## Follow-ups`, and `Verdict: PASS`. Unchecked follow-ups become tickets in
   `.factory/tickets/`.
6. **RETRO** — `.factory/retro.md` must name the root cause and the prevention.

If FIX fails three times, the ticket moves to **BLOCKED**. Edits are locked and
`/factory replan` returns to SPEC with the attempt log and risk tier preserved.

Jev is used as a typed judge at the evidence and review gates. If Jev is not
configured or is unreachable, a `contained` ticket records `skipped` and falls
back to the deterministic checks. `wide` and `irreversible` tickets fail closed.

## Risk tiers

`factory_state set_spec` accepts `risk`:

| Risk | Extra gate |
|---|---|
| `contained` | Current gates |
| `wide` | Distinct full-suite `verifyCommand` + fresh-process independent review |
| `irreversible` | Human `/factory approve` at SPEC, then the wide gates; headless fails closed |

The independent reviewer runs `pi -p` in a fresh process with read-only tools.
It receives the spec, a bounded diff excerpt, and test evidence over stdin.
The gate requires a valid final verdict and rejects changed evidence.

## Jev profiles

The supported stack is **TypeSafe** and **OpenCode Go**. Both are read from
Pi's own auth store when no environment variable is set.

| Profile | Credential | Endpoint |
|---|---|---|
| TypeSafe (primary) | Pi auth `typesafe`, or `TYPESAFE_API_KEY` | `https://api.typesafe.ai/v1/systemone` |
| OpenCode Go (Jev from the subscription) | Pi auth `opencode-go`, or `OPENCODE_API_KEY` | `https://opencode.ai/inference/systemone/v1/systemone` |

Auto-detection tries TypeSafe first, then OpenCode Go. To pin one:

```bash
FACTORY_JEV_PROFILE=typesafe
FACTORY_JEV_MODEL=jev-latest
```

```bash
FACTORY_JEV_PROFILE=opencode-go
FACTORY_JEV_MODEL=jev-1.13-free
```

Only these two profiles are supported. `opencode-zen` is accepted only as a
legacy alias for `opencode-go`.

## Browser verification

The `factory-verify` skill drives [ego(lite)](https://lite.ego.app/) through the
`ego-browser` skill. The verifier opens the app in an ego Space, follows the
acceptance flow, and records a screenshot path plus console notes. The harness
does not handle passwords or OTPs.

`ego-browser` does not have to be on PATH. The package checks `EGO_BROWSER_PATH`
and the standard Windows install location
(`C:\Program Files\Citro Labs\ego lite\Application\*\ego-browser.exe`). Run
`/factory doctor` to see what it found.

## Settings

Project settings live in `.factory/config.json` and override package defaults:

```json
{
  "jev": { "profile": "typesafe", "model": "jev-latest", "enabled": true },
  "ego": { "requireForUiChanges": true },
  "limits": { "testTimeoutMs": 120000 },
  "roles": { "worker": "opencode-go/deepseek-v4.1-flash" }
}
```

Use `/factory settings` and `/factory roles` rather than editing by hand. Global
settings live at `~/.pi/agent/factory/config.json`.

## Matt Pocock skills

The package vendors Matt Pocock's upstream skills unmodified under
`skills/vendor/mattpocock/` (MIT, commit `fe3b143d813e0d9f0b22531e4e4c5f239745d643`).
`factory-fix` is a thin wrapper around `diagnosing-bugs`, `tdd`, `code-review`,
`retro`, and the `software-factory` vocabulary. See
`skills/vendor/mattpocock/README.md` for provenance.

Check for upstream changes:

```text
/factory update
```

Apply them:

```text
/factory update --apply
```

The update script clones upstream, copies the selected skill directories, and
rewrites `VENDORED.json` with the new commit. It does not touch your wrapper
skills.

## Package updates

How the package itself updates depends on how it was installed:

| Install | Update |
|---|---|
| Local path (`pi install D:/...`) | `git pull` in the package, then `/reload` |
| Git (`pi install git:github.com/you/repo@v1`) | `pi update --extensions` |
| Extracted release tarball | Extract and install the new release instead of loading both copies |

Vendored skills are copies, not a live dependency. They update only when you run
`/factory update --apply` and commit the result.

## Design

See [docs/DESIGN.md](docs/DESIGN.md) for the stage machine, service slots,
failure modes, and the revised roadmap. See [docs/AGY-AUDIT.md](docs/AGY-AUDIT.md)
for the independent AGY audit and [docs/ROADMAP.md](docs/ROADMAP.md) for our
response and revised sequence. See [docs/AUDIT.md](docs/AUDIT.md) for the
hardcore package audit. See [docs/EVIDENCE.md](docs/EVIDENCE.md) for live runs.
See [docs/SELF-REVIEW-0.4.0.md](docs/SELF-REVIEW-0.4.0.md) for the v0.4.0
self-review. See [docs/REFERENCES.md](docs/REFERENCES.md) for every upstream tool,
skill, package, and research link.

## State

State lives in `.factory/state.json` in the target repository. Evidence logs and
review/retro files live under `.factory/`. Terminal transitions append one
best-effort metrics row per plan to `.factory/metrics.jsonl`.

## Project docs

`/factory init` creates:

```text
GLOSSARY.md
docs/adr/0001-record-architecture-decisions.md
docs/factory/PROJECT.md
docs/factory/CONSTRAINTS.md
```

It is idempotent: existing files are kept. The kickoff reads them when present,
and the agent is told to run `/factory init` before inventing domain language.
Retro can propose a single-line rule; only `/factory learn` with interactive
confirmation adds it to the active constraints (max 30).

## Contributing and release

- [CONTRIBUTING.md](CONTRIBUTING.md)
- [SECURITY.md](SECURITY.md)
- [docs/RELEASING.md](docs/RELEASING.md)

## Limitations

- The edit gate covers Pi's `edit` and `write` tools. Shell commands can still
  write source files; read the diff before approving. `.factory/state.json` is
  the exception: direct writes are blocked and the file is HMAC-signed.
- For `contained` tickets, the worker still writes the review itself. `wide` and
  `irreversible` tickets add a fresh-process independent reviewer; `irreversible`
  also requires `/factory approve` in an interactive session.
- Jev gates are advisory for `contained` when no key is configured. `wide` and
  `irreversible` fail closed when Jev is unavailable.
- `/factory fix` needs an interactive or RPC session. Print mode exits before a
  follow-up turn can start.
- The vendored skills update only through `/factory update --apply`; they are not
  a live dependency.
- The HMAC key lives on the same machine as the agent. It prevents accidental
  edits and blind forgery, not a determined local process.
