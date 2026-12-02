# Self-review — v0.4.0

Scope: the v0.4.0 implementation after its tag: `lib/state.js`, `lib/gates.js`,
`lib/git.js`, `extensions/factory/index.ts`, tests, and one live RPC run.

## Verdict

The release is sound enough to keep. The self-review found no new critical
failure, but it did find two small correctness issues and one dead branch.

## Findings

| # | Severity | Finding | Status |
|---|---|---|---|
| 1 | Medium | `dirtyFiles` rename parsing was wrong. Git’s `-z` rename order is `new\0old`; an attempted “fix” added the old path. | Fixed: keep the first path, skip the second. Test added. |
| 2 | Medium | `analyzeTestOutput` treated exit code 5 as zero-tests for every command, not just pytest. | Fixed: exit 5 is zero-tests only for pytest/py.test. Test added. |
| 3 | Low | A BLOCKED ticket told the user to `/factory resume`; resume cannot run `run_test` in BLOCKED. | Fixed: the message now says `/factory replan`. |
| 4 | Low | The Jev fail-closed branch checks `spec.risk`, but risk tiers are not exposed until v0.4.1. | Documented; branch is dormant until v0.4.1. |
| 5 | Low | `changedFiles` falls back to unstaged diff when `baseSha` is null (non-git repo). Committed changes are not seen there. | Documented; git is required for tamper/UI guarantees. |
| 6 | Medium | `testTampering` catches skip/only/deletion but not weakened assertions. | Deferred to v0.4.1 diff scope. |
| 7 | Low | Timeouts and missing binaries do not count as fix attempts. | Intended: they are environment failures, not code attempts. |

## Verification

```text
npm test                44 pass, 0 fail
live RPC v0.4.0         DONE in 76s, signed state, baseSha captured
fixAttempts             0
changedFiles            src/cart.js, test/cart.test.js
```

## What the self-review confirms

- The retry cap is real; the host test blocks after three failed FIX runs and
  preserves the attempt log through `/factory replan`.
- Zero-test output is rejected in RED_TEST and FIX/VERIFY.
- A committed UI change is still detected because `changedFiles` diffs from
  `baseSha`, not `git status`.
- The review payload includes the review text and diff, not just a null evidence
  object.
- The live happy path still reaches DONE; the new guards do not block it.

## What it does not prove

- Weakened assertions that keep a test name and a passing run are not caught.
- Bash can still write source outside the edit gate.
- The review is still same-session; the independent gate is v0.4.1.
- Non-git repositories lose commit-aware UI/tamper checks.
