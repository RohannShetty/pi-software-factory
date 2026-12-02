# AGY audit brief #3 — v0.5.1 state and next release

You are an independent architecture, code-quality, and process auditor. Read this
brief, then read the repository. Do your own live-web research. Do not trust this
brief where the code or the web disagrees.

## Project

- Repository: `D:/github_softwares/pi-software-factory`
- Public URL: https://github.com/RohannShetty/pi-software-factory
- Current release: `v0.5.1` (2026-12-03)
- Host: Pi `1.7.0` coding agent on Windows 11, Node 26, git-bash/MSYS shell
- Purpose: a gated, single-ticket software-factory loop packaged as a Pi package:
  SPEC -> RED_TEST -> FIX -> VERIFY -> REVIEW -> RETRO -> DONE, with typed Jev
  gates, ego browser evidence, a fresh-process independent reviewer, and a
  capped learning edge.

## What exists now

- `extensions/factory/index.ts` is a 161-line wiring layer. The split modules:
  `extensions/factory/{actions,state-tool,ui}.ts`, and
  `lib/{shell,jev-gates,review,state,gates,git,config,prompt,init,jev,ego}.js`.
- `lib/state.js`: HMAC-signed state, unique-temp atomic writes, `planVersion`,
  `fixAttempts`, `envFailures`, `humanApprovals`, `risk`.
- `lib/gates.js`: edit/write policy, test-command validation, zero-test/command
  error detection, browser and review/retro artifact validation.
- `lib/git.js`: baseline diff, untracked files, rename handling, test tamper
  detection.
- `lib/jev-gates.js`: one atomic typed Jev question per gate; records choice and
  confidence; optional low-confidence floor.
- `lib/review.js`: independent reviewer as a fresh `pi -p` subprocess using
  `process.execPath` + `process.argv[1]`, `--no-mcp --no-extensions
  --no-session --tools read,bash`.
- Risk tiers: `contained` (current gates), `wide` (distinct full-suite verify +
  independent review), `irreversible` (human `/factory approve` at SPEC;
  headless fails closed; no agent-callable approval).
- `record_retro` accepts one optional `constraint`, deduped and capped at 30
  rules in `docs/factory/CONSTRAINTS.md` (auto-appended).
- Tests: 45/45 passing (`npm test`, node:test + jiti host load).
- Live proof: a contained sandbox ticket reached `DONE` in 60.6s with signed
  state; the independent reviewer smoke test returned PASS JSON.
- Release: v0.5.1 GitHub Release with tarball; CI/release green. npm publishing
  is intentionally removed from the tag workflow because the package name /
  publish rights are unresolved.

## Known failures and fixes

1. v0.4.0 `replan` immediately re-blocked; `record_browser` skipped tamper/verify;
   Jev null choice passed. Fixed in v0.4.1 with `planVersion`, uniform verify,
   strict answer validation, follow-ups after the gate.
2. v0.4.0 `index.ts` was 1,093 lines. Fixed in v0.5.0 by decomposition.
3. v0.5.0 risk/independent/learning edge added; v0.5.1 added `verifyCommand`
   validation and made the release workflow idempotent.

## My self-review hypotheses (try to falsify these)

These are suspected but not yet fixed. Do not assume they are the only findings.

1. **`jevGate` disabled bypass**: when `config.jev.enabled === false` or
   `FACTORY_JEV_DISABLED=1`, `jevGate` returns `ok:true, skipped:true` before
   checking `state.spec.risk`. A `wide`/`irreversible` ticket could pass the
   review/browser gate with the judge intentionally off, contrary to the
   fail-closed rule.
2. **Independent reviewer disabled bypass**: `FACTORY_INDEPENDENT_DISABLED=1`
   makes `independentReview` return `ok:true, skipped:true`; `record_review`
   treats that as success even for `wide`/`irreversible`.
3. **Zero-test loop in FIX**: in `run_test`, `analysis.zeroTests` in FIX writes
   `greenTest` and returns, but does not count an `envFailure` or fix attempt.
   Repeated zero-test runs are unbounded.
4. **Zero-test loop in RED_TEST**: a zero-test or passing red run returns without
   counting an attempt; an agent can loop forever.
