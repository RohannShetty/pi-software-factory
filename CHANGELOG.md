# Changelog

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
