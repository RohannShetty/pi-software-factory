
# AGY audit #2 — v0.4.0 and the next plan

- Auditor: `agy` 1.5.22
- Model: `gemini-4-hydrogen-xhigh` (maximum available)
- Agent: `thermo-nuclear-code-quality-review-subagent`
- Mode: sandboxed, read-only
- Date: 2026-12-02
- Brief: `docs/AGY-AUDIT-BRIEF-2.md`
- Outcome: accepted; v0.4.0a patch fixes the critical live regressions; v0.4.1 plan tightened

The full audit follows. Our response is in `docs/ROADMAP.md`.

---

# Architecture, Code Quality & Roadmap Audit: `pi-software-factory` (v0.4.0 + v0.4.1 / v0.4.2 / v0.5 Plan)

## 1. Verdict

**v0.4.0 claim attacked:** The claim in [AGY-AUDIT-BRIEF-2.md](file:///D:/github_softwares/pi-software-factory/docs/AGY-AUDIT-BRIEF-2.md#L46) and [SELF-REVIEW-0.4.0.md](file:///D:/github_softwares/pi-software-factory/docs/SELF-REVIEW-0.4.0.md#L8-L9) that v0.4.0 has *"no known critical regression"* is **false**. v0.4.0 ships **three live gate-bypass/broken-recovery bugs** (`replan` immediately re-blocks on the first failed `run_test` because `fixAttempts` is never partitioned or reset; UI tickets via `record_browser` bypass `testTampering`, `changedFiles`, and `verifyCommand`; and `jevGate` silently passes when `askJev` returns `ok: true` with a null/missing `choice`), plus a file-sprawl presumptive blocker where [extensions/factory/index.ts](file:///D:/github_softwares/pi-software-factory/extensions/factory/index.ts#L1-L1093) has crossed **1,093 lines**.

**Roadmap verdict (`v0.4.1` / `v0.4.2` / `v0.5`):** **Directionally right and vastly improved over the earlier worktree-graph plan, but under-specified in `v0.4.1`, slightly porous to rot in `v0.4.2`, and unready to receive new features until `index.ts` is decomposed and the v0.4.0 regressions are patched.**
- **`v0.4.1` (Risk tiers + independent gate + atomic Jev):** **Correct priority, under-specified.** Needs an explicit differentiation matrix between `contained`, `wide`, and `irreversible` (do **not** put human approval on `wide`), a non-bypassable headless fallback for `irreversible` when `ctx.hasUI === false`, a Windows-safe `pi -p` invocation via `process.execPath` + `process.argv[1]`, and atomic Jev `noul` questions with strict truth tables.
- **`v0.4.2` (Curated learning edge):** **Mostly sound, missing structural guardrails.** Exact-string dedupe will still accumulate paraphrases, worker-proposed constraints invite prose rationalization, and LLM-driven pruning can erase real safeguards.
- **`v0.5` (Read-only scout fan-out only, deferring parallel writers to `v1.0+`):** **Correct.** Aligns with primary multi-agent research (Cognition; Anthropic), provided scouts run as bounded read-only subprocesses (`--tools read,grep,find,ls`) and only start after `v0.4.1` metrics exist.

---

## 2. Findings by Severity (Ordered by Structural & Correctness Priority)

### Critical

#### C1. Structural Regression & File-Sprawl Blocker: [extensions/factory/index.ts](file:///D:/github_softwares/pi-software-factory/extensions/factory/index.ts#L1-L1093) is 1,093 lines and growing
- **Evidence:** [index.ts](file:///D:/github_softwares/pi-software-factory/extensions/factory/index.ts#L1-L1093) mixes six unrelated layers in one file: shell spawning & log files ([L44-L96](file:///D:/github_softwares/pi-software-factory/extensions/factory/index.ts#L44-L96)), Jev orchestration ([L98-L173](file:///D:/github_softwares/pi-software-factory/extensions/factory/index.ts#L98-L173)), interactive TUI wizards/menus ([L175-L452](file:///D:/github_softwares/pi-software-factory/extensions/factory/index.ts#L175-L452)), slash-command router ([L477-L652](file:///D:/github_softwares/pi-software-factory/extensions/factory/index.ts#L477-L652)), a 355-line `if/else` monolith inside `factory_state.execute` ([L674-L1029](file:///D:/github_softwares/pi-software-factory/extensions/factory/index.ts#L674-L1029)), and Pi lifecycle hooks ([L1031-L1092](file:///D:/github_softwares/pi-software-factory/extensions/factory/index.ts#L1031-L1092)). It also carries dormant v0.4.1 state (`risk`, `scopeGlobs` initialized in [state.js](file:///D:/github_softwares/pi-software-factory/lib/state.js#L108-L109) and checked in [index.ts](file:///D:/github_softwares/pi-software-factory/extensions/factory/index.ts#L149-L154) despite no schema support yet).
- **Problem:** Pushing v0.4.1 (risk tiers, subprocess review runner, human approval checkpoints, diff audit) into this file will bloat it past 1,400+ lines and worsen branching tangles.
- **Remedy:** Decompose into focused modules (`lib/shell.js`, `lib/jev-gates.js`, `extensions/factory/ui.ts`, `extensions/factory/actions.ts`, and a ~120-line wiring shell in `extensions/factory/index.ts`) **before** adding v0.4.1 features.

#### C2. Live Bug: `/factory replan` immediately re-blocks on the very next test failure and hides pre-replan edits
- **Evidence:** In [index.ts](file:///D:/github_softwares/pi-software-factory/extensions/factory/index.ts#L501-L529), `/factory replan` transitions `BLOCKED -> SPEC` and clears `acceptance`, `testCommand`, and `verifyCommand`, but leaves `state.evidence.fixAttempts` untouched (length = 3). Then in `run_test` ([index.ts](file:///D:/github_softwares/pi-software-factory/extensions/factory/index.ts#L844-L850)), the first failing test pushes a 4th item and evaluates `attempts.length >= maxAttempts` (`4 >= 3`), immediately snapping back to `BLOCKED`.
- **Compounding bug:** When `set_spec` runs again after `replan`, [index.ts](file:///D:/github_softwares/pi-software-factory/extensions/factory/index.ts#L758-L759) unconditionally overwrites `state.spec.baseSha = currentHead(cwd)` and `state.spec.baselineDirty = dirtyFiles(cwd)`. Any uncommitted UI edits or tampered tests from the failed round are absorbed into `baselineDirty` and permanently invisible to `changedFiles`. Also, `ALLOWED.BLOCKED` ([state.js](file:///D:/github_softwares/pi-software-factory/lib/state.js#L28)) permits `BLOCKED -> FIX` as a dead transition, and `replan` leaves stale `state.evidence.redTest`/`greenTest` and `state.spec.ui` intact.
- **Remedy:** Track `planVersion` (integer, incremented on `set_spec`/`replan`), store `planVersion` on each `fixAttempts` / `envFailures` record, and count only attempts for the active `planVersion`. Only set `baseSha` and `baselineDirty` when `state.spec.baseSha === null` (initial spec), preserving the original baseline across replans.

#### C3. Live Bypass: UI tickets (`record_browser`) skip `testTampering`, `changedFiles`, and `verifyCommand`
- **Evidence:** [index.ts](file:///D:/github_softwares/pi-software-factory/extensions/factory/index.ts#L882-L949) runs `changedFiles`, `testTampering`, and `state.spec.verifyCommand` inside `record_verify`. When `state.spec.ui` is `true`, [L910-L912](file:///D:/github_softwares/pi-software-factory/extensions/factory/index.ts#L910-L912) rejects `record_verify`, and `record_browser` ([L952-L977](file:///D:/github_softwares/pi-software-factory/extensions/factory/index.ts#L952-L977)) **never calls `changedFiles`, `testTampering`, or `verifyCommand`**.
- **Problem:** Any UI ticket (`spec.ui: true` at `set_spec`) can delete tests, insert `.skip()`, and skip the full `verifyCommand` suite entirely while reaching `REVIEW` and `DONE`.
- **Remedy:** Extract one canonical `runPreVerifyChecks(cwd, state, config)` path that executes `changedFiles`, `testTampering`, and `verifyCommand` uniformly for **every** ticket before either `record_verify` or `record_browser` can advance `VERIFY -> REVIEW`.

#### C4. Live Bypass: `jevGate` silently passes on malformed/null answers and `record_review` writes follow-up tickets before the gate passes
- **Evidence:**
  1. In [jev.js](file:///D:/github_softwares/pi-software-factory/lib/jev.js#L167-L175), `const answers = payload?.answers ?? payload` accepts `{}` as `ok: true`. Then in [index.ts](file:///D:/github_softwares/pi-software-factory/extensions/factory/index.ts#L158-L172), `choice` is `null` if the answer key/type is missing, and because `jevGate` only rejects explicit `"insufficient"` or `"blocking"`, **a malformed/empty HTTP 200 payload returns `{ ok: true, choice: null }` and passes even on `wide`/`irreversible` tickets**.
  2. In [index.ts](file:///D:/github_softwares/pi-software-factory/extensions/factory/index.ts#L125-L133), `jevGate` dumps the full `state.evidence` (including past Jev calls, failure logs, and raw `cwd`) into Jev's `state`, violates TypeSafe's relevant-state rule, sends **no screenshot image** on `browser` (judging solely from the agent's self-written `notes`), and asks one compound `choiceQuestion` per gate instead of atomic questions.
  3. In [index.ts](file:///D:/github_softwares/pi-software-factory/extensions/factory/index.ts#L995-L1006), `record_review` executes `createFollowUpTickets(...)` **before** checking `if (!gate.ok)`. Whenever Jev rejects a review, duplicate `FU-*.md` ticket files are written to `.factory/tickets/` on disk.
- **Remedy:** Validate all expected question keys/types strictly in `jev.js`/`jev-gates.js` (treat missing/invalid shapes as `!ok`), decompose `browser` and `review` into atomic `noul` questions with explicit deterministic truth tables (`0.3` / `0.7` bands), trim irrelevant `state.evidence` fields, and move `createFollowUpTickets` strictly **after** `if (!gate.ok)`.

---

### High

#### H1. `git.js` baseline/tamper gaps: untracked test files, `--no-renames`, pre-existing dirty edits, unborn `HEAD`, and monorepo subdirs
- **Evidence & concrete gaps in [lib/git.js](file:///D:/github_softwares/pi-software-factory/lib/git.js#L28-L94):**
  1. **Untracked test files bypass `testTampering` ([L76-L94](file:///D:/github_softwares/pi-software-factory/lib/git.js#L76-L94)):** `git diff --unified=0 baseSha -- ...tests` only inspects tracked files. A newly created untracked `test/new.test.js` containing `test.skip(...)` returns `""` and passes cleanly.
  2. **Rename evasion ([L81, L89](file:///D:/github_softwares/pi-software-factory/lib/git.js#L81-L89)):** Because Git enables `diff.renames = true` by default and neither `changedFiles` nor `testTampering` passes `--no-renames`, moving `test/cart.test.js` -> `notes/cart.txt` can surface only the new non-test path, evading both `isTestPath` and `D\t...` deletion detection. Also `-z` is omitted on `--name-status`, breaking paths with spaces/quotes.
  3. **Blind `baselineDirty` subtraction ([L57-L61](file:///D:/github_softwares/pi-software-factory/lib/git.js#L57-L61)):** If `public/index.html` or `test/cart.test.js` was already dirty at `set_spec`, `!baseline.has(file)` excludes it permanently — even if the agent subsequently modifies or breaks it during the ticket.
  4. **Unborn `HEAD` & non-git repos ([L48-L56, L79](file:///D:/github_softwares/pi-software-factory/lib/git.js#L48-L56)):** When `baseSha` is `null` (initial repo before first commit), `changedFiles` misses staged (`--cached`) files and `testTampering` returns `[]`. Also `dirtyFiles` ([L38](file:///D:/github_softwares/pi-software-factory/lib/git.js#L38)) checks `status[0] === "R" || status[0] === "C"` and misses column-2 `status[1]` copies/renames.
  5. **Monorepo `cwd` mismatch:** `git diff` / `ls-files` without `--relative` returns repo-root-relative paths when Pi runs in a subdirectory.
  6. **Untracked files invisible to Jev ([index.ts L989](file:///D:/github_softwares/pi-software-factory/extensions/factory/index.ts#L989)):** `diffExcerpt(cwd, baseSha, 4000)` only inspects `git diff`, hiding newly created untracked files from Jev's review payload.

#### H2. `analyzeTestOutput` & `validateTestCommand` false negatives and false positives
- **Evidence in [lib/gates.js](file:///D:/github_softwares/pi-software-factory/lib/gates.js#L25-L81):**
  - **False positive ([L53](file:///D:/github_softwares/pi-software-factory/lib/gates.js#L53)):** `/\btests\s+0\b/i` rejects any passing test run whose log or test title contains `"tests 0"` (e.g., `"ok 1 - handles tests 0 edge case"` or `"tests 0 errors"`). Similarly, `/command not found/i` ([L74](file:///D:/github_softwares/pi-software-factory/lib/gates.js#L74)) misclassifies a failing CLI unit test whose expected stderr contains `"command not found"` as a `commandError`.
  - **False negatives:**
    - Uncaught 0-test outputs: Python `unittest` (`"Ran 0 tests"` fails `/0 tests? (?:ran|found|collected)/i` word order at [L60](file:///D:/github_softwares/pi-software-factory/lib/gates.js#L60)), Mocha (`0 passing`), RSpec (`0 examples, 0 failures`), Jest (`Tests: 0 total`), Deno (`No test modules found` exiting `1`, which falsely passes `RED_TEST`!), and default `npm init` stub (`"Error: no test specified" && exit 1`).
    - All-skipped tests exiting `0`: `node --test` (`# tests N` + `# pass 0` + `# skipped N`) and `pytest` (`N skipped` + `0 passed`) pass both `RED_TEST` (if failing elsewhere? no, pass `FIX` with 0 executed assertions!).
    - `pytest` collection/usage errors (exit `2` or `4`, e.g., `ImportError` / bad flag) pass `RED_TEST` as a valid failing test.
    - `validateTestCommand` ([L28-L49](file:///D:/github_softwares/pi-software-factory/lib/gates.js#L28-L49)) allows `"pytest; echo ok"`, `"npm test || :"`, `"node --eval ..."`, `"node -e 'process.exit()'"`, `"python -c 'import sys; sys.exit(0)'"`, `"pytest --collect-only"`, and `"jest --listTests"`.

#### H3. Unlimited `envFailures` / `timedOut` exemption + unclamped `run_test.timeoutMs` allows infinite loops
- **Evidence:** In [index.ts](file:///D:/github_softwares/pi-software-factory/extensions/factory/index.ts#L774-L803), `run_test` reads `params.timeoutMs` without the `[5000, 1800000]` clamping applied in `set_spec` ([L752](file:///D:/github_softwares/pi-software-factory/extensions/factory/index.ts#L752)), and `analysis.commandError || analysis.timedOut` never increments any limit.
- **Problem:** An infinite loop introduced in `FIX`, a broken `testCommand` set in `set_spec`, or a `timeoutMs: 1` call in `run_test` loops indefinitely without ever reaching `BLOCKED`.
- **Remedy:** Drop `timeoutMs` override from `run_test` (keep it only in `set_spec` / config) and track `envFailures` per `planVersion` with its own cap (e.g., 3 consecutive timeouts/command errors -> `BLOCKED`).

#### H4. TypeBox `Type.Union([Type.Literal(...)])`, unpinned `"*"` deps, missing `tsc`, and `factory_state` flat-schema anti-pattern
- **Evidence:**
  1. [index.ts](file:///D:/github_softwares/pi-software-factory/extensions/factory/index.ts#L687-L697) defines `action` using `Type.Union([Type.Literal(...)])`. Live Pi docs/issues confirm `Type.Union` of literals emits `anyOf` + `const`, which Gemini and strict schema providers frequently reject (Pi provides `StringEnum` / `{ type: "string", enum: [...] }`).
  2. [index.ts](file:///D:/github_softwares/pi-software-factory/extensions/factory/index.ts#L698-L711) flattens 14 optional params across 9 actions, forcing manual imperative validation inside `execute()` and allowing mismatched params to pass silently.
  3. [package.json](file:///D:/github_softwares/pi-software-factory/package.json#L47-L50) uses `"@earendil-works/pi-coding-agent": "*"` and `"typebox": "*"` while [ci.yml](file:///D:/github_softwares/pi-software-factory/.github/workflows/ci.yml#L19-L20) has **no `tsc --noEmit` check**, leaving `ExtensionAPI` drift completely unchecked.

#### H5. Unfixed AGY-1 High/Low items + skill/doc conflicts ahead of v0.4.1
- **Evidence:**
  1. `bash` hook ([index.ts](file:///D:/github_softwares/pi-software-factory/extensions/factory/index.ts#L1034)) still does not block `~/.pi/agent/factory/secret` or `FACTORY_SECRET_FILE`, and `bash` writes during `RED_TEST` are never caught by a post-stage diff check.
  2. [release.yml](file:///D:/github_softwares/pi-software-factory/.github/workflows/release.yml#L26) still carries `continue-on-error: true` on `npm publish`, hiding release failures behind green tags (promised fixed in [ROADMAP.md](file:///D:/github_softwares/pi-software-factory/docs/ROADMAP.md#L52)).
  3. [skills/factory-fix/SKILL.md](file:///D:/github_softwares/pi-software-factory/skills/factory-fix/SKILL.md#L41) and [skills/factory-review/SKILL.md](file:///D:/github_softwares/pi-software-factory/skills/factory-review/SKILL.md#L8-L9) explicitly forbid subagent/external reviews, which will collide with v0.4.1's independent review gate if not updated simultaneously.

---

### Medium

#### M1. `ctx.hasUI === false` inconsistencies and stale Pi status/widget UI
- [index.ts](file:///D:/github_softwares/pi-software-factory/extensions/factory/index.ts#L438) (`updateVendoredSkills`) and [L312](file:///D:/github_softwares/pi-software-factory/extensions/factory/index.ts#L312) (`setJevProfileMenu`) call `ctx.ui.confirm` / `ctx.ui.select` without checking `ctx.hasUI`.
- Conversely, `/factory replan` ([L515](file:///D:/github_softwares/pi-software-factory/extensions/factory/index.ts#L515)) skips confirmation when `!ctx.hasUI` — if that pattern is copied to v0.4.1 `irreversible` checkpoints, RPC/headless runs will auto-approve irreversible actions!
- `factory_state.execute` updates `.factory/state.json` without updating `ctx.ui.setStatus` or `ctx.ui.setWidget`, leaving the Pi status bar frozen at `factory: TRIAGE` throughout the run.

#### M2. `before_agent_start` leaks completed `DONE` ticket prompts into future sessions & `state.js` / `config.js` Windows write hygiene
- [index.ts](file:///D:/github_softwares/pi-software-factory/extensions/factory/index.ts#L1071-L1078) injects `buildContextMessage(loaded.state)` on every turn even after `stage === "DONE"`, cluttering unrelated work in the repo until `/factory reset`.
- [lib/state.js](file:///D:/github_softwares/pi-software-factory/lib/state.js#L150-L152) uses a fixed `${path}.tmp` name before `renameSync` (no PID/nonce suffix or Windows `EPERM`/`EBUSY` retry), and validates `STAGES.includes(parsed.stage)` ([L137](file:///D:/github_softwares/pi-software-factory/lib/state.js#L137)) *before* `verifyState(parsed)` ([L140](file:///D:/github_softwares/pi-software-factory/lib/state.js#L140)), causing a tampered `stage` string to throw instead of returning `{ tampered: true }`. [lib/config.js](file:///D:/github_softwares/pi-software-factory/lib/config.js#L92) writes `.factory/config.json` directly without atomic temp+rename.
- [lib/jev.js](file:///D:/github_softwares/pi-software-factory/lib/jev.js#L188) checks `error?.name === "AbortError"`, missing `TimeoutError` thrown by `AbortSignal.timeout`.

#### M3. `v0.4.2` Learning Edge lacks semantic dedupe, source verification, and safe curation ownership
- Exact-string dedupe on a 160-char rule in `docs/factory/CONSTRAINTS.md` will still fill 30 slots with reworded duplicates of prior incidents, and allowing the worker model to append/prune during `record_retro` risks self-serving prose and accidental deletion of high-value constraints.

#### M4. `README.md` still advertises `Limitations in v0.3` and old notes
- [README.md](file:///D:/github_softwares/pi-software-factory/README.md#L207) is titled `## Limitations in v0.3` while shipping `v0.4.0` and referencing `v0.4.1` ([L87](file:///D:/github_softwares/pi-software-factory/README.md#L87)).

---

## 3. Direct Answers to Brief Questions 1–10

1. **AGY-1 fixes & regressions:** Fixed in spirit, **not** clean in code. Real regressions/holes: `replan` re-blocks on attempt 4 (`4 >= 3`) and overwrites `baseSha` on re-spec (`C2`); `record_browser` bypasses `testTampering`, `changedFiles`, and `verifyCommand` (`C3`); `jevGate` passes `choice === null` and creates follow-up tickets before passing (`C4`).
2. **`baseSha` + `dirtyFiles` edge cases:** Fails on pre-existing dirty files edited further during the ticket (filename-only subtraction), unborn `HEAD` (ignores `--cached`), monorepo subdirectories (missing `--relative`), renamed-away test files (`diff.renames=true`), and untracked test files (`H1`). Submodules appear as a single directory gitlink entry and can trigger `isUiPath` if named `frontend` without checking `statSync(...).isFile()`. Non-git repos lose `changedFiles`/`testTampering`; track `editedPaths` in `tool_call` as a minimal fallback and mark `gitAvailable: Boolean(baseSha)` explicitly.
3. **TypeSafe atomic questions:** **Yes — decompose both gates.** Ask independent `noul` questions in one bundled `/systemone` request with clean `state` (no `fixAttempts`, no prior `jev` history, no `cwd`), combine via explicit deterministic `0.3` / `0.7` truth tables in code, and note that `browser` still cannot verify visuals without passing an image or having a human/visual reviewer inspect the screenshot (see Section 5C for exact questions).
4. **Right independent-gate mechanism (Windows 11):** **Fresh isolated `pi` child process** (`pi -p --no-session --no-extensions --tools read --model <roles.reviewer>`) + **human `ctx.ui.confirm` for `irreversible`**. Reject `pi.setModel` alone (shared session confirmation bias) and reject `pi-subagents` as a hard requirement (uninstalled by default, async stall history). On Windows, **do not spawn `"pi"` directly** (`ENOENT` on `pi.cmd`, `EINVAL` with `shell: false` in Node 22+); spawn `process.execPath` with `[process.argv[1], "-p", "--no-session", "--no-extensions", "--tools", "read", "--model", reviewerModel, "--mode", "json"]` and feed the scrubbed brief via `stdin` or a temp file (avoids Windows' 32k/8k CLI length limit and shell quoting bugs).
5. **`wide` vs `contained`, and human approval:** Do **not** require human approval on `wide` happy paths (avoids approval fatigue / rubber-stamping). Differentiate them cleanly:
   - `contained`: targeted `testCommand`, `verifyCommand` optional (still runs if set, including for UI!), in-turn `factory-review`, Jev optional (`skipped` if offline).
   - `wide`: **`verifyCommand` non-empty & mandatory** (even for UI), **git repo (`baseSha`) required**, optional `scopeGlobs` enforced (`REVIEW` fails on unapproved out-of-scope edits), **fresh-context `pi -p` independent reviewer replaces same-session self-review**, and **Jev fail-closed** (human `ctx.ui.confirm` only as explicit degraded fallback if Jev/reviewer is offline, or on `0.3–0.7` uncertain band).
   - `irreversible`: everything in `wide` **plus** mandatory human approval at `SPEC` (confirming spec + rollback note) and before `DONE` (confirming review + diff), failing closed when `!ctx.hasUI` unless resolved by an explicit `/factory approve <stage>` command.
6. **Timeouts / missing binaries vs `maxFixAttempts`:** Keeping them out of `fixAttempts` is right for occasional env hiccups, **but leaving them uncapped is a live infinite-loop bug** (`H3`). Clamp `run_test` timeouts (or remove `params.timeoutMs` from `run_test`), and add a separate `envFailures` cap (e.g., 3 per `planVersion` -> `BLOCKED`).
7. **`analyzeTestOutput` false positives/negatives:** Listed in `H2` above (`/\btests\s+0\b/i` false positive; `Ran 0 tests`, `0 passing`, `0 examples`, `Tests: 0 total`, Deno `No test modules found`, `Error: no test specified`, all-skipped exit `0`, pytest exit `2`/`4` false negatives; `validateTestCommand` bypasses via `; echo`, `|| :`, `--eval`, `python -c`, `--collect-only`, `--listTests`).
8. **Is `git diff baseSha` enough?:** `git diff --name-only -z --no-renames --relative baseSha --` covers both uncommitted and committed changes **once `baseSha` is a real commit**, **provided** you union it with `ls-files --others` and guard submodules/unborn `HEAD` (`--cached` fallback when `baseSha === null`) and keep `baseSha` immutable across `replan`. `testTampering` **must** also scan untracked test files directly from disk.
9. **Learning edge (`v0.4.2`):** Directionally right, will still rot softly without stricter hygiene (`M3`): require reviewer/human confirmation (or `/factory learn`) rather than worker self-append at `record_retro`, require concrete mechanism/check wording, store metadata (ticket/date) in `CONSTRAINTS.md` (`<= 20` rules / `<= 80` lines), inject only in `SPEC`/`REVIEW` (not every turn), and never let an LLM silently overwrite/prune rules without confirmation.
10. **Pi API / TypeScript / Windows issues:** `Type.Union` vs `StringEnum`, unpinned `*` peerDeps without `tsc` in CI, `updateVendoredSkills` / `setJevProfileMenu` missing `ctx.hasUI` guards, `pi -p` incompatible with `sendUserMessage` follow-ups, `pi.cmd` Windows spawn `ENOENT`/`EINVAL`, fixed `.tmp` rename races, stale `ctx.ui` widget/status during tool runs, and `DONE` prompt injection leak (`H4`, `M1`, `M2`).

---

## 4. Keep / Drop / Defer

| Item | Decision | Rationale |
|---|---|---|
| **Decompose `index.ts` + fix `replan` / `record_browser` / `jevGate` / `git.js` regressions** | **Keep & Do First (v0.4.0a)** | Blocks safe shipping of `v0.4.1`; `index.ts` is already >1k lines and three critical gates fail open or re-block. |
| **`risk: "contained" \| "wide" \| "irreversible"` on `set_spec`** | **Keep (`v0.4.1`)** | Anchors friction in blast radius & reversibility rather than model confidence; no human friction on `contained`/`wide` happy paths. |
| **Fresh `pi -p --no-extensions --no-session --tools read` independent reviewer** | **Keep (`v0.4.1`)** | Solves same-context confirmation bias; works deterministically on Windows via `process.execPath` + `process.argv[1]`. |
| **Using `pi.setModel()` in-session as the "independent" gate** | **Drop** | Same context window inherits sunk-cost reasoning; `roles.reviewer` belongs in the isolated `pi -p` child process. |
| **Hard dependency on `pi-subagents` in `v0.4.1`** | **Drop / Defer** | Unnecessary external runtime assumption and prior cause of async gate stalls ([EVIDENCE.md L117](file:///D:/github_softwares/pi-software-factory/docs/EVIDENCE.md#L117)). |
| **Atomic Jev `noul` questions + truth tables** | **Keep (`v0.4.1`)** | Matches TypeSafe System One design and plugs the null-choice pass bug. |
| **Separate `envFailures` cap (3) + `planVersion` attempt scoping** | **Keep (`v0.4.0a` / `v0.4.1`)** | Fixes infinite timeout loops and post-replan instant blocking. |
| **Curated capped `CONSTRAINTS.md`** | **Keep (`v0.4.2`, tighten cap)** | Cap at 20 rules / 80 lines, human/reviewer-confirmed, injected at `SPEC`/`REVIEW` only; prefer encoding checks in code/tests first. |
| **Read-only parallel `scout` / `researcher` fan-out (`v0.5`)** | **Defer until `v0.4.1` metrics exist** | Sound pattern (Cognition/Anthropic) once single-loop wall time shows exploration is the real bottleneck; use `pi -p --tools read,grep,find,ls`. |
| **Parallel code-writing worktrees & merge node (`v1.0+`)** | **Keep Deferred** | Incompatible with single `.factory/state.json` and local `cwd` / port constraints; only revisit if metrics prove single-writer bottleneck. |

---

## 5. Concrete Code-Level Changes

### A. Decompose [extensions/factory/index.ts](file:///D:/github_softwares/pi-software-factory/extensions/factory/index.ts) & Fix TypeBox Schema
Split `index.ts` (currently 1,093 lines) into:
- `lib/shell.js`: `runShell`, `saveLog`, `tail`, and `runPiPrint(...)` (Windows-safe `process.execPath` runner).
- `lib/jev-gates.js`: `buildReviewState`, `buildBrowserState`, `REVIEW_QUESTIONS`, `BROWSER_QUESTIONS`, `evaluateJevReview`, `evaluateJevBrowser`.
- `extensions/factory/ui.ts`: `doctorLines`, `pickRoleLoop`, `settingsMenu`, `setupWizard`, `updateVendoredSkills`, `handleFactoryCommand` (guarded with `if (!ctx.hasUI)` on every interactive prompt).
- `extensions/factory/actions.ts`: action map `ACTIONS = { status, start, set_spec, run_test, record_verify, record_browser, record_review, record_retro, approve, reset }` + one shared `commitState(cwd, state, ctx)` helper that calls `writeState(cwd, state)` **and** updates `ctx.ui.setStatus` / `ctx.ui.setWidget`.
- `extensions/factory/index.ts` (~120 lines): tool/command/hook registration only.

Replace `Type.Union([Type.Literal(...)])` in `factory_state.parameters` with a Gemini/OpenAI-safe string enum helper (e.g. `StringEnum` from `@mariozechner/pi-ai` / `@earendil-works/pi-ai` or `Type.Unsafe<FactoryAction>({ type: "string", enum: [...] })`), and add `typescript` devDependency + `"typecheck": "tsc --noEmit"` to [package.json](file:///D:/github_softwares/pi-software-factory/package.json) and [.github/workflows/ci.yml](file:///D:/github_softwares/pi-software-factory/.github/workflows/ci.yml).

### B. Fix `replan`, `planVersion`, `envFailures`, and Immutable `baseSha` ([lib/state.js](file:///D:/github_softwares/pi-software-factory/lib/state.js), `actions.ts`)
1. Remove dead `"FIX"` from `ALLOWED.BLOCKED` ([lib/state.js L28](file:///D:/github_softwares/pi-software-factory/lib/state.js#L28)): `BLOCKED: ["SPEC"]`.
2. Add `planVersion: 1` to `state.spec`, `envFailures: []` and `humanApprovals: []` to `state.evidence`, and track `initialDirtySnapshot` (hash map `{ [path]: sha1OfDiffAndFile }` at first `set_spec`) so pre-existing dirty files edited again *during* the ticket are still detected!
3. On `/factory replan`: increment `state.spec.planVersion += 1`, clear `acceptance`, `testCommand`, `verifyCommand`, `ui`, `evidence.redTest = null`, `evidence.greenTest = null`, preserve `fixAttempts` and `envFailures` history, and keep `baseSha` / `baselineDirty` immutable when `set_spec` runs again (`if (!state.spec.baseSha) { ... }`).
4. In `run_test`: remove `params.timeoutMs` override; count attempts filtered by `item.planVersion === state.spec.planVersion` for both `fixAttempts` (max 3) and `envFailures` (max 3) -> `advance(state, "BLOCKED", ...)`.
5. In `writeState` ([lib/state.js L150-L152](file:///D:/github_softwares/pi-software-factory/lib/state.js#L150-L152)): write `${path}.${process.pid}.${Date.now()}.tmp`, verify stage **after** `verifyState`, and retry `renameSync` briefly on Windows `EPERM`/`EBUSY`. Apply the same atomic write to `saveProjectConfig` ([lib/config.js L92](file:///D:/github_softwares/pi-software-factory/lib/config.js#L92)).
6. In `before_agent_start` ([index.ts L1071](file:///D:/github_softwares/pi-software-factory/extensions/factory/index.ts#L1071)): return `undefined` when `loaded.state.stage === "DONE"`.

### C. Atomic TypeSafe Jev Questions + Truth Tables (`lib/jev.js`, `lib/jev-gates.js`)
1. Fix [lib/jev.js L167-L175](file:///D:/github_softwares/pi-software-factory/lib/jev.js#L167-L175): require `payload?.answers && typeof payload.answers === "object"`; check `error?.name === "AbortError" || error?.name === "TimeoutError"` ([L188](file:///D:/github_softwares/pi-software-factory/lib/jev.js#L188)); extend `noulQuestion(instructions, criteria)` to accept `{ true: "...", false: "..." }`.
2. In `lib/jev-gates.js`, send **only** sanitized relevant fields (never `state.evidence` or `cwd`), bundle atomic `noul` questions in one call, and require every expected answer to be a finite probability in `[0, 1]` (otherwise fail `ok: false`):
   - **`review` questions (`REVIEW_QUESTIONS`):**
     - `unresolved_blocker`: `"Does reviewMarkdown identify any defect, regression, or failing check that remains unfixed before merge?"`
     - `missing_criterion`: `"Does reviewMarkdown state or show that any item in acceptanceCriteria is missing, partial, or unverified?"`
     - `diff_scope_or_tamper`: `"Does diffPatch weaken tests, delete assertions, or modify files unrelated to ticketTitle?"`
     - `review_contradicts_diff`: `"Does reviewMarkdown claim clean coverage while diffPatch shows leftover debug code, disabled checks, or missing changes?"`
     - **Truth table:** Fail if any `p >= 0.7`. On `wide` / `irreversible`, also fail/escalate to human confirm if any `0.3 < p < 0.7` (uncertain band).
   - **`browser` questions (`BROWSER_QUESTIONS`):**
     - `all_criteria_exercised`: `"Do verificationNotes describe concrete observed UI outcomes for every item in acceptanceCriteria?"`
     - `runtime_errors_present`: `"Do verificationNotes, consoleErrors, or failedRequests report any console errors, uncaught exceptions, or failed HTTP requests?"`
     - `visual_or_functional_failure`: `"Do verificationNotes report a broken layout, wrong displayed value, or unresponsive control?"`
     - **Truth table:** Fail if `all_criteria_exercised < 0.7` or `runtime_errors_present >= 0.7` or `visual_or_functional_failure >= 0.7` (and fail/escalate on `0.3–0.7` for `wide`/`irreversible`). Attach screenshot image if TypeSafe profile image support is enabled, or explicitly flag non-visual text-only evaluation when proxied.
3. Move `createFollowUpTickets(...)` in `record_review` strictly **after** `if (!gate.ok)` passes.

### D. Uniform `VERIFY`, `git.js`, and `gates.js` Hardening
1. **Uniform `VERIFY` pipeline:** Both `record_verify` and `record_browser` call `auditDiffAndTests(cwd, state)` (`changedFiles`, `testTampering`, `scopeGlobs`) and run `state.spec.verifyCommand` (mandatory for `wide`/`irreversible` and any time `verifyCommand` differs on `contained`). Also run a post-stage non-test diff check at `RED_TEST -> FIX` to catch `bash` edits during `RED_TEST`.
2. **[lib/git.js](file:///D:/github_softwares/pi-software-factory/lib/git.js) fixes:**
   - Pass `--relative` and `--no-renames` and `-z` to `git diff` / `git ls-files`.
   - Fix `dirtyFiles`: `status[0] === "R" || status[0] === "C" || status[1] === "R" || status[1] === "C"`.
   - When `baseSha === null` inside a git repo (unborn `HEAD`), union `git diff --name-only -z --no-renames --relative --`, `--cached`, and `ls-files --others`.
   - In `testTampering`: scan **both** tracked diffs (`git diff --unified=0 --no-renames`) and **untracked new test files** on disk (`readFileSync` if `statSync(...).isFile()`); use `-z --no-renames` on `--name-status`; expand pattern to include `it.skip`, `describe.skip`, `xtest(`, `fit(`, `fdescribe(`, `test.todo`, `#[ignore]`, `@unittest.skip`, `@pytest.mark.skipif`.
   - Include untracked new files (bounded excerpt) in `diffExcerpt` for `record_review` and the independent reviewer brief.
3. **[lib/gates.js](file:///D:/github_softwares/pi-software-factory/lib/gates.js) fixes:**
   - Fix false positive: replace `/\btests\s+0\b/i` with `/^#\s*tests\s+0\b/m`; check `commandError` string regexes only when `exitCode !== 0` and no runner summary exists.
   - Fix false negatives: add `^\s*Ran 0 tests\b`, `\b0 passing\b`, `\b0 examples,\s*0 failures\b`, `Tests:\s*0 total`, `No test modules found`, `Error: no test specified`; reject `pytest` exit `2`/`4` in `RED_TEST`; reject `exitCode === 0` when all tests were skipped (`0 passed` + `>= 1 skipped`); block `; echo`, `|| :`, `--eval`, `python -c`, `--collect-only`, `--listTests` in `validateTestCommand`.
4. **Bash secret path block:** Expand `tool_call` `bash` regex in `index.ts` to also reject `.pi[\\/]agent[\\/]factory[\\/]secret` and `FACTORY_SECRET_FILE`.

### E. Windows-Safe Fresh-Subprocess Independent Review (`v0.4.1`)
Implement `runIndependentReview(cwd, state, config)` in `lib/shell.js`:
```js
// Resolve Pi JS entrypoint to avoid Windows pi.cmd ENOENT / Node 22 EINVAL
const useCurrentEntry = Boolean(process.argv[1] && /pi|coding-agent/i.test(process.argv[1]));
const cmd = useCurrentEntry ? process.execPath : (process.platform === "win32" ? "cmd.exe" : "pi");
const piArgs = [
  ...(useCurrentEntry ? [process.argv[1]] : process.platform === "win32" ? ["/d", "/s", "/c", "pi"] : []),
  "-p",
  "--mode", "json",
  "--no-session",
  "--no-extensions",
  "--tools", "read",
  "--model", reviewerModel,
];
```
Write a scrubbed brief (`.factory/tmp-review-brief.md` containing **only** `ticket`, `acceptance`, `diffStat`, `diffPatch` + untracked files, and `testSummary` — **zero generator conversation history**) and prompt via `stdin` (`"Read .factory/tmp-review-brief.md and write a strict Standards/Spec/Follow-ups/Verdict review to stdout."`), parse `Verdict: PASS|FAIL`, save `.factory/review.md`, and fail closed for `wide`/`irreversible` if exit code != 0 or `Verdict: FAIL`.

### F. CI / Release Fixes
Remove `continue-on-error: true` from [.github/workflows/release.yml](file:///D:/github_softwares/pi-software-factory/.github/workflows/release.yml#L26) (use explicit publish job gating or let auth failures fail the job cleanly) and update [README.md L207](file:///D:/github_softwares/pi-software-factory/README.md#L207) and [skills/factory-fix/SKILL.md](file:///D:/github_softwares/pi-software-factory/skills/factory-fix/SKILL.md) / [skills/factory-review/SKILL.md](file:///D:/github_softwares/pi-software-factory/skills/factory-review/SKILL.md) in lockstep with `v0.4.1`.

---

## 6. Cited Sources (Verified via Live Web Research & Codebase Inspection)

1. **Anthropic — *Building Effective Agents*** (`anthropic.com/research/building-effective-agents`): Recommends composable single-loop evaluator-optimizer patterns with deterministic checks over premature complex orchestration.
2. **Anthropic — *Harness Design for Long-Running Application Development*** (`anthropic.com/engineering/harness-design-long-running-apps`): Demonstrates that same-context agents suffer confirmation bias and premature victory ("context anxiety"); effective harnesses isolate a **fresh-context skeptical evaluator** starting at default-FAIL with concrete artifact/browser checks.
3. **Cognition Labs — *Don't Build Multi-Agents*** (`cognition.ai/blog/dont-build-multi-agents` / `cognition.com`): Shows parallel code-writing subagents suffer context fragmentation and conflicting implicit decisions; favors single linear contexts and read-only exploration over parallel writers.
4. **Loop Engineering & Agent Harnesses (Pragmatic Engineer / Boris Cherny / Addy Osmani):** Confirms single loops anchored to git/disk state and deterministic test backpressure beat bespoke graph frameworks for bounded tasks.
5. **TypeSafe System One & Jev (`docs.typesafe.ai/introduction`, `docs.typesafe.ai/concepts/system-one`, `typesafe.ai/blog/jev-1-14`, `typesafe-ai` patterns):** Confirms `Jev` (`jev-1.14` / `jev-latest`) evaluates atomic `noul`/`choice`/`score` questions over clean relevant `state` in one bundled `/systemone` request, returning calibrated probabilities (`noul` uses `[0,1]` with `0.3`/`0.7` undecided bands; `confidence` on `choice`/`score` measures distribution concentration, not correctness; arithmetic and decision tables belong in code).
6. **Zero-Test Exit Semantics & Reward Hacking:** Verified across primary runner docs/discussions (`pytest.org`, `deno.com`, Python `unittest`, Node `node --test`, `vitest`/`jest` `--passWithNoTests`): `node --test`, `unittest`, `rspec`, and `--passWithNoTests` exit `0` on 0 tests; `pytest` exits `5` on 0 collected tests and `2`/`4` on collection errors; `deno test` exits `1` on `No test modules found`. Robust gates must inspect parsed pass counts and snapshots/diffs rather than shell exit code alone.
7. **Memory Bloat & HITL Blast Radius (`Shinn et al., Reflexion` arXiv; `CLAUDE.md` bloat analyses; Arthur AI / Section AI HITL governance):** Unbounded reflection/rule files dilute instruction adherence past ~100–200 lines ("dumb zone") and accumulate stale heuristics; gating should scale with **Blast Radius x Reversibility** (programmatic guardrails for reversible wide changes, hard human gates reserved for irreversible actions to avoid reviewer fatigue).
8. **Pi Extension API & Windows Behavior (`github.com/earendil-works/pi`, `@earendil-works/pi-coding-agent`):** Confirms `pi -p` (print mode), `--no-session`, `--no-extensions`, `--tools`, `--mode json`, `ExtensionAPI.setModel(model)` (updates session model without clearing conversation bias), `pi.sendUserMessage` (fails/exits early in `-p` mode), `StringEnum` vs `Type.Union` schema compatibility on Gemini, and Windows `spawn` `ENOENT`/`EINVAL` pitfalls on `.cmd` shims.
9. **Note on X threads (`x.com/k1rallik/status/2122355711414038533`, `x.com/6AW0RON0k/status/2127790992392585441`):** Direct post bodies could not be retrieved via live web search; the summarized claims (loops vs graphs, gates, retry caps, blast radius, learning edges) were evaluated directly against the primary engineering sources above.

---

## 7. Smaller First Slice

Do **not** start `v0.4.1` on top of the current 1,093-line `index.ts` and broken `replan` / `record_browser` / `jevGate` paths. Sequence as:

1. **`v0.4.0a` (Immediate Patch + Decomposition — 1 PR):**
   - Decompose `extensions/factory/index.ts` into `lib/shell.js`, `lib/jev-gates.js`, `extensions/factory/ui.ts`, `extensions/factory/actions.ts`, and slim `index.ts` (~120 lines).
   - Fix `C2` (`planVersion`-scoped `fixAttempts` + `envFailures` cap + immutable `baseSha` across replan), `C3` (uniform `VERIFY` checks in `record_browser`), `C4` (reject `choice === null` in `jevGate` + move `createFollowUpTickets` after gate pass), `H1`/`H2` (`git.js` untracked tests / `--no-renames` / `--relative` + `gates.js` false positive/negative fixes), `H4` (`StringEnum` + `tsc --noEmit` in CI), and remove `continue-on-error: true` from `release.yml`.
2. **`v0.4.1` (Risk Tiers + Independent Subprocess Review + Atomic Jev):**
   - Add `risk` + `scopeGlobs` to `set_spec`, `irreversible` human approvals (with fail-closed `!ctx.hasUI` handling), fresh `pi -p --no-extensions --no-session --tools read` subprocess reviewer, atomic Jev `noul` truth tables, and updated `factory-fix`/`factory-review` skills.
3. **`v0.4.2` (Curated Learning Edge):**
   - Human/reviewer-confirmed `CONSTRAINTS.md` (capped at 20 rules / 80 lines, injected at `SPEC`/`REVIEW`).
4. **`v0.5` (Read-Only Scouts Only):**
   - Only after collecting `v0.4.1` metrics (`false-pass rate`, `retries/ticket`, `wall time`, `review defect rate`).

---

## 8. Package-Specific Risks

- **Same-model / shared-context review:** Until `v0.4.1` replaces self-review with the isolated `pi -p` child process on `wide`/`irreversible`, [factory-review/SKILL.md](file:///D:/github_softwares/pi-software-factory/skills/factory-review/SKILL.md#L8-L10) evaluates its own edits in the generator's context window, and `roles.reviewer` remains display-only prose.
- **Shell writes & local HMAC secret:** [index.ts L1034](file:///D:/github_softwares/pi-software-factory/extensions/factory/index.ts#L1034) only regex-filters `.factory/state.json` and `.factory/config.json` in `bash`; shell commands can still write source/test files in `RED_TEST` or read `~/.pi/agent/factory/secret` ([state.js L8-L9](file:///D:/github_softwares/pi-software-factory/lib/state.js#L8-L9)). Posix `0o600` on `writeFileSync` does not lock NTFS permissions on Windows. Post-stage `git diff` verification at `RED_TEST` exit and `VERIFY` is the effective programmatic check.
- **Windows `bash`, `.cmd` spawning, and file locks:** `runShell` executes under `cmd.exe`, where POSIX shell syntax in repo scripts (`FOO=1`, `;`, `head`, `tail`) fails; future `pi -p` spawning will hit `ENOENT`/`EINVAL` if calling `"pi"` directly instead of `process.execPath` + `process.argv[1]`; `writeState` fixed-name `.tmp` + `renameSync` ([state.js L150-L152](file:///D:/github_softwares/pi-software-factory/lib/state.js#L150-L152)) is vulnerable to Windows Defender/watcher `EPERM`/`EBUSY` transient locks.
- **npm distribution & CI gaps:** [release.yml L26](file:///D:/github_softwares/pi-software-factory/.github/workflows/release.yml#L26) silently swallows `npm publish` failures (`continue-on-error: true`), so `pi-software-factory-gated` on npm can silently lag behind GitHub tags; unpinned `*` peerDependencies in [package.json](file:///D:/github_softwares/pi-software-factory/package.json#L47-L50) have no `tsc --noEmit` check in [ci.yml](file:///D:/github_softwares/pi-software-factory/.github/workflows/ci.yml).
- **Pi extension API & session risks:** `Type.Union([Type.Literal(...)])` on `action` risks tool-schema rejection on Gemini/strict providers; `/factory fix` uses `pi.sendUserMessage`, which does not work in `-p` print mode; double-installing the package causes a `factory_state` name collision; and `before_agent_start` continues injecting old `DONE` ticket state until `/factory reset`.