5. **Learning edge is write-only**: `buildKickoffPrompt` / `buildContextMessage`
   do not read `docs/factory/CONSTRAINTS.md`; `/factory init` does not create it;
   doctor does not report it. The rule file exists but does not change the next
   ticket.
6. **Learning edge is worker-controlled**: `record_retro` auto-appends a
   worker-supplied `constraint` without reviewer or human confirmation, against
   AGY audit #2's M3 recommendation.
7. **Reviewer JSON parser is fragile**: `extractJson` takes the first `{` to the
   last `}` in stdout; tool output or a diff containing braces can corrupt the
   parse. A unique sentinel or a strict final-line parser would be safer.
8. **`--tools read,bash` lets the reviewer run shell**: the independent reviewer
   is meant to be read-only. Bash can mutate the repo or read secrets; the
   `--no-extensions` flag does not remove bash. Verify whether `read` alone is
   enough for the review prompt (the prompt already carries the diff).
9. **Reviewer can be the same model as the worker**: independence is process
   separation, not model separation. `roles.reviewer` defaults to a different
   model but is not enforced. Is that enough, or should `wide`/`irreversible`
   require `reviewer !== worker/session model`?
10. **Approval scope**: `/factory approve` is the only human approval path and it
    is command-only. Is the evidence durable enough (who, when, what spec), and
    can an agent trigger the command through `sendUserMessage` or RPC in a way
    that spoofs a human?
11. **Workflow / distribution**: npm is still unpublished; install-from-tag has
    not been re-run from a clean machine; package `peerDependencies` and the Pi
    manifest need an independent check.
12. **Type safety**: no `tsc --noEmit` gate; LSP errors are currently ignored
    because the host modules are not installed in the package.

## The plan under audit (candidate next releases)

### v0.5.2 — close the bypasses and finish the learning edge

1. Make disabled/unavailable Jev and independent review fail closed for
   `wide`/`irreversible`; keep `contained` advisory.
2. Cap zero-test and invalid red runs with an environment-failure budget.
3. Read `CONSTRAINTS.md` in the kickoff/context; create it in `/factory init`;
   show it in doctor.
4. Make constraints human-confirmed: `/factory learn <rule>` (interactive
   confirmation), or reviewer-confirmed; stop auto-appending from
   `record_retro` alone.
5. Harden the reviewer protocol: unique JSON sentinel, stricter parser, read-only
   tools if feasible.
6. Add a compile-time check or a documented reason it cannot run on the host.

### v0.6.0 — read-only scout fan-out, only after metrics

- Parallel read-only `scout`/`researcher` subprocesses (`--tools read,grep,find,ls`)
  for exploration.
- No parallel writers, no worktrees, no merge node.
- Gate on measured wall time and review-defect rate from v0.5.x.

### v0.7.0 — only if metrics demand it

- Parallel writers or worktrees, with isolated state and a deterministic merge
  node. Do not build this speculatively.

## Sources and claims to check

- https://docs.typesafe.ai/introduction — typed state + atomic questions, no
  generated text; confidence per answer.
- https://typesafe.ai/blog/jev-1-14 — model limits and behavior.
- https://github.com/mattpocock/skills — vendored procedures at commit
  `fe3b143d813e0d9f0b22531e4e4c5f239745d643`.
- https://github.com/earendil-works/pi/tree/main/packages/coding-agent — Pi
  extension/package API, `pi -p` behavior, tools.
- https://pi.dev/packages — package format and peer dependencies.
- `docs/AGY-AUDIT.md` and `docs/AGY-AUDIT-2.md` — prior audits and accepted
  findings.
- `docs/ROADMAP.md` — the current response and roadmap.

## What I need from you

1. Verdict: is v0.5.1 correct, overbuilt, or underbuilt? Is the next-release plan
   right?
2. Findings by severity with **file/line references** and a reproducible
   mechanism. Separate confirmed bugs from hypotheses.
3. Keep/drop/defer per plan item.
4. Concrete code-level changes, not slogans.
5. Independent live-web research with citations where it changes the answer.
6. A smaller first slice if the plan is too large.
7. Risks specific to Pi packages, Windows, Node 26, and this gate design.

Do not modify any files. Return a markdown audit.
