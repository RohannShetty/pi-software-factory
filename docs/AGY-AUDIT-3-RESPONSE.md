# AGY audit #3 — response and v0.5.2 plan

**Superseded by v0.5.2.** This is the historical response; see [release evidence](EVIDENCE.md#15-released-v052).

Status: **v0.5.1 is not release-ready.** The mechanical loop works, but the
independent audit confirmed three live deadlocks/bypasses and two broken runtime
integrations. This document is the accept/reject table and the next-release plan.

Full audit: [AGY-AUDIT-3.md](AGY-AUDIT-3.md). Brief: [AGY-AUDIT-BRIEF-3.md](AGY-AUDIT-BRIEF-3.md).

**Provider correction already landed on `main`:** TypeSafe and OpenCode Go are
the only supported Jev profiles, read directly from Pi auth (`typesafe`,
`opencode-go`). OpenRouter was removed. The optional Vercel URL was corrected
but is not auto-detected or shown in the menu.

## What the audit got right

| Finding | Decision | Why |
|---|---|---|
| **C1** `VERIFY`/`REVIEW` lock edits with no return to `FIX` | **Accept, critical** | A failed `verifyCommand`, test tamper, Jev rejection, or independent `FAIL` leaves the ticket permanently stuck. The only exits are reset or a shell bypass. |
| **C2** agent-callable `action=reset`; `set_spec` can downgrade `irreversible` at `SPEC` | **Accept, critical** | Both erase the approval/lock without human intent. `reset` must be command-only. Risk may not decrease after `SPEC`. |
| **C3** Node 26 `ℹ tests 0` / `ℹ pass 0` bypasses zero-test detection | **Accept, critical** | Reproduced on this host: `node --test "tests/nonexistent-*.test.js"` exits 0 with `tests 0`; `analyzeTestOutput` returns `zeroTests:false`. |
| **C4** disabled Jev / disabled independent review pass `wide`/`irreversible` | **Accept, critical** | Confirmed by direct call and code path. `summary()` also renders a skipped review as `PASS`. |
| **C5** Vercel System One path is wrong | **Accept, high** | Pi 1.7.0 provider code confirms `/typesafe/v1/systemone`; our client posts `/v1/systemone`. |
| **H1** `state-tool.ts` is still a 516-line chain; duplicated verify path | **Accept, high** | Decomposition moved the monolith; it did not finish the job. |
| **H2** Windows 32 KB argv, fragile JSON, `bash` reviewer, untracked diff, prompt injection | **Accept, high** | The prompt is already ~25 KB; large wide tickets can cross the Windows limit. The reviewer should be read-only and receive a bounded brief via stdin. |
| **H3** no `tsc --noEmit`; `actions.ts:255` type error | **Accept, high** | The audit's "cannot run" claim is false: Pi omits devDependencies, so a `tsconfig` + devDeps + `tsc --noEmit` is viable. |
| **H4** learning edge is write-only and worker-controlled | **Accept, high** | `CONSTRAINTS.md` is never read; `record_retro` can append multiple bullets via a newline in one "rule". |
| **H5** compound Jev question, no screenshots/length bounds | **Accept, medium-high** | TypeSafe recommends atomic questions and has 32k/64k limits; browser evidence is judged from prose only. |
| **M1** release/docs drift | **Accept, medium** | `if: always()` can publish a release after failed tests; README advertises an unpublished npm package; Vercel endpoint is wrong. |
| **M2** UI patterns, command validation, config atomicity | **Accept, medium** | `frontend/` and `web/` are missing from `UI_PATTERNS`; `npm test || ls`, `node -p`, `py -c`, `sh -c true`, `--list` can mask; project config lacks the Windows retry loop. |
| **M3** stale UI, resume prompt, `$hetty` shell expansion, missing tests | **Accept, medium** | `state-tool`/`actions` do not refresh status; `/factory resume` always sends the initial kickoff; `runShell("node \"${script}\"")` is unsafe on this home path; no unit tests for `review.js`/`jev-gates.js`. |

## What I do not accept as written

| Audit claim | Correction |
|---|---|
| "Three live deadlocks" | C1 is one deadlock class with several triggers. We will fix the class, not three separate patches. |
| "All 12 hypotheses confirmed" | Most are confirmed; #9 needs a soft rule, not a hard block, because a single-model user must still be able to run `wide` work. Record the same-model fact and warn, and require a human for `irreversible`; do not lock a one-model install out of `wide`. |
| "Reviewer-confirmed constraints" | **Drop.** A reviewer is another model; self-append and reviewer-append both invite prose bloat. Only an interactive human `/factory learn` may write a standing rule. |
| "Use Pi `classify` immediately" | **Keep as an adapter task, not a rewrite.** It is the right long-term fix for provider/auth drift, but it touches the Pi host API and needs its own tests; v0.5.2 keeps the HTTP client and fixes the URL/model defaults. |
| "v0.6.0 now" | **Defer.** No durable metrics exist yet. Add a metrics ledger in v0.5.2 first. |

## v0.5.2 — hardening, two slices

### Slice A (`v0.5.2a`) — stop the live deadlocks and bypasses

1. **Recovery edges:** `VERIFY -> FIX` and `REVIEW -> FIX`. On a rejected gate,
   clear `greenTest`, record the rejection, and charge a recovery budget
   (3 -> `BLOCKED`) so review/verify ping-pong cannot loop.
2. **Remove `reset` from `factory_state`.** Keep `/factory reset` interactive-only.
3. **No risk downgrade at `SPEC`:** rank `contained < wide < irreversible`; a
   second `set_spec` may not lower the rank. Re-approval is required after a
   spec change.
4. **Protect `~/.pi/agent/factory/{config.json,secret}`** in `edit`/`write` and
   `bash`/`powershell`; add both tool types to the guard.
5. **Node 26 zero-test:** match `^(?:#|ℹ)\s*tests\s+0`, `^(?:#|ℹ)\s*pass\s+0`,
   all-skipped, and write no `greenTest` on a zero-test run.
6. **Charge invalid runs:** `zeroTests` and `RED_TEST` pass are environment/
   invalid-run failures, capped at 3 -> `BLOCKED`.
7. **Fail closed:** disabled Jev or disabled independent review is an error for
   `wide`/`irreversible`; `contained` may skip. Fix `summary()` skipped-vs-PASS.
8. **Fix the optional Vercel URL**; remove OpenRouter entirely. The supported
   stack is TypeSafe + OpenCode Go, both read from Pi auth.
9. **Tests:** add direct tests for `jev-gates`, `review` disabled paths, Node 26
   zero-test, risk downgrade, reset removal, and `VERIFY/REVIEW -> FIX`.

### Slice B (`v0.5.2b`) — reviewer protocol, learning edge, typecheck

1. **Reviewer via stdin:** spawn with `stdio: ["pipe", ...]`, write the prompt to
   stdin, no prompt in `argv`; add `--no-skills --no-prompt-templates
   --no-themes --no-context-files --no-approve`.
2. **Read-only reviewer:** `--tools read,grep,find,ls`; no `bash`.
3. **Sentinel JSON:** prompt ends with `FACTORY_REVIEW_JSON: {...}`; parse the
   last sentinel line; validate `PASS|FAIL` and `blocking: string[]`.
4. **Do not feed worker prose as instructions:** put the worker review in a
   clearly untrusted, fenced block, or omit it. Prefer spec + diff + test result.
5. **Untracked diff:** append bounded contents of untracked files to
   `diffExcerpt`; add `pytest.skip(`, `it.todo(`, `test.fixme(` to tamper patterns.
6. **No shell prompt expansion:** use `execFile`/array `spawn` for
   `update-vendor.mjs`; `$hetty` must not expand.
7. **Learning edge:** `record_retro` stores `proposedConstraint` only; `/factory
   learn` writes after `ctx.ui.confirm`, rejects `\r\n`, dedupes normalized text,
   caps at 30 rules. Read constraints in kickoff/SPEC/REVIEW; create the file in
   `/factory init`; show `N/30` in doctor.
8. **`tsc --noEmit`:** add `tsconfig.json`, devDeps (`typescript`, `@types/node`,
   Pi host, typebox), fix `actions.ts:255` and JSDoc types, run `npm run
   typecheck` in CI.
9. **Release/docs:** release only after tests pass (`if: success()`), README points
   to the git tag until npm is published; optional Vercel endpoint corrected;
   OpenRouter removed.

**Done when:** a rejected verify/review returns to FIX, not a dead end; an agent
cannot reset or downgrade its way past approval; Node 26 zero-test output is
rejected; a disabled judge fails `wide`/`irreversible`; `npm test` and
`npm run typecheck` pass; a live wide ticket gets a read-only reviewer verdict.

## v0.6.0 — only after metrics

1. Write `.factory/metrics.jsonl` on `DONE`/`BLOCKED`: ticket, risk, wall time,
   retries, verify failures, review failures, reviewer model.
2. Use those metrics to decide whether exploration is the bottleneck.
3. Then add read-only `scout`/`researcher` subprocesses with
   `--tools read,grep,find,ls`, no writers, no worktrees.

## v0.7.0 — deferred

Parallel writers/worktrees/merge node remain v1.0+ only if metrics prove writes
are the bottleneck. The single-`cwd` state and local browser ports do not support
them safely today.

## Release readiness

- v0.5.1 remains the last tagged release. Do **not** install the npm channel:
  `pi-software-factory-gated` is unpublished.
- The global Pi install is still `v0.3.3`; project-local v0.5.1 works, but the
  two channels should be collapsed before calling the install clean.
- v0.5.2a/b are the next work. Until they land, the honest claim is: **mechanical
  loop yes, adversarial gate closure no.**
