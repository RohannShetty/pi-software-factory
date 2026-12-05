# Changelog

## [0.5.3] - 2026-12-05

Security/correctness hardening and the compact status card.

### Security

- Normalize Pi file-tool paths (`@`, `~/`, `file://`, Windows `/c/`, and
  `PI_CODING_AGENT_DIR`) before protected-path checks; guard `read` aliases and
  `grep`.
- Normalize shell spellings (dot segments, double slashes, globs, `~`, `file://`)
  before blocking harness state, config, and signing secrets.
- Omit sensitive tracked diffs from Jev/reviewer excerpts and stat summaries.
- Do not create a signing secret while merely reading state.

### Correctness

- Reject review/retro artifacts older than the current stage attempt; archive
  stale artifacts on new ticket and replan.
- Use `safeReadState` in the tool instead of throwing on corrupt state.
- Clear downstream verification/review/browser evidence on recovery and replan.
- Isolate test signing secrets from the real Pi home.

### UI

- Compact three/four-line themed status card with a narrow-width pipeline,
  reachable integrity card, transcript detail for `/factory status`, and no
  secondary widget clipping.
- Filter factory detail messages out of LLM context.

## [0.5.2] - 2026-12-03

Release hardening from AGY audits #3 and #4. The npm package remains unpublished;
use the Git tag, GitHub Release tarball, or a local checkout.

### Added

- `/factory learn` lets a human confirm a single-line retro proposal or a
  supplied rule. Normalized rules are deduplicated and capped at 30. `init`
  creates the ledger and `doctor` shows its active count.
- Stage-aware resume, signed Git fingerprints for evidence, and a best-effort
  terminal metrics ledger for `DONE` and `BLOCKED`.
- Locked dev dependencies, strict extension typecheck, and self-contained test
  fixtures. CI runs on Node 22, 24, and 26; release upload waits for that matrix.
- A README operator manual with install and upgrade paths, settings, roles,
  modules, each command, and troubleshooting.

### Changed

- Real verification and review rejections reopen `FIX` with bounded per-plan
  recovery. Malformed artifacts can be corrected without wiping green evidence.
- Required independent reviews run in a fresh, read-only Pi process with stdin,
  a strict final verdict, bounded untracked excerpts, and a post-review diff
  check. Reviewer model identity and same-model warnings are recorded.
- Supported Jev profiles are **TypeSafe** and **OpenCode Go**, using Pi auth or
  environment fallbacks. `opencode-zen` is a legacy alias. Browser probability
  and review confidence are recorded separately. Optional judges skip only
  when allowed by the risk tier.
- Retros now propose rules instead of silently modifying standing instructions.

### Fixed

- Agent-callable reset, risk downgrade across replan, stale or tampered approval,
  and signing of corrupted state through mutating commands. Irreversible approval
  shows and binds the current plan and spec.
- Node 26 zero-test output, all-skipped and false-red runs, and known eval-only,
  list-only, and masked test commands. Invalid runs cannot count as green and
  consume a bounded budget. `frontend/` and `web/` trigger UI checks.
- Disabled or insufficient judges that could pass required gates, skipped
  reviews shown as PASS, and reviewer launch through extensionless POSIX npm
  symlinks. Isolated Pi auth no longer falls back to the user's default directory.
- Git evidence errors mistaken for empty diffs, changes to pre-existing dirty
  files, verification-to-retro drift, and Git repos without an initial commit.
- Windows `git.js` command shadowing, unbounded Git argument lists, shell
  interpolation of vendor paths, and atomic state/config retry and cleanup.
- Protection for the resolved signing-secret path and harness-owned files on
  both Bash and PowerShell. These controls remain trusted-local guardrails.

See [release evidence](docs/EVIDENCE.md) and the
[independent audit disposition](docs/AGY-AUDIT-4-RESPONSE.md).

## [0.5.1] - 2026-12-03

- Validate `verifyCommand` with the same masked-success/zero-test guard as
  `testCommand`.
- Type-cast review/retro verdicts after the split so the modules are closer to a
  clean `tsc` pass.
- Release workflow is idempotent when the GitHub Release already exists, and no
  longer hides an npm publish failure.

## [0.5.0] - 2026-12-03

Risk tiers, an independent reviewer, decomposition, and the capped learning edge.

- `extensions/factory/index.ts` is now a 161-line wiring layer. The tool logic
  lives in `state-tool.ts`, command/approval logic in `actions.ts`, TUI in
  `ui.ts`; shell, Jev gates, and independent review live under `lib/`.
- `set_spec` accepts `risk: contained | wide | irreversible`.
  - `contained`: existing gates.
  - `wide`: requires a distinct full-suite `verifyCommand` and a fresh-process
    independent review before REVIEW passes.
  - `irreversible`: requires `/factory approve` at SPEC; headless sessions fail
    closed. There is no agent-callable approval action.
- Independent review spawns a fresh `pi -p` process with the scrubbed ticket,
  acceptance criteria, diff, and worker review. The parent model cannot approve
  its own work by switching models in-session.
- Jev answers now record `confidence`; an optional `gateOnLowConfidence` floor
  can fail closed. Off by default.
- `record_retro` accepts one optional `constraint` (max 160 chars), deduped and
  capped at 30 rules in `docs/factory/CONSTRAINTS.md`.
- `summary` and the agent context show risk, approval state, independent review,
  and the verify command.

## [0.4.1] - 2026-12-02

Critical correctness patch from AGY audit #2.

- `/factory replan` now uses `planVersion`; attempts are scoped per plan, the
  baseline `baseSha` is immutable, and a new plan starts with a clean attempt
  count.
