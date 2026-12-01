# pi-software-factory

A Pi package that adds a gated bug-fix loop to any repository:

```
TRIAGE -> SPEC -> RED_TEST -> FIX -> VERIFY -> REVIEW -> RETRO -> DONE
```

The harness enforces the order. The agent cannot edit source before there is an
agreed definition of done, and cannot claim success without a passing test and,
for UI changes, browser evidence.

## Install

```bash
pi install ./pi-software-factory
```

Or try it for one run:

```bash
pi -e ./pi-software-factory
```

Then, inside a repository:

```text
/factory fix cart total ignores quantity
```

## Commands

| Command | What it does |
|---|---|
| `/factory fix <description>` | Starts one bug-fix loop |
| `/factory status` | Shows stage, spec, evidence, next action |
| `/factory reset` | Clears the current ticket |
| `/factory help` | Lists commands and gates |

## Gates

1. **SPEC** — acceptance criteria and a test command must exist.
2. **RED_TEST** — the test must fail before source edits are allowed.
3. **FIX** — source edits allowed; the test must pass to advance.
4. **VERIFY** — test evidence required; browser evidence required for UI changes.
5. **REVIEW** — an independent review file must exist and have no blocking findings.
6. **RETRO** — a retro file must exist.

Jev is used as a typed judge at the evidence and review gates. If Jev is not
configured or is unreachable, the gate records `skipped` and falls back to the
deterministic checks. It never silently passes.

## Jev profiles

Set one API key and the client auto-detects the provider:

| Profile | Key | Endpoint |
|---|---|---|
| TypeSafe | `TYPESAFE_API_KEY` | `https://api.typesafe.ai/v1/systemone` |
| OpenCode Zen | `OPENCODE_ZEN_API_KEY` | `https://opencode.ai/inference/systemone/v1/systemone` |
| OpenRouter | `OPENROUTER_API_KEY` | `https://openrouter.ai/api/v1/systemone` |
| Vercel AI Gateway | `AI_GATEWAY_API_KEY` | `https://ai-gateway.vercel.sh/v1/systemone` |

Override with `factory.config.json` or environment:

```bash
FACTORY_JEV_PROFILE=opencode-zen
FACTORY_JEV_MODEL=jev-1.13-free
```

## Browser verification

The `factory-verify` skill drives [ego(lite)](https://lite.ego.app/) through the
`ego-browser` skill. The verifier opens the app in an ego Space, follows the
acceptance flow, and records a screenshot path plus console notes. The harness
does not handle passwords or OTPs.

## Matt Pocock skills

The package vendors Matt Pocock's upstream skills unmodified under
`skills/vendor/mattpocock/` (MIT, commit `fe3b143d813e0d9f0b22531e4e4c5f239745d643`).
`factory-fix` is a thin wrapper around `diagnosing-bugs`, `tdd`, `code-review`,
`retro`, and the `software-factory` vocabulary. See
`skills/vendor/mattpocock/README.md` for provenance and the update procedure.

## Design

See [docs/DESIGN.md](docs/DESIGN.md) for the stage machine, service slots,
failure modes, and v0.2 candidates. See [docs/EVIDENCE.md](docs/EVIDENCE.md) for
the live run that reached DONE and the bypass it exposed.

## State

State lives in `.factory/state.json` in the target repository. Evidence logs and
review/retro files live under `.factory/`.

## Limitations in v0.1

- The edit gate covers Pi's `edit` and `write` tools. Shell commands can still
  write source files; read the diff before approving. `.factory/state.json` is
  the exception: direct writes are blocked and the file is HMAC-signed.
- The reviewer is a separate agent run, not an automatic child process. The
  harness requires the review artifact but does not spawn the reviewer itself.
- Jev gates are advisory when no key is configured.
- `/factory fix` needs an interactive or RPC session. Print mode exits before a
  follow-up turn can start.
