# AGY audit #4 — findings and disposition

## Initial verdict: FAIL

AGY 1.5.23, `gemini-4-hydrogen-xhigh`,
`thermo-nuclear-code-quality-review-subagent`, sandbox and read-only plan mode.
The first broad request timed out after 600 seconds with no output. A focused
retry exited 0, returned `Verdict: FAIL`, and identified one high blocker.
No release action followed that verdict.

## Disposition

- **High — extensionless POSIX launcher.** Accepted and fixed. The reviewer
  resolves the actual host launcher path instead of rejecting an extensionless
  argv entry. The new test fails on the old launcher logic and succeeds with a
  Node launcher and a real npm-style symlink on POSIX. Windows exercises the
  extensionless path without requiring symlink privileges.
- **Medium — start before tamper check.** Accepted and fixed. The integrity
  check now runs before `start`; the regression verifies that corrupt terminal
  state is not overwritten. Mutating commands and the signer also reject
  tampered state.
- **Medium — Git evidence drift.** Accepted and fixed. Verification binds the
  current Git fingerprint. Review checks it before and after judges; retro
  checks it again. A real drift clears green and goes back to FIX or BLOCKED
  under the existing budget. Regression fixtures cover both REVIEW and RETRO.
- **Medium — pre-existing dirty files.** Accepted and fixed. New specs record
  fingerprints for initial dirty paths, and only byte/mode-equivalent baseline
  files are excluded. The regression edits the same previously dirty path.
- **Medium — unborn Git HEAD.** Accepted and fixed. Unborn repositories use
  staged and unstaged diffs instead of naming a non-existent HEAD. Tamper
  detection uses that same unified view. The new fixture verifies staged code
  is present in a bounded review excerpt.
- **Medium — explicit browser requirement.** Accepted and fixed. An explicit
  UI spec still requires browser evidence when automatic escalation is turned
  off. The regression keeps the stage in VERIFY and requests `record_browser`.
- **Medium — canonical commands and approval display.** Accepted and fixed.
  The gate compares and stores validated command strings. Confirmation shows
  the actual commands, risk, and UI flag, and refuses state changed during the
  dialog. The regression rejects a whitespace-only difference.
- **Low — limits and reporters.** Invalid retry limits fall back to finite
  values; empty follow-ups, the reported Go no-tests warning, compile-only Cargo
  and common interpreter flags have regression coverage or checks. Git status
  now uses the current subdirectory prefix; bare `/factory` resolves to status.
- **Workflow.** Release waits for the shared Node matrix and verifies the tag
  matches the package version. The documented sequence requires hosted CI on
  the exact commit before tagging. The public tag install is post-release.

## Accepted limitations

- File/shell guards are trusted-local controls, not an OS sandbox. A diff brief
  can contain sensitive text embedded in ordinary source. Keep credentials out
  of reviewed trees; do not treat filename filtering as secret scanning.
- Jev gets browser evidence metadata, not pixels. The operator/worker verifies
  the screenshot with the browser; the harness performs structural checks and
  a typed judgment on the submitted evidence.
- Opaque scripts and incomplete reporters remain outside deterministic test
  output validation. Multi-model judgment has an explicit single-model fallback.
- Windows atomic cleanup is tested, but live EPERM/EBUSY contention has not been
  forced. Metrics append is best effort. Large Git failures reject a gate rather
  than being mistaken for an empty diff.
- Strict typecheck covers the extension and JS boundaries, not full `checkJs`.
  The long action handler remains a separate maintainability task; no behavior
  was waived for it. The Phase 6 matrix proof covers Windows and hosted CI covers
  Ubuntu; do not infer one from the other.

## Known evidence

The targeted regressed suites first reported 36/42 passing (six expected
failures), then the reporter/format tests separately reported 14/17 passing
(three expected failures). After fixes: `npm test` 99 pass, 0 fail, 0 skipped;
`npm run typecheck`, `npm pack --dry-run`, and `git diff HEAD --check` exit 0.
These test results are not the independent verdict.

## Independent high-blocker recheck: PASS

A broad follow-up timed out after 530 seconds with no verdict. A focused
follow-up using the same AGY 1.5.23 model, agent, sandbox and read-only plan
mode exited 0 with `Verdict: PASS`. It inspected `lib/review.js` and the
POSIX symlink/Windows extensionless launcher test in `tests/judges.test.js`.
It confirmed the high finding is closed, missing or broken paths fail closed,
and no critical/high blocker was introduced by launcher resolution. The
follow-up was scoped to the original high finding, not a fresh full audit.
All other initial findings are fixed or scoped as above.

The audit gate has no open critical/high findings. Final clean checkout, live
loop, isolated install, and hosted CI checks still precede tagging.

## Post-release verification

The historical pre-tag checks above are complete. `v0.5.2` was released at
`2feb30d5e71a20f29c7d7228ffc5163396699c9f`. Hosted CI, the Release workflow,
and an isolated public Git-tag install passed; see [release evidence](EVIDENCE.md#15-released-v052).
Audit #4's PASS remains a focused high-blocker recheck. The full audit of the
tag is tracked in [NEXT-PLAN.md](NEXT-PLAN.md).
