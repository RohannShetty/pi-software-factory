# Changelog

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
