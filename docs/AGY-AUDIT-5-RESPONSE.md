# AGY audit #5 — v0.5.2 verdict and dispositions

**Verdict: PASS.** The independent AGY audit found no critical or high blockers. It reported seven findings below. PASS is not a claim that the factory is an OS sandbox, that the findings are fixed, or that runtime checks were repeated by the auditor.

## Audit record

- Brief: [AGY-AUDIT-BRIEF-5.md](AGY-AUDIT-BRIEF-5.md). Audited tag commit: `2feb30d5e71a20f29c7d7228ffc5163396699c9f`. Annotated tag object: `09e8acb3da684516ffc601739067c886cb097a5f`.
- Uploaded asset `pi-software-factory-gated-0.5.2.tgz` (ID `826766266`), SHA-256 `3ae18c21b47b2a37177cfb13472f9387cb56a227115c114d73771794c0bdac70`. Post-audit `git ls-remote` and the GitHub asset API returned the same tag and digest.
- AGY 1.5.25, `gemini-4-hydrogen-xhigh` (highest advertised variant), `thermo-nuclear-code-quality-review-subagent`, `--sandbox --mode plan`. The first compliant full turn timed out without a verdict. Resuming that same audit conversation returned `SUCCESS` and the full report, not a focused recheck. The runner verified 253/253 input files unchanged after both turns.
- The original report is retained locally; its SHA-256 is `67abc7943f4e814e1089ee9b75a705bf10861fc5f9a470d5cac24592aa1a1e5f`. This page records the verdict and release dispositions, not the raw agent transcript.

## Coverage and evidence limits

1. **Release and distribution:** AGY checked live public tag, tree, GitHub release and workflow metadata, recomputed the asset digest, and compared the tag snapshot (131 files) with the release package (112 files). It reported zero content mismatches among packaged files and no packaged local/runtime artifacts. Hosted CI and Release success at the exact commit were verified from metadata. Anonymous CI log access was denied; the test count and live Pi 1.8.0 Git-tag install are backed by the separate [operator evidence](EVIDENCE.md#15-released-v052). Tarball installation remains unverified.
2. **State, authority and recovery:** Static trace of all ticket stages, signing, guard and approval paths, budgets, replan/resume/reset and failure recovery, with existing tests.
3. **Test and change evidence:** Static trace of test classification, Git scope and fingerprints, browser and terminal routes, fixture coverage, and fail-closed paths.
4. **Independent review, UI and Jev:** Static trace of the launcher and verdict handling, review and provider decisions, browser metadata, recovery and evidence checks. AGY did not invoke Pi, Jev or the browser.
5. **Accepted limitations and learning:** Static review of human confirmation, constraint caps, telemetry, partial typecheck, documented trust boundaries and remaining gaps. Windows live lock contention was not forced.
6. **Docs:** Direct comparison of the frozen tag and separate corrected release records. The corrections do not change what the tag or asset shipped.

## Finding dispositions

References are `path:line` at the frozen tag. “Accepted for v0.5.2” means the limit is recorded with an operating constraint. It does not mean corrected or approved for unrestricted use.

| ID | Severity (AGY) | Evidence and impact | Release disposition |
|---|---|---|---|
| F1 | Medium | `extensions/factory/actions.ts:66–71`, `extensions/factory/state-tool.ts:421–431`, `lib/state.js:238–252`: review and retro artifacts can outlive the ticket or attempt they describe. | **Accept for v0.5.2 only:** require fresh artifacts for every ticket, replan and review retry. Prioritize binding artifact freshness to the current ticket and attempt if v0.5.3 is cut. |
| F2 | Medium | `lib/git-helpers.js:49–65`, `extensions/factory/state-tool.ts:23–25`, `lib/gates.js:208–210`: subdirectory evidence can omit sibling paths, and submodule content is not fully bound into the fingerprint. | **Accept for v0.5.2 only:** start at the repository root. Do not rely on the gate for a change spanning submodules. Require root and submodule evidence tests in any scope-hardening fix. |
| F3 | Medium | `extensions/factory/state-tool.ts:194`, `lib/git-helpers.js:49–56`: a ticket started without an initial commit cannot rely on a stable history baseline. | **Accept for v0.5.2 only:** make an initial commit before opening a gated ticket. Require an explicit baseline or a fail-closed unborn-repository path in a future fix. |
| F4 | Medium | `lib/git-helpers.js:71–106`, `extensions/factory/index.ts:98–120`, `lib/gates.js:36–55`: tracked diff redaction and protected-path coverage are not uniform. This can expose sensitive material to review. | **Accept only within the trusted-local boundary:** keep sensitive material out of reviewed changes and do not use model review on changes containing it. Prioritize tracked-path redaction and consistent protected-path handling before any broader secret-scanning work. Not a guarantee against secrets embedded in source. |
| F5 | Low/Medium | `.github/workflows/release.yml:20–41`, `lib/gates.js:88–95`: the GitHub digest is integrity evidence, not a signed attestation; test command classification is incomplete. | **Accept as documented limits:** verify against the GitHub digest and use transparent test commands with supported reporters. Do not present pattern checks as command isolation. |
| F6 | Low/Medium | `CONTRIBUTING.md:14–27`, `docs/DESIGN.md:66–76`, and historical release docs in the tag: contributor/design guidance includes stale statements. | **Accept for the frozen tag:** the seven current release records are corrected on the docs branch. Update stale contributor/designer guidance separately; do not retag. |
| F7 | Low | `lib/git-helpers.js:187–190`, `tsconfig.json:6–12`, `extensions/factory/state-tool.ts:107–515`: test rename handling, untracked-directory detail, typecheck scope and diagnostics have limitations. | **Accept for v0.5.2:** investigate false rejections or missing diagnostics with regression tests if observed; do not claim full `checkJs`. No maintainability-only refactor in this release. |

## Next gate

- No v0.5.3 blocker was reported. No code fix or new tag was made. If a hardening release is chosen, prioritize F1–F4. Keep Jev metadata-only unless a separate vision requirement is justified; treat opaque reports, unforced Windows contention, best-effort metrics, large Git rejection, partial typecheck, long handlers, and single-model warnings as known limits, not completed improvements.
- **v0.6: NO-GO.** The real-ticket sample and agreed thresholds for wall time, retries, review defects, intervention and exploration cost are not established. Keep the single loop.
- Hosted CI passed on Node 22, 24, and 26 for [PR #1 head `492382a`](https://github.com/RohannShetty/pi-software-factory/actions/runs/47510636295) and [merge commit `1028668`](https://github.com/RohannShetty/pi-software-factory/actions/runs/47511983440). The published v0.5.2 tag and asset are unchanged; npm remains unsupported.
