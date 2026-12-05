# Next plan — post-v0.5.2 review and release discipline

Status snapshot: **v0.5.3 is the active release candidate.** The v0.5.2 tag
remains frozen. Audit #6 is the remaining gate; v0.6 remains on hold until the
metrics gate is met. See [ROADMAP.md](ROADMAP.md) for the current state.

Verify the current state before acting; do not trust this snapshot blindly.

## Rules

1. **Do not move, delete, or re-tag `v0.5.2`.** Fixes go into the next tag.
2. **Do not publish to npm.** Git tag/tarball is the supported channel.
3. **Do not edit code while the independent audit is reading.** Wait for its
   verdict.
4. **Do not call a focused recheck a full audit.** Audit #4 ended with a focused
   high-blocker recheck, not a fresh full audit.
5. **Do not start v0.6 fan-out** until the metrics gate below is met.
6. Every closure needs a command, test, or live proof. “Looks right” is not
   evidence.

## P0 — reconcile the release record (complete)

[PR #1](https://github.com/RohannShetty/pi-software-factory/pull/1) merged on
2026-12-05 at `1028668`. [Hosted PR CI](https://github.com/RohannShetty/pi-software-factory/actions/runs/47510636295)
passed on Node 22, 24, and 26 at PR head `492382a`.
[Hosted main CI](https://github.com/RohannShetty/pi-software-factory/actions/runs/47511983440)
passed on the merge commit. The [release evidence](EVIDENCE.md#15-released-v052)
records the frozen tag, release asset, and clean public Git-tag install.

## P0 — full independent audit of v0.5.2 (complete)

Audit #5 returned **PASS** for the released `v0.5.2` tag, not `main`. It ran
sandboxed and read-only against the tagged source and release asset. The
[audit result and dispositions](AGY-AUDIT-5-RESPONSE.md) record the exact commit,
asset checksum, six coverage areas, and all seven findings. Audit #4's final
PASS remains a focused launcher recheck, not a full audit.

## P1 — v0.5.3 decisions from the audit

These are accepted limitations from v0.5.2. Decide each; do not silently ignore
them.

- [ ] File/shell guards are trusted-local, not an OS sandbox.
  - Decide whether v0.5.3 adds secret scanning or documentation only.
- [ ] Jev receives browser metadata, not pixels.
  - Decide whether screenshots must go to a vision model.
- [ ] Opaque scripts and incomplete test reporters remain outside deterministic
  validation.
- [ ] Windows `EPERM`/`EBUSY` contention was not forced live.
- [ ] Metrics append is best-effort.
- [ ] Large Git failures reject the gate rather than looking like an empty diff.
- [ ] Strict typecheck covers extension/JS boundaries, not full `checkJs`.
- [ ] The long action handler remains a maintainability task.
- [ ] Single-model review is warned, not blocked.
- [ ] Verify monorepo/submodule scope and tamper edge cases.
- [ ] Verify the final docs’ typecheck and skill text claims are true.

Audit #5 found no critical or high blocker. v0.5.3 is optional and must pass
the same CI and public-install gates if released.

## P1 — v0.6 metrics gate

Do not start v0.6 because the roadmap says so.

- [ ] Collect more real ticket metrics.
- [ ] Define the threshold before building fan-out:
  - number of tickets sampled;
  - median wall time;
  - retry count;
  - review-defect rate;
  - human intervention count;
  - whether exploration is actually the bottleneck.
- [ ] If the threshold is not met, stay on the single loop.
- [ ] If met, build **read-only** scout/researcher fan-out only:
  - no parallel writers;
  - no worktrees;
  - no merge node;
  - measure wall time and defect rate.

## P2 — distribution checks

- [ ] Test the GitHub **tarball** install, not only the Git tag.
- [ ] Verify one package registration in a clean Pi agent directory.
  - A global and project-local copy can register `factory_state` twice.
- [ ] Re-verify the public tag install after the full audit.
- [ ] Record the release asset checksum.
- [ ] Confirm npm is marked unavailable everywhere.
- [ ] Make the global install’s tracked version intentional (tag or `main`).

## Remaining order

1. Decide whether to cut v0.5.3; require CI, audit, and public install if released.
2. Collect metrics.
3. Decide v0.6.
4. Build read-only fan-out only if metrics justify it.

## Done criteria

- v0.5.2 tag, release, and public install match.
- Docs no longer claim v0.5.1 is the current unreleased state.
- Full audit #5 has a written verdict and disposition.
- Any fix is in a new tag, never in `v0.5.2`.
- v0.6 has a metrics-backed go/no-go decision.
