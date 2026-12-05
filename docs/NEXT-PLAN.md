# Next plan — post-v0.5.2 review and release discipline

Status snapshot: **v0.5.2 is released and frozen.** The code needed for this plan
is already on `main`. The remaining work is release-record cleanup, a full
independent audit of the released artifact, then a deliberate v0.5.3/v0.6
decision.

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

## P0 — reconcile the release record

The release is real, but these docs still describe the pre-release state.

- [ ] **`docs/ROADMAP.md`**
  - Replace “v0.5.1 is audited but not release-ready” with the v0.5.2 released
    state.
  - Remove the stale “`tsc --noEmit` pending” line; it now passes.
  - Re-check the “skill text” item; `factory-fix` and `factory-review` already
    describe the independent reviewer.
  - Point the next work at this plan, not at v0.5.2a/b.
- [ ] **`docs/V0.5.2-CURRENT-DELTA.md`**
  - It still says “Nothing has been tagged or released” and “hosted CI pending.”
  - Mark Phase 0 and Phase 6 complete with the tag, CI, and public-install proof.
- [ ] **`docs/EVIDENCE.md`**
  - The `b70e097` section says 99 tests; the final release is 100.
  - Label 99 as the pre-release candidate count, or add the final 100 result.
- [ ] **`docs/AGY-AUDIT-4-RESPONSE.md`**
  - Its closing line says final checks “still precede tagging.” They are now
    done.
  - Add a short **post-release verification** note. Do not rewrite the audit
    history.
- [ ] **`docs/AGY-AUDIT-3.md` and `docs/AGY-AUDIT-3-RESPONSE.md`**
  - These say “v0.5.1 not release-ready.” Add **“Superseded by v0.5.2”** at the
    top.
- [ ] **`CHANGELOG.md`**
  - Remove or populate the empty `[Unreleased]` section.
- [ ] Commit and push the docs.
  - Run the docs-only CI check.
  - No new release tag is needed for documentation.

**Done when:** a reader on GitHub can tell that v0.5.2 is released and that this
plan is the next action.

## P0 — full independent audit of v0.5.2

Audit #4 was not a clean full pass: broad runs timed out, and the final PASS was
scoped to the high launcher finding. The next gate is a full audit of the
**released tag**, not `main` and not a focused recheck.

- [ ] Write `docs/AGY-AUDIT-BRIEF-5.md` for the public `v0.5.2` tag.
- [ ] Record the tag commit and release-asset checksum.
- [ ] Use `agy` with the maximum reasoning model available on the host.
  Discover the current model and agent names; do not hardcode a name that the
  installed CLI does not expose.
- [ ] Run it sandboxed and read-only against the tag/tarball.
- [ ] Ask it to falsify:
  - the release claim and public install;
  - the CI/typecheck result;
  - every gate bypass and recovery path;
  - the accepted limitations;
  - the docs’ release state.
- [ ] Require file/line references and a reproducible mechanism for every
  finding.
- [ ] Disposition every finding: fixed in v0.5.3, accepted in writing, or
  rejected with a reason.

**Done when:** full audit #5 returns `PASS`, or every critical/high finding is
fixed in a new tag or explicitly accepted with a reason. `v0.5.2` remains
immutable either way.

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

If the full audit finds no code blocker, v0.5.3 is optional. If it finds one,
v0.5.3 is the fix release and must pass the same CI and public-install gates.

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

## Order

1. Reconcile docs.
2. Freeze v0.5.2 and write the audit brief.
3. Run full AGY audit #5 read-only.
4. Disposition findings.
5. Fix v0.5.3 if needed; CI + audit + public install.
6. Collect metrics.
7. Decide v0.6.
8. Build read-only fan-out only if metrics justify it.

## Done criteria

- v0.5.2 tag, release, and public install match.
- Docs no longer claim v0.5.1 is the current unreleased state.
- Full audit #5 has a written verdict and disposition.
- Any fix is in a new tag, never in `v0.5.2`.
- v0.6 has a metrics-backed go/no-go decision.

## Start prompt for Pi

```text
Read docs/NEXT-PLAN.md and execute it from P0. Verify the current tag/CI state
instead of trusting the snapshot. Reconcile the stale release docs first, then
write the audit brief for the released v0.5.2 tag and run a full independent AGY
audit read-only. Do not move v0.5.2, do not publish to npm, and do not start v0.6
until the metrics gate is met.
```