- `record_browser` now runs the same `changedFiles`, `testTampering`, and
  `verifyCommand` checks as `record_verify`.
- `jevGate` rejects missing/invalid choices and no longer treats an empty
  `answers` object as success. Follow-up tickets are created only after the gate
  passes.
- `lib/git.js`: `--no-renames`, `--relative`, staged fallback when `HEAD` is
  unborn, untracked test scanning, rename/copy parsing.
- Test-output guard covers pytest 2/4, unittest 0, Mocha 0 passing, RSpec 0
  examples, Jest 0 total, Deno no modules, all-skipped runs, and more masked
  commands.
- `envFailures` cap (3) so timeouts/missing binaries cannot loop forever;
  `run_test` no longer accepts a per-call timeout override.
- `factory_state.action` uses a plain string enum schema for Gemini/strict
  providers.
- DONE tickets no longer inject context; state/config writes use unique temp
  files and rename; HMAC secret path is blocked in bash.

## [0.4.0] - 2026-12-01

- Retry cap: `limits.maxFixAttempts` now counts failed FIX runs, adds a
  `BLOCKED` stage, preserves `evidence.fixAttempts`, and supports
  `/factory replan` back to SPEC.
- Zero-test/false-red guard: `pytest` exit 5, `node --test` 0 tests, Jest/Vitest,
  Go, and Cargo zero-test output are rejected in RED_TEST, FIX, and VERIFY.
- Baseline diff: `set_spec` captures `baseSha` and baseline dirty files;
  `record_verify` uses a real diff, so committed UI changes still require
  browser evidence. Test skips and deletions are rejected.
- Jev review gate now receives the review text and a bounded diff, and fails
  closed for non-contained tickets.
- Expanded `validateTestCommand` to reject `--passWithNoTests`, `exit 0`, and
  `process.exit(0)` no-ops.

## [0.3.4] - 2026-12-01

- `set_spec` and `run_test` accept `timeoutMs` (5s–30min), and the ticket
  timeout is stored in state. The full DocHarvest suite at 222s is no longer
  killed by the old 120s default.
- Default `limits.testTimeoutMs` raised from 120s to 300s.
- `testCommand` is now documented as the fast targeted test; `verifyCommand` is
  the full suite.
- `/factory init` tells the agent to use a targeted docs test plus the full suite
  as verification.

## [0.3.3] - 2026-12-01

- `/factory init` now starts a real grilling session and fills the docs; it no
  longer stops after writing placeholder templates.
- Test-command detection covers `pyproject.toml` + `uv.lock` (`uv run pytest`),
  pytest/tox, Go, Rust, Deno, Composer, and Makefile.
- UI detection includes `frontend/` and `web/`, and `PROJECT.md` lists them.
- The kickoff and `factory-fix` skill tell the agent to use `read`/`ls`/`rg`/`find`
  instead of bash coreutils that may be missing.

## [0.3.2] - 2026-12-01

- npm package name changed to `pi-software-factory-gated` because
  `pi-software-factory` is owned by another publisher on npm. The GitHub
  repository keeps the `pi-software-factory` name.

## [0.3.1] - 2026-12-01

- Release workflow no longer blocks the GitHub Release when the npm token is
  missing or lacks publish permission. A failed npm publish leaves the GitHub
  Release and tarball available.

## [0.3.0] - 2026-12-01

### Added

- `/factory init` creates `GLOSSARY.md`, an ADR, and
  `docs/factory/PROJECT.md` without overwriting user edits.
- `/factory resume` continues an active ticket.
- `/factory fix` resumes an empty TRIAGE ticket instead of creating an orphan
  when a model fails.
- Review follow-ups: every `- [ ]` item in `## Follow-ups` becomes a ticket under
  `.factory/tickets/`.
- UI detection: if the diff touches HTML/CSS/UI files, the non-UI verify path is
  refused and browser evidence is required.
- `docs/AUDIT.md`, `CONTRIBUTING.md`, `SECURITY.md`, `docs/RELEASING.md`,
  GitHub CI and release workflows.
- Package metadata: repository, homepage, bugs, publish config.

### Changed

- Review gate now requires `## Follow-ups` (`None` or `- [ ] ...`).
- `/factory doctor` reports glossary/ADR/project context status.
- Version bumped to `0.3.0`.

## [0.2.0] - 2026-12-01

### Added

- `/factory setup` walkthrough for ego, Jev, and role models.
- `/factory settings` project settings menu: Jev profile/model/gate, ego
  requirement, test timeout, role models, show config, reset.
- `/factory roles` model picker backed by the session model registry.
- `/factory doctor` checks package, state, ego, Jev, role models, and vendored
  skills.
- `/factory update [--apply]` checks or updates the vendored Matt Pocock skills.
- Project config at `.factory/config.json`, layered over package and global
  config.
- `VENDORED.json` provenance file and `scripts/update-vendor.mjs`.
- Structured review gate: `## Standards`, `## Spec`, `Verdict: PASS|FAIL`.
- Structured retro gate: root cause and prevention required.
- Screenshot validation by magic bytes and minimum size.

### Fixed

- `FACTORY_JEV_PROFILE` is no longer shadowed by the `auto` default.
- `ego-browser` is found in standard Windows install locations even when it is
  not on PATH.
- Unreadable or tampered state no longer crashes session start or edit gating.
- Review and retro artifacts can no longer pass with a one-line placeholder.
- A text file renamed to `.png` is no longer accepted as browser evidence.

## [0.1.0] - 2026-12-01

- Initial gated bug-fix loop: spec, red test, fix, verify, review, retro.
- HMAC-signed state, direct-write blocking, Jev adapter, ego prompt, vendored
  Matt Pocock skills.
