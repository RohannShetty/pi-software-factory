
# AGY audit #3 — v0.5.1 and the next release

**Superseded by v0.5.2.** This is the historical audit; see [release evidence](EVIDENCE.md#15-released-v052).

- Auditor: `agy` 1.5.22
- Model: `gemini-4-hydrogen-xhigh` (maximum reasoning)
- Agent: `thermo-nuclear-code-quality-review-subagent`
- Mode: sandboxed, read-only
- Date: 2026-12-03
- Brief: `docs/AGY-AUDIT-BRIEF-3.md`
- Outcome: **v0.5.1 is not release-ready.** Three live deadlocks/bypasses and two
  broken integrations are confirmed; the next release plan below is the response.

The claude-mem outage notice at the start of the raw output was removed; it is
not part of the audit.

> **Correction after the audit:** OpenRouter is **not** part of this project's
> stack. The audit's “update OpenRouter” recommendation is rejected. The
> supported Jev providers are TypeSafe (Pi `typesafe`) and OpenCode Go (Pi
> `opencode-go`); `opencode-zen` is only a legacy alias. The Vercel URL was
> corrected in the optional, non-auto-detected profile.

---

# Architecture, Code Quality & Process Audit: `pi-software-factory` (`v0.5.1` + `v0.5.2`/`v0.6.0`/`v0.7.0` Plan)

## 1. Verdict

**`v0.5.1` is structurally improved over `v0.4.0` (`index.ts` decomposed to 161 lines, baseline diff/replan/Jev-null regressions fixed), but it is still broken in enforcement and state recovery: it is underbuilt on state-machine recoverability and adversarial gate closure, and broken on three live runtime integrations.**

Specifically:
1. **`v0.5.1` fails closed on the wrong paths and fails open on the right ones.** Once `VERIFY` or `REVIEW` rejects a ticket (test tampering, failing `verifyCommand`, Jev rejection, or independent reviewer `FAIL`), the state machine **deadlocks** because source/test edits are locked in `VERIFY`/`REVIEW` and there is **no transition back to `FIX`**. Conversely, an agent can **escape** `BLOCKED` or downgrade `risk: "irreversible"` via LLM-callable `factory_state action=reset`, a second `set_spec` call at `SPEC`, `powershell` on Windows, or editing `~/.pi/agent/factory/config.json` / `secret` during `FIX`.
2. **All 12 self-review hypotheses are directionally confirmed** (with two important nuances on #9 and #12: #12's claim that `tsc --noEmit` *"cannot run on the host"* is **falsified** — running `tsc` against the code right now already catches a real TypeScript bug in [actions.ts](file:///D:/github_softwares/pi-software-factory/extensions/factory/actions.ts#L255), and Pi omits `devDependencies` on install; #9 needs a single-model fallback rather than an unconditional hard block).
3. **New confirmed bugs beyond the 12 hypotheses:**
   - **Node 26 zero-test evasion:** On Node `v26.14.0`, `node --test` outputs `ℹ tests 0` and `ℹ pass 0`, bypassing both `/^#\s*tests\s+0\b/im` and `/\b0 passed\b/i` in [lib/gates.js](file:///D:/github_softwares/pi-software-factory/lib/gates.js#L58-L82).
   - **Broken Vercel Jev profile:** [lib/jev.js](file:///D:/github_softwares/pi-software-factory/lib/jev.js#L24-L29) posts to `/v1/systemone` instead of Vercel AI Gateway's actual `/typesafe/v1/systemone` path.
   - **Skipped review prints as `PASS`:** [lib/state.js](file:///D:/github_softwares/pi-software-factory/lib/state.js#L261) prints `"PASS"` when `independentReview` is `{ ok: true, skipped: true }`.
   - **Windows `CreateProcessW` 32 KB cliff:** [lib/review.js](file:///D:/github_softwares/pi-software-factory/lib/review.js#L66-L78) passes up to ~28 KB of diff + review prompt in CLI `argv` instead of `stdin`.
   - **Duplication & monolith:** [extensions/factory/state-tool.ts](file:///D:/github_softwares/pi-software-factory/extensions/factory/state-tool.ts#L72-L516) is a 516-line procedural chain with ~45 lines of copy-pasted `VERIFY` logic across `record_verify` and `record_browser`.
4. **Roadmap verdict (`v0.5.2` / `v0.6.0` / `v0.7.0`):** The sequence is **right**, provided `v0.5.2` is tightened to close the newly confirmed bypasses/deadlocks first (and drops "reviewer-confirmed" auto-append to `CONSTRAINTS.md`), `v0.6.0` adds a tiny metrics ledger first (since no ticket metrics are persisted today) and tests Pi's native `codemode` before spawning N subprocesses, and `v0.7.0` stays strictly deferred.

---

## 2. Self-Review Hypotheses: Confirmed vs. Falsified

| # | Hypothesis | Status | Evidence & Nuance |
|---|---|---|---|
| 1 | `jevGate` disabled bypass on `wide`/`irreversible` | **Confirmed** | [lib/jev-gates.js:17-19](file:///D:/github_softwares/pi-software-factory/lib/jev-gates.js#L17-L19) returns `{ ok: true, skipped: true }` before checking `state.spec.risk` (`L67`). Also skips pushing to `state.evidence.jev`, and `L86` lets `gateOnInsufficientEvidence: false` bypass browser failure on `wide`/`irreversible`. |
| 2 | `FACTORY_INDEPENDENT_DISABLED=1` bypasses `wide`/`irreversible` | **Confirmed** | [lib/review.js:54-56](file:///D:/github_softwares/pi-software-factory/lib/review.js#L54-L56) returns `{ ok: true, skipped: true }`, and `independentReview` is *only* called for `wide`/`irreversible` ([state-tool.ts:448](file:///D:/github_softwares/pi-software-factory/extensions/factory/state-tool.ts#L448)). Compounding bug: [state.js:261](file:///D:/github_softwares/pi-software-factory/lib/state.js#L261) renders `{ ok: true, skipped: true }` as `"PASS"`. |
| 3 | Zero-test loop in `FIX` | **Confirmed** | [state-tool.ts:240-250](file:///D:/github_softwares/pi-software-factory/extensions/factory/state-tool.ts#L240-L250) returns without incrementing `envFailures` or `fixAttempts`, and erroneously writes `state.evidence.greenTest = evidence` first (`L240`), causing `summary()` to show `Green test: passed` while stuck in `FIX`. |
| 4 | Zero-test / passing loop in `RED_TEST` | **Confirmed** | [state-tool.ts:213-233](file:///D:/github_softwares/pi-software-factory/extensions/factory/state-tool.ts#L213-L233) returns early on both `analysis.zeroTests` and `result.exitCode === 0` without recording any failure or budget decrement. |
| 5 | `CONSTRAINTS.md` is write-only | **Confirmed** | Written only in [state-tool.ts:46-70](file:///D:/github_softwares/pi-software-factory/extensions/factory/state-tool.ts#L46-L70). Never read by [lib/prompt.js](file:///D:/github_softwares/pi-software-factory/lib/prompt.js), [lib/init.js](file:///D:/github_softwares/pi-software-factory/lib/init.js), or [ui.ts:20-55](file:///D:/github_softwares/pi-software-factory/extensions/factory/ui.ts#L20-L55). |
| 6 | Learning edge is worker-controlled | **Confirmed (+ injection bug)** | Worker supplies `constraint` directly to `record_retro` ([state-tool.ts:498-509](file:///D:/github_softwares/pi-software-factory/extensions/factory/state-tool.ts#L498-L509)) with no human/reviewer confirmation and no newline check (allowing `\n- ...` multi-rule injection under 160 chars). |
| 7 | `extractJson` is fragile | **Confirmed** | [lib/review.js:3-13](file:///D:/github_softwares/pi-software-factory/lib/review.js#L3-L13) slices `indexOf("{")` to `lastIndexOf("}")`; any `{` or `}` in assistant reasoning/code snippets breaks `JSON.parse`. (Nuance: `pi -p` text mode emits only assistant text, not raw tool stdout, per Pi's `print-mode.js:163`, so tool output won't leak, but model prose still breaks it.) |
| 8 | `--tools read,bash` lets reviewer mutate repo / read secrets | **Confirmed** | [lib/review.js:73-76](file:///D:/github_softwares/pi-software-factory/lib/review.js#L73-L76) combines `--no-extensions` (disabling the factory's `tool_call` guard!) with `--tools read,bash`, and [state-tool.ts:448-491](file:///D:/github_softwares/pi-software-factory/extensions/factory/state-tool.ts#L448-L491) never re-checks `changedFiles` after `independentReview`. `--tools read,grep,find,ls` covers cross-file reads safely without `bash`. |
| 9 | Reviewer can be same model as worker | **Confirmed (nuanced)** | [state-tool.ts:451](file:///D:/github_softwares/pi-software-factory/extensions/factory/state-tool.ts#L451) never checks `ctx.model` or `config.roles.worker` (indeed [EVIDENCE.md:195](file:///D:/github_softwares/pi-software-factory/docs/EVIDENCE.md#L195) smoked `deepseek-v4.1-flash` as reviewer). Research confirms same-model self-preference bias, *but* hard-failing when a user only has 1 configured model locks them out of `wide`/`irreversible`. |
| 10 | `/factory approve` evidence & RPC/agent spoofing | **Confirmed (+ worse bypass)** | [actions.ts:180](file:///D:/github_softwares/pi-software-factory/extensions/factory/actions.ts#L180) records only `{ at, by: "human", note }` — no `planVersion`, `specDigest`, or `ctx.mode`. Pi's `sendUserMessage` defaults `expandPromptTemplates: false` (safe against in-extension slash spoofing), *but* `ctx.hasUI` is `true` in `--mode rpc` (a `bash`-capable process could drive `pi --mode rpc` stdin), and an agent can skip `/factory approve` directly via a second `set_spec` call or `action: "reset"`. |
| 11 | Workflow / distribution gaps | **Confirmed (+ release workflow bug)** | `peerDependencies` (`"*"`) and `pi` manifest match Pi's spec, *but* [README.md:28](file:///D:/github_softwares/pi-software-factory/README.md#L28) advertises `pi install npm:pi-software-factory-gated@0.5.1` even though npm is unpublished, and [release.yml:22](file:///D:/github_softwares/pi-software-factory/.github/workflows/release.yml#L22) uses `if: always()`, attempting release upload even if `npm test` fails. |
| 12 | No `tsc --noEmit`; *"cannot run on the host"* | **Falsified as impossible; confirmed missing** | Pi's `package-manager.js` explicitly installs packages with `--omit=dev`. Putting `@earendil-works/pi-coding-agent`, `typebox`, `@types/node`, and `typescript` in `devDependencies` (keeping `"*"` in `peerDependencies`) makes `tsc --noEmit` work cleanly in both CI and local dev. Running `tsc` (v7.0.2) right now **already fails** at [actions.ts:255](file:///D:/github_softwares/pi-software-factory/extensions/factory/actions.ts#L255). |

---

## 3. Findings by Severity (Code Quality, Correctness & Security)

Findings are ordered per the structural maintainability priority bar (structural regressions & live deadlocks/bypasses first, then spaghetti/duplication, boundary/type leaks, and legibility).

### Critical (Live Deadlocks, Gate Bypasses & Runtime Breakage)

#### C1. State-Machine Deadlock: `VERIFY` and `REVIEW` Lock Edits with No Return Path to `FIX`
- **Where:** [lib/state.js:23-33](file:///D:/github_softwares/pi-software-factory/lib/state.js#L23-L33), [lib/gates.js:167-174](file:///D:/github_softwares/pi-software-factory/lib/gates.js#L167-L174), [extensions/factory/state-tool.ts:295-353, 402-432, 462-487](file:///D:/github_softwares/pi-software-factory/extensions/factory/state-tool.ts#L295-L353), [extensions/factory/actions.ts:130](file:///D:/github_softwares/pi-software-factory/extensions/factory/actions.ts#L130).
- **Mechanism:** Once `run_test` passes in `FIX`, `state` advances to `VERIFY`. In both `VERIFY` and `REVIEW`, `checkEditAllowed` blocks **all** `edit`/`write` calls to source and test files (`L171-L174`). Meanwhile, `ALLOWED` (`lib/state.js:29-30`) allows only `VERIFY -> REVIEW` and `REVIEW -> RETRO`, and `/factory replan` rejects any stage except `BLOCKED` (`actions.ts:130`).
  - If `testTampering` finds a `.skip()`, `verifyCommand` (the full suite!) fails, Jev rejects `browser`/`review`, or `independentReview` returns `FAIL`, `record_verify`/`record_browser`/`record_review` keeps the stage in `VERIFY` or `REVIEW` and tells the agent *"Restore the test coverage"* / *"Independent review failed"*.
  - The agent is **mathematically trapped**: it cannot edit tests or source to fix the failure, and cannot `/factory replan`. The only exits are `/factory reset` (destroying all evidence) or bypassing via `bash`.
- **Why it escaped tests:** Every E2E run in [tests/load.test.js](file:///D:/github_softwares/pi-software-factory/tests/load.test.js) and [docs/EVIDENCE.md](file:///D:/github_softwares/pi-software-factory/docs/EVIDENCE.md) passed `VERIFY` and `REVIEW` on the first try.

#### C2. Live Bypass: Agent Can Wipe Locks via `factory_state action=reset` or Downgrade `irreversible` via Re-calling `set_spec`
- **Where:** [extensions/factory/index.ts:69](file:///D:/github_softwares/pi-software-factory/extensions/factory/index.ts#L69), [extensions/factory/state-tool.ts:78-81, 97-154](file:///D:/github_softwares/pi-software-factory/extensions/factory/state-tool.ts#L78-L154).
- **Mechanism (two independent exploits):**
  1. `factory_state` exposes `action: "reset"` directly to the LLM (`index.ts:69`, `state-tool.ts:78-81`), calling `resetState(cwd)` with **no confirmation and no stage/tamper check**. An agent stuck in `BLOCKED`, `tampered`, or waiting at `SPEC` for `/factory approve` can call `reset`, `start`, and `set_spec(risk="contained")` to erase the lock and resume editing.
  2. In `SPEC` (after `set_spec(risk="irreversible")` pauses for `/factory approve` at `L139-L149`), `set_spec` remains callable (`L98`: `state.stage !== "TRIAGE" && state.stage !== "SPEC"`). Calling `set_spec` a second time with `risk: "contained"` overwrites `state.spec.risk` (`L124`) and immediately executes `advance(state, "RED_TEST")` (`L151`) with **zero human approval**.

#### C3. Live Bypass: Node 26 `node --test` Zero-Test and All-Skipped Output Evades `analyzeTestOutput`
- **Where:** [lib/gates.js:57-86](file:///D:/github_softwares/pi-software-factory/lib/gates.js#L57-L86).
- **Reproduced on host (`Node v26.14.0`):** Running `node --test "tests/nonexistent-*.test.js"` outputs:
  ```text
  ℹ tests 0
  ℹ suites 0
  ℹ pass 0
  ...
  EXIT=0
  ```
  `ZERO_TEST_PATTERNS` checks `/^#\s*tests\s+0\b/im` (`L58`, TAP `#` prefix only), and the all-skipped check (`L82`) checks `/\b0 passed\b/i` instead of Node's `ℹ pass 0`. On this package's own Node 26 runtime, a `node --test` run with zero tests or all-skipped tests returns `{ zeroTests: false, commandError: false }` and advances `FIX -> VERIFY`. (Plus [state-tool.ts:213-250](file:///D:/github_softwares/pi-software-factory/extensions/factory/state-tool.ts#L213-L250) fails to cap `zeroTests`/passing runs in `RED_TEST`/`FIX` and writes `greenTest` prematurely on `L240`.)

#### C4. Live Bypass: `FACTORY_JEV_DISABLED`, `config.jev.enabled: false`, and `FACTORY_INDEPENDENT_DISABLED` Pass `wide`/`irreversible` Gates Open
- **Where:** [lib/jev-gates.js:17-19, 86](file:///D:/github_softwares/pi-software-factory/lib/jev-gates.js#L17-L19), [lib/review.js:54-56](file:///D:/github_softwares/pi-software-factory/lib/review.js#L54-L56), [lib/state.js:261](file:///D:/github_softwares/pi-software-factory/lib/state.js#L261).
- **Mechanism:** Confirmed hypotheses #1 and #2. Furthermore, [lib/gates.js:122](file:///D:/github_softwares/pi-software-factory/lib/gates.js#L122) and [index.ts:99-109](file:///D:/github_softwares/pi-software-factory/extensions/factory/index.ts#L99-L109) leave `~/.pi/agent/factory/config.json` (which sets `jev.enabled`!) and `~/.pi/agent/factory/secret` unprotected against `edit`/`write` during `FIX`, and ignore Pi 1.7.0's built-in Windows `powershell` tool (`isToolCallEventType("powershell", event)`).

#### C5. Broken Live Integration: `vercel` Jev Profile Uses the Wrong URL Path
- **Where:** [lib/jev.js:24-29, 126](file:///D:/github_softwares/pi-software-factory/lib/jev.js#L24-L29), [README.md:112](file:///D:/github_softwares/pi-software-factory/README.md#L112).
- **Evidence:** `lib/jev.js:25` sets `vercel.baseUrl = "https://ai-gateway.vercel.sh/v1"`, so `askJev` (`L126`) posts to `https://ai-gateway.vercel.sh/v1/systemone`. Both live Vercel AI Gateway docs and Pi 1.7.0's own `@earendil-works/pi-ai` (`dist/providers/vercel-ai-gateway.js` and `data/vercel-ai-gateway.json`) confirm System One is served at **`https://ai-gateway.vercel.sh/typesafe/v1/systemone`**. Every Vercel-profile Jev call fails. (Similarly, Pi 1.7.0's OpenCode provider ID is `opencode` / `OPENCODE_API_KEY`, whereas `lib/jev.js:12-17` assumes `OPENCODE_ZEN_API_KEY` or `OPENCODE_API_KEY`, and OpenRouter defaults to older `typesafe/jev-1.13` instead of `typesafe/jev-1.14` / `~typesafe/jev-latest`.)

---

### High (Structural Regressions, Missed Code-Judo, Windows & Protocol Flaws)

#### H1. Structural & Code-Judo Regression: `state-tool.ts` (516 Lines) Monolith + Duplicated `VERIFY` Flow + Redundant `lib/jev.js` Client
- **Where:** [extensions/factory/state-tool.ts:72-516](file:///D:/github_softwares/pi-software-factory/extensions/factory/state-tool.ts#L72-L516), [lib/jev.js:1-207](file:///D:/github_softwares/pi-software-factory/lib/jev.js#L1-L207).
- **Evidence:**
  1. Decomposing `index.ts` in v0.5.0 simply pushed the 444-line `if (params.action === ...)` monolith into `state-tool.ts`.
  2. `record_verify` (`L293-L355`) and `record_browser` (`L372-L416`) copy-paste `changedFiles` -> `testTampering` -> `verifyCommand` -> `saveLog` -> `analyzeTestOutput` (~45 lines duplicated), already drifting in how `commandVerify` is written (`L341, 357` vs `L393`).
  3. **Code-judo opportunity on Jev:** Pi 1.7.0's `ctx.modelRegistry` already ships `getAvailableOfType("classifier")` and `classify(model, context, options)` (handling OAuth, `~/.pi/agent/auth.json`, TypeSafe, OpenRouter, OpenCode, Vercel AI Gateway `/typesafe/v1`, Cloudflare, OpenAI Decisions, and screenshot image encoding via `assets` / `state-image-urls`). `lib/jev.js` hand-rolls a buggy subset of Pi's built-in client. Delegating to `ctx.modelRegistry.classify` when running inside Pi (keeping a tiny fixed `fetch` fallback for unit tests) deletes profile/auth drift and unlocks multimodal screenshot evaluation.

#### H2. Independent Reviewer Subprocess Risks: Windows `ENAMETOOLONG`, Fragile JSON Parse, Untracked File Blind Spot, `bash` Exposure & Prompt Pollution
- **Where:** [lib/review.js:3-13, 66-89](file:///D:/github_softwares/pi-software-factory/lib/review.js#L3-L89), [extensions/factory/state-tool.ts:18-44, 448-466](file:///D:/github_softwares/pi-software-factory/extensions/factory/state-tool.ts#L18-L44), [lib/git.js:75-80](file:///D:/github_softwares/pi-software-factory/lib/git.js#L75-L80).
- **Evidence:**
  1. `args` embeds `prompt` (`reviewText` up to 8k + `diff` up to 16k + acceptance + changed files) directly in CLI `argv`. Windows `CreateProcessW` has a hard **32,767-character** limit — large `wide` reviews fail with `spawn ENAMETOOLONG` before Pi starts. (Pi's `dist/main.js` `readPipedStdin()` supports piping prompts via `stdin`!)
  2. `extractJson` (`L3-L13`) breaks on any `{` or `}` in prose.
  3. `--tools read,bash` + `--no-extensions` lets a prompt-injected diff run arbitrary shell commands and mutate files unobserved (`record_review` never re-checks `changedFiles`); missing `--no-skills --no-prompt-templates --no-themes --no-context-files` leaks repo `AGENTS.md` and worker skills into the cold review.
  4. `diffExcerpt` (`lib/git.js:75-80`) uses `git diff`, which emits **0 bytes for untracked new files** — hiding brand-new files from both Jev and the reviewer's inline diff. Also `testTampering` (`lib/git.js:88, 110`) spreads `...tests` into `git` CLI args (same Windows `ENAMETOOLONG` risk on huge test suites) and misses `pytest.skip(`, `it.todo(`, and `test.fixme(`.
  5. `state-tool.ts:455-461` fails to record `model` or `sessionModel` (`ctx.model`), making same-model vs cross-model reviews impossible to audit from `state.json`.

#### H3. Type-Safety Regression & Missing `tsc --noEmit` Gate
- **Where:** [extensions/factory/actions.ts:255](file:///D:/github_softwares/pi-software-factory/extensions/factory/actions.ts#L255), [extensions/factory/index.ts:94](file:///D:/github_softwares/pi-software-factory/extensions/factory/index.ts#L94), [extensions/factory/state-tool.ts:443, 488, 496](file:///D:/github_softwares/pi-software-factory/extensions/factory/state-tool.ts#L443), [extensions/factory/ui.ts:12](file:///D:/github_softwares/pi-software-factory/extensions/factory/ui.ts#L12), [package.json:47-55](file:///D:/github_softwares/pi-software-factory/package.json#L47-L55), [.github/workflows/ci.yml](file:///D:/github_softwares/pi-software-factory/.github/workflows/ci.yml).
- **Evidence:** Running `tsc --noEmit` (v7.0.2) right now reports `error TS2345` at `actions.ts:255` (`any[]` not assignable to `never[]` inferred from `lib/prompt.js:54`'s untyped `{ created = [], existing = [] }`). Similarly, `lib/shell.js:9` returns `type: string` instead of `"text"` for `AgentToolResult` at `index.ts:94`, `state-tool.ts` uses `as any` to mask missing JSDoc on `lib/gates.js`, and `ui.ts:12` casts `(ctx as any).modelRegistry` unnecessarily.

#### H4. Learning Edge Is Write-Only, Unconfirmed, and Vulnerable to Multi-Bullet Injection
- **Where:** [extensions/factory/state-tool.ts:46-70, 498-509](file:///D:/github_softwares/pi-software-factory/extensions/factory/state-tool.ts#L46-L70), [lib/prompt.js](file:///D:/github_softwares/pi-software-factory/lib/prompt.js), [lib/init.js](file:///D:/github_softwares/pi-software-factory/lib/init.js), [extensions/factory/ui.ts:20-55](file:///D:/github_softwares/pi-software-factory/extensions/factory/ui.ts#L20-L55).
- **Evidence:** Confirmed hypotheses #5 and #6, plus `appendConstraint` (`L60-L66`) checks `rule.length <= 160` without rejecting `\r`/`\n`, letting a single call append multiple `- ...` rules past the 30-rule cap.

#### H5. `jevGate` Uses Compound `choiceQuestion` Without Images or Length Bounds
- **Where:** [lib/jev-gates.js:21-53](file:///D:/github_softwares/pi-software-factory/lib/jev-gates.js#L21-L53).
- **Evidence:** Still sends one compound `choice` question per gate (contradicting `AGY-AUDIT-2.md` C4 and TypeSafe's atomic-question design) and never sends browser screenshots, judging `record_browser` purely from the worker's prose `notes` while truncating neither `ticket` nor `acceptance` against Jev 1.14's 32k/64k limits.

---

### Medium (Distribution, UI Consistency, Windows Hygiene & Test Coverage)

#### M1. CI/Release & Docs Drift
- [.github/workflows/release.yml:22](file:///D:/github_softwares/pi-software-factory/.github/workflows/release.yml#L22): `if: always()` runs the GitHub Release step even if `npm test` fails.
- [README.md:28, 181](file:///D:/github_softwares/pi-software-factory/README.md#L28): instructs users to install `npm:pi-software-factory-gated@0.5.1`, which is unpublished and fails 404.
- [README.md:112](file:///D:/github_softwares/pi-software-factory/README.md#L112): lists wrong Vercel endpoint `/v1/systemone`.

#### M2. Unprotected Global Config, UI Pattern Drift & `validateTestCommand` Gaps
- [lib/gates.js:14](file:///D:/github_softwares/pi-software-factory/lib/gates.js#L14): `UI_PATTERNS` omits `frontend` and `web` (even though [lib/init.js:98](file:///D:/github_softwares/pi-software-factory/lib/init.js#L98) detects both as UI surfaces!).
- [lib/gates.js:36, 48-51](file:///D:/github_softwares/pi-software-factory/lib/gates.js#L36): `validateTestCommand` still allows `npm test || ls`, `node -p`, `py -c`, `sh -c true`, `cargo test -- --list`, `go test -list .`.
- [lib/config.js:95-97](file:///D:/github_softwares/pi-software-factory/lib/config.js#L95-L97): `saveProjectConfig` still lacks the Windows `EPERM`/`EBUSY` retry loop added to `writeState`, and `writeState` (`lib/state.js:165-178`) leaks orphaned `.tmp` files if `renameSync` fails.

#### M3. Stale UI Status/Widget, Shell-Escaped `update-vendor`, & Zero Unit Tests for `review.js` / `jev-gates.js`
- `state-tool.ts` and `actions.ts` (`replan`/`approve`) never refresh `ctx.ui.setStatus`/`setWidget` after transitions, leaving Pi's status bar stale.
- [extensions/factory/actions.ts:106-118](file:///D:/github_softwares/pi-software-factory/extensions/factory/actions.ts#L106-L118): `/factory resume` sends the full initial kickoff prompt even when `stage` is `VERIFY`, `REVIEW`, `BLOCKED`, or `DONE`.
- [extensions/factory/ui.ts:246](file:///D:/github_softwares/pi-software-factory/extensions/factory/ui.ts#L246): ``runShell(`node "${script}"...`)`` breaks if the package install path contains `$` (e.g., `C:\Users\$hetty\...` when run under Git Bash/sh, because `"$hetty"` expands to empty string).
- `tests/` has **0 tests** covering `lib/review.js`, `lib/jev-gates.js`, `appendConstraint`, or `record_review` failure paths.

---

## 4. Keep / Drop / Defer per Plan Item

| Plan Item | Decision | Rationale & Required Adjustment |
|---|---|---|
| **v0.5.2 #1:** Fail closed on disabled/unavailable Jev & independent review for `wide`/`irreversible`; keep `contained` advisory | **Keep (tighten)** | Remove `FACTORY_INDEPENDENT_DISABLED` bypass completely from `lib/review.js` (test with stub `FACTORY_PI_ENTRY`). Fix `summary()` skipped-vs-PASS bug, `vercel` URL, and add `VERIFY -> FIX` / `REVIEW -> FIX` transitions so fail-closed rejections don't deadlock the ticket. Also block `set_spec` risk downgrades and remove `action=reset` from the LLM tool. |
| **v0.5.2 #2:** Cap zero-test & invalid red runs with env-failure budget | **Keep (fix Node 26 bug first)** | Fix `analyzeTestOutput` for Node 26's `ℹ tests 0` / `ℹ pass 0` first; stop writing `greenTest` on `zeroTests`; charge `zeroTests` (`RED_TEST`/`FIX`) and `exitCode === 0` (`RED_TEST`) to `envFailures` (limit 3 -> `BLOCKED`). |
| **v0.5.2 #3:** Read `CONSTRAINTS.md` in kickoff/context; create in `init`; show in `doctor` | **Keep (scope injection)** | Read active rules in `buildKickoffPrompt`, `reviewPrompt`, and `SPEC`/`REVIEW` `before_agent_start` (not `FIX`/`VERIFY` turns to avoid prompt bloat). Show count (`N/30`) in `doctorLines`. |
| **v0.5.2 #4:** Human-confirmed `/factory learn <rule>` or *"reviewer-confirmed"*; stop auto-append from `record_retro` | **Keep `/factory learn`; Drop "reviewer-confirmed"** | Let `record_retro` store an optional single-line `proposedConstraint` (no `\r`/`\n`), and require interactive human confirmation via `/factory learn` (`ctx.hasUI` + `ctx.ui.confirm`, failing closed headless). Drop "reviewer-confirmed" auto-append to avoid LLM rule bloat. |
| **v0.5.2 #5:** Harden reviewer protocol (sentinel, stricter parser, read-only tools) | **Keep (expand)** | Use `--tools read,grep,find,ls` + `--no-skills --no-prompt-templates --no-themes --no-context-files`, pipe prompt over `stdin` (fixes Windows 32 KB limit), use strict sentinel line `FACTORY_REVIEW_JSON: {...}` (or `--mode json`), include untracked files in diff brief, and record/warn on `reviewer === sessionModel`. |
| **v0.5.2 #6:** Add compile-time check *or documented reason it cannot run* | **Keep `tsc --noEmit`; Drop the "cannot run" escape** | Pi omits `devDependencies` (`--omit=dev`). Put `@earendil-works/pi-coding-agent`, `typebox`, `@types/node`, `typescript` in `devDependencies`, fix `lib/*.js` JSDoc + `actions.ts:255`, and run `npm run typecheck` in CI. |
| **v0.6.0:** Read-only `scout`/`researcher` fan-out after metrics | **Defer until metrics exist** | Sound pattern, *but* v0.5.1 records **no** durable ticket metrics (state is overwritten/backed up on reset). Add a 1-line `.factory/metrics.jsonl` write on `DONE`/`BLOCKED` in v0.5.2, and benchmark Pi's native `codemode` read batching before adding subprocess fan-out. |
| **v0.7.0:** Parallel writers / worktrees + merge node | **Defer indefinitely (v1.0+)** | Incompatible with single-`cwd` `.factory/state.json` and local browser ports; do not build unless `v0.6.0` metrics prove writes (not reviews/tests) are the bottleneck. |

---

## 5. Concrete Code-Level Changes

### A. State Machine Recoverability, Lock Integrity & Deduplication (`lib/state.js`, `lib/gates.js`, `extensions/factory/{index,actions,state-tool}.ts`)

1. **Allow `VERIFY -> FIX` and `REVIEW -> FIX` recovery without breaking gating ([lib/state.js:23-33](file:///D:/github_softwares/pi-software-factory/lib/state.js#L23-L33)):**
   ```js
   const ALLOWED = {
     TRIAGE: ["SPEC"],
     SPEC: ["RED_TEST"],
     RED_TEST: ["FIX"],
     FIX: ["VERIFY", "BLOCKED"],
     BLOCKED: ["SPEC"],
     VERIFY: ["REVIEW", "FIX"],
     REVIEW: ["RETRO", "FIX"],
     RETRO: ["DONE"],
     DONE: [],
   };
   ```
   When `testTampering`, `verifyCommand` failure, Jev rejection, or `independentReview` `FAIL` occurs in `record_verify`, `record_browser`, or `record_review`, automatically transition `advance(state, "FIX", reason)` (and clear `evidence.greenTest = null` so the agent must re-prove green in `FIX`, charging `fixAttempts` or `envFailures` so repeated `VERIFY`/`REVIEW` ping-pong still hits `BLOCKED`!). Also fix `summary()` ([lib/state.js:261](file:///D:/github_softwares/pi-software-factory/lib/state.js#L261)):
   ```js
   `Independent review: ${
     evidence.independentReview
       ? evidence.independentReview.skipped
         ? "skipped"
         : evidence.independentReview.ok
           ? "PASS"
           : "FAIL"
       : "not run"
   }`,
   ```

2. **Close `action=reset`, `set_spec` risk downgrade, `powershell`, and global config/secret bypasses:**
   - Remove `"reset"` from `factory_state` schema ([index.ts:69](file:///D:/github_softwares/pi-software-factory/extensions/factory/index.ts#L69)) and [state-tool.ts:78-81](file:///D:/github_softwares/pi-software-factory/extensions/factory/state-tool.ts#L78-L81); keep `/factory reset` interactive command only.
   - In `set_spec` ([state-tool.ts:124](file:///D:/github_softwares/pi-software-factory/extensions/factory/state-tool.ts#L124)): forbid lowering `risk` once `state.stage === "SPEC"` (`const RANK = { contained: 0, wide: 1, irreversible: 2 }; if (state.stage === "SPEC" && RANK[risk] < RANK[state.spec.risk]) return text(...)`).
   - In `index.ts:99`: guard `isToolCallEventType("powershell", event)` with the same protected-path regex as `bash`, and add `(^|[\\/])\.pi[\\/]agent[\\/]factory[\\/](config\.json|secret)$` (plus `resolve(filePath) === resolve(SECRET_FILE)`) inside `checkEditAllowed` ([lib/gates.js:122](file:///D:/github_softwares/pi-software-factory/lib/gates.js#L122)) before `if (state.stage === "FIX")`.
   - In `actions.ts:180` (`/factory approve`): compute `specDigest = createHash("sha256").update(JSON.stringify({ planVersion: state.spec.planVersion, risk: state.spec.risk, acceptance: state.spec.acceptance, testCommand: state.spec.testCommand, verifyCommand: state.spec.verifyCommand, baseSha: state.spec.baseSha })).digest("hex").slice(0, 16)` and record `{ at: now(), by: userInfo().username, mode: ctx.mode, planVersion: state.spec.planVersion, specDigest, note: tail || "approved at SPEC" }`, then verify `specDigest` matches in `record_review`.

3. **Decompose `state-tool.ts` & deduplicate `VERIFY` checks:**
   - Extract `runPreVerifyChecks(cwd, state, config, logPrefix)` so `record_verify` and `record_browser` execute **one** canonical path (`changedFiles`, `testTampering`, `verifyCommand`, `commandVerify`).
   - Extract `commitState(cwd, state, ctx)` to sign/write state and refresh `ctx.ui?.setStatus` / `ctx.ui?.setWidget` uniformly (fixing stale UI bar across all tool transitions and `/factory replan`/`/factory approve`).
   - Replace the 444-line `if` chain with an `ACTIONS` dispatch map.

---

### B. Fix Node 26 Zero-Test Detection, Budgets & `UI_PATTERNS` (`lib/gates.js`, `state-tool.ts`)

1. **Fix Node 22/24/26 spec output in [lib/gates.js:58, 82](file:///D:/github_softwares/pi-software-factory/lib/gates.js#L58-L82):**
   ```js
   // ZERO_TEST_PATTERNS:
   /^(?:#|ℹ)\s*tests\s+0\b/im,
   // All-skipped check in analyzeTestOutput:
   const allSkipped =
     exitCode === 0 &&
     /(?:\b0 passed\b|^(?:#|ℹ)\s*pass\s+0\b)/im.test(output) &&
     /\bskipped\b/i.test(output) &&
     !/^(?:#|ℹ)\s*skipped\s+0\b/im.test(output);
   ```
   Also add `frontend` and `web` to `UI_PATTERNS` ([lib/gates.js:14](file:///D:/github_softwares/pi-software-factory/lib/gates.js#L14)), and harden `validateTestCommand` against `\|\|\s*\S+` fallback masking, `node\s+(-p|--print)`, `py\s+-c`, `--list\b`, and `-list\b`.

2. **Budget `zeroTests` and false-green `RED_TEST` runs (`state-tool.ts:213-250`):**
   - Extract `recordEnvFailure(cwd, state, config, evidence, log, output, prefix)` used by `commandError || timedOut`, `RED_TEST` (`zeroTests || exitCode === 0`), and `FIX` (`zeroTests`).
   - Do **not** set `state.evidence.greenTest = evidence` when `analysis.zeroTests` is true (`state-tool.ts:240`).

---

### C. Close Jev & Independent Reviewer Bypasses + Fix Endpoints (`lib/jev.js`, `lib/jev-gates.js`, `lib/review.js`, `lib/git.js`)

1. **Fix `lib/jev.js:24-29` & delegate to Pi when available:**
   - Change `vercel.baseUrl` to `"https://ai-gateway.vercel.sh/typesafe/v1"` (and update [README.md:112](file:///D:/github_softwares/pi-software-factory/README.md#L112)). Update `openrouter` default model to `"typesafe/jev-1.14"` (or `"~typesafe/jev-latest"`).
   - Where `ctx?.modelRegistry?.classify` is available, resolve classifier models through Pi's registry so OAuth/all providers and image attachments work without duplicating HTTP/auth code.

2. **Fix `lib/jev-gates.js:17-19, 86`:**
   ```js
   const isHighRisk = Boolean(state.spec?.risk && state.spec.risk !== "contained");
   if (!config.jev?.enabled || process.env.FACTORY_JEV_DISABLED === "1") {
     const entry = { at: now(), kind, profile: "disabled", ok: !isHighRisk, skipped: !isHighRisk, answers: null, error: "Jev disabled" };
     state.evidence.jev = [...(state.evidence.jev || []), entry];
     if (isHighRisk) {
       return { ok: false, reason: `Jev is disabled, which is not permitted for a ${state.spec.risk} ticket.` };
     }
     return { ok: true, skipped: true, reason: "Jev disabled" };
   }
   ```
   And on `choice === "insufficient"` (`L86`), never allow `gateOnInsufficientEvidence: false` to pass `wide`/`irreversible`. (When migrating to atomic `noul` questions in the next step, read `answer.noul`, **not** `answer.confidence`, because TypeSafe `noul` returns `{ type: "noul", noul: <0..1> }` without a `confidence` key.)

3. **Harden `lib/review.js` & `lib/git.js`:**
   - Delete `if (process.env.FACTORY_INDEPENDENT_DISABLED === "1") return { ok: true, skipped: true, ... }`.
   - Spawn with `stdio: ["pipe", "pipe", "pipe"]`, pass `prompt` via `child.stdin.end(prompt)` instead of `-p <prompt>` (keeps `argv` tiny on Windows), and use:
     ```js
     const args = [
       entry, "-p",
       "--model", model,
       "--no-mcp", "--no-extensions", "--no-skills",
       "--no-prompt-templates", "--no-themes", "--no-context-files",
       "--no-session", "--no-approve",
       "--tools", "read,grep,find,ls",
     ];
     ```
   - Require a sentinel line `FACTORY_REVIEW_JSON: {...}` in `reviewPrompt` and parse the **last** matching `FACTORY_REVIEW_JSON:` line (validate `verdict` is `"PASS" | "FAIL"` and `blocking` is `string[]`).
   - In `diffExcerpt` (`lib/git.js:75`), append bounded excerpts (`readFileSync`) of untracked files from `ls-files --others`; in `testTampering` (`L88, 110`), drop `...tests` variadic args (diff `--no-renames --relative baseSha --` and filter test paths in JS, using `-z` on `--name-status`), and add `pytest.skip(`, `it.todo(`, `test.fixme(` to `suspicious`.
   - Record `{ model, sessionModel, sameModel: model === sessionModel }` in `state.evidence.independentReview`; warn in `doctorLines` and `summary()` when `reviewer === worker` or `reviewer === sessionModel` (and reject same-model review on `wide`/`irreversible` when `availableModelIds(ctx).length > 1` unless `config.roles.allowSameModelReviewer === true`).

---

### D. Human-Confirmed Learning Edge (`CONSTRAINTS.md`) & `/factory learn`

1. In `record_retro` ([state-tool.ts:498-509](file:///D:/github_softwares/pi-software-factory/extensions/factory/state-tool.ts#L498-L509)):
   - Reject `/[\r\n]/` in `params.constraint`.
   - Stop calling `appendConstraint(cwd, constraint)` automatically; save `state.evidence.retro.proposedConstraint = constraint` and tell the user `"Run /factory learn to confirm and add this constraint."`
2. Add `/factory learn [rule]` in [actions.ts](file:///D:/github_softwares/pi-software-factory/extensions/factory/actions.ts) (plus `subcommands` completion in `index.ts`):
   - Fail closed when `!ctx.hasUI`.
   - Default `rule` to `loaded.state?.evidence?.retro?.proposedConstraint`; prompt `ctx.ui.confirm` (or `ctx.ui.input` to edit), validate single-line `<= 160` chars, dedupe, and enforce the 30-rule cap in `docs/factory/CONSTRAINTS.md`.
3. Add `loadConstraints(cwd)` in `lib/prompt.js`: inject up to 30 rules in `buildKickoffPrompt` and `reviewPrompt` (and in `buildContextMessage` only during `SPEC` and `REVIEW`), and report `constraints: present (N/30)` in `doctorLines`. Use `execFileSync`/`spawn` (never `runShell(\`node "${script}"\`)`) in `ui.ts:246` to prevent `$hetty` POSIX variable expansion bugs.

---

### E. Compile-Time Typecheck & Release Hygiene (`package.json`, `tsconfig.json`, `release.yml`, `ci.yml`)

1. Add `devDependencies`: `"@earendil-works/pi-coding-agent": "^1.7.0"`, `"@types/node": "^22.0.0"`, `"typebox": "^1.3.0"`, `"typescript": "^5.8.0"`. Keep `peerDependencies` (`"*"`) untouched.
2. Add `tsconfig.json` (`strict: true`, `allowJs: true`, `checkJs: false`, `noEmit: true`, `module: "NodeNext"`, `moduleResolution: "NodeNext"`) and `"typecheck": "tsc --noEmit"` to `package.json` + `.github/workflows/ci.yml`.
3. Add JSDoc parameter/return types to `lib/prompt.js:54` (`buildInitPrompt`), `lib/shell.js:9` (`text`), and `lib/gates.js` (`validateReviewArtifact`, `validateRetroArtifact`), and remove the `as any` casts in `state-tool.ts:443, 488, 496` and `ui.ts:12`.
4. Remove `if: always()` from [.github/workflows/release.yml:22](file:///D:/github_softwares/pi-software-factory/.github/workflows/release.yml#L22), and mark `npm` install in [README.md:25-29](file:///D:/github_softwares/pi-software-factory/README.md#L25-L29) as not yet published (pointing users to `pi install git:...` until npm ownership/token is resolved).

---

## 6. Smaller First Slice (`v0.5.2a` vs `v0.5.2b`)

If shipping all of `v0.5.2` in one PR feels too broad, split into two small, independently verifiable slices:

1. **Slice 1 (`v0.5.2a` — Stop deadlocks & close live bypasses):**
   - `ALLOWED` `VERIFY -> FIX` / `REVIEW -> FIX` + `runPreVerifyChecks` dedupe + `commitState` UI sync (`state.js`, `state-tool.ts`).
   - Remove LLM `action=reset`, block `set_spec` risk downgrade, protect `~/.pi/agent/factory/(config.json|secret)` & `powershell` (`index.ts`, `gates.js`, `state-tool.ts`).
   - Fix `analyzeTestOutput` for Node 26 `ℹ tests 0` / `ℹ pass 0`, `zeroTests` & `RED_TEST` `envFailures` budget, and `greenTest` premature write (`gates.js`, `state-tool.ts`).
   - Close `FACTORY_JEV_DISABLED` / `jev.enabled: false` / `FACTORY_INDEPENDENT_DISABLED` bypasses on `wide`/`irreversible`, fix `vercel` URL (`jev.js`), fix `summary()` skipped-vs-PASS (`state.js`), and add unit tests for `review.js` and `jev-gates.js`.
2. **Slice 2 (`v0.5.2b` — Reviewer protocol, learning edge & `tsc` gate):**
   - Stdin prompt + `--tools read,grep,find,ls` + `-ns -np --no-themes -nc` + `FACTORY_REVIEW_JSON:` sentinel + untracked files in `diffExcerpt` + `specDigest` in `/factory approve`.
   - `/factory learn`, read `CONSTRAINTS.md` at kickoff/SPEC/REVIEW, `doctor` count, `\r`/`\n` validation.
   - `tsconfig.json` + `devDependencies` + `tsc --noEmit` in CI + `release.yml` / `README.md` fixes + `.factory/metrics.jsonl` ledger for `v0.6.0` gating.

---

## 7. Independent Live-Web Research & Citations

| Topic | Live Source Findings | Impact on Audit |
|---|---|---|
| **TypeSafe System One (`Jev 1.14`, `noul` vs `choice`, `confidence`)** | [TypeSafe Docs](https://docs.typesafe.ai/introduction) & `jev-1.14` notes: per-request limit **64,000 tokens**, per-question limit **32,000 tokens** (opt-in `TypeSafe-Danger-Zone-Long-Context` raises to 262k with jaggedness warning); `noul` returns a single probability in `[0, 1]` **without** a separate `confidence` property (`confidence` is derived only for `choice`/`score`, e.g., $(3p_{\max}-1)/2$). Image inputs require `TypeSafe-Danger-Zone-Images` on TypeSafe (`assets`) vs `state-image-urls` on OpenRouter. | Confirms `jev-gates.js` violates atomic-question guidance; warns that migrating to `noul` breaks `answerConfidence()` unless it reads `answer.noul`; requires bounding payload size under 32k tokens. |
| **Vercel AI Gateway System One Path** | [Vercel AI Gateway](https://vercel.com) & Pi 1.7.0 `@earendil-works/pi-ai` (`providers/vercel-ai-gateway.js`, `data/vercel-ai-gateway.json`): System One serves at `https://ai-gateway.vercel.sh/typesafe/v1/systemone`, not `/v1/systemone`. | Proves `lib/jev.js:25` and `README.md:112` are broken on Vercel AI Gateway. |
| **Pi Package `peerDependencies` & `--omit=dev`** | [Pi Packages Docs](https://pi.dev/packages) & Pi 1.7.0 `package-manager.js:1627, 1637`: host-provided packages (`@earendil-works/pi-coding-agent`, `typebox`, `@earendil-works/pi-ai`, etc.) must be `"*"` in `peerDependencies`, never `dependencies`; Pi runs `npm/bun/pnpm install --omit=dev`. `@earendil-works/pi-coding-agent` is published on [npm](https://www.npmjs.com/package/@earendil-works/pi-coding-agent). | Falsifies the excuse that `tsc --noEmit` cannot run in the package/CI (`devDependencies` are ignored by Pi at install time). |
| **Pi Windows Tools & Stdin** | Pi 1.7.0 `docs/windows.md` & `docs/cli.md` & `dist/main.js:57, 819`: native Windows exposes both `bash` (Git Bash) and optional `powershell` (`PowerShellToolCallEvent`); `pi -p` reads piped `stdin` via `readPipedStdin()` and supports `--tools read,grep,find,ls` plus `--no-skills --no-prompt-templates --no-themes --no-context-files`. | Exposes missing `powershell` guard in `index.ts:99` and gives the clean `stdin` + read-only-flags fix for `lib/review.js`. |
| **Windows `CreateProcessW` CLI Limit** | Win32 `CreateProcessW` enforces a hard **32,767-character** command-line limit across `spawn` / `execFile` on Windows, failing with `spawn ENAMETOOLONG` before process start. | Proves passing up to ~28 KB prompts in `argv` (`lib/review.js:68`) and spreading `...tests` (`lib/git.js:88`) will crash large `wide` tickets on Windows. |
| **Same-Model vs Cross-Model Judging** | Anthropic's [*Harness design for long-running application development*](https://www.anthropic.com/engineering/harness-design-long-running-apps) (March 2026) proves context-isolated evaluators prevent confirmation bias; *Wataoka et al.* ([OpenReview](https://openreview.net)) *"Self-Preference Bias in LLM-as-a-Judge"* and *Philautia-Eval* ([arXiv](https://arxiv.org), 2026) show models systematically prefer low-perplexity outputs from themselves and same-family models. | Supports keeping fresh-process isolation primary, warning/recording `reviewer === sessionModel`, and preferring distinct models when >1 model is available. |
| **Multi-Agent Read-Only Scouts vs Parallel Writers** | Anthropic's [*How we built our multi-agent research system*](https://www.anthropic.com/engineering/multi-agent-research-system) (June 2025) and Cognition's *Don't Build Multi-Agents*: read-only search fans out cleanly; parallel writers trade token cost for coordination/seam drift. | Supports keeping `v0.6.0` read-only and metrics-gated, and keeping `v0.7.0` deferred. |

---

## 8. Package-Specific Risks (Pi 1.7.0, Windows 11, Node 26, Gate Design)

1. **Windows 11 + Node 26.14.0:**
   - `node --test` defaults to the `ℹ` spec reporter, bypassing `# tests 0` / `0 passed` checks in [lib/gates.js](file:///D:/github_softwares/pi-software-factory/lib/gates.js#L58-L82).
   - `CreateProcessW` 32,767-char limit breaks `lib/review.js` (`-p prompt`) and `lib/git.js` (`...tests`) on large `wide` changes.
   - `powershell` built-in tool on Windows bypasses `index.ts:99`'s `bash`-only regex.
   - User home paths containing `$` (literally `C:\Users\$hetty\...` on this machine!) expand inside `"..."` if passed through POSIX `sh`/`bash` (as in [ui.ts:246](file:///D:/github_softwares/pi-software-factory/extensions/factory/ui.ts#L246)); prefer `execFile`/array `spawn` args.
   - `runShell` uses `cmd.exe` on Windows while Pi's `bash` tool uses Git Bash — commands tested by the model in `bash` using POSIX syntax (`FOO=1 cmd`, `;`, `head`) fail inside `factory_state run_test`.
2. **Pi Package Distribution & Host Runtime:**
   - Standalone compiled `pi` binary (Bun `--compile`) vs `node pi-launcher.js`: [lib/review.js:57](file:///D:/github_softwares/pi-software-factory/lib/review.js#L57) assumes `process.execPath` + `process.argv[1]` is Node running a JS entrypoint; under a compiled binary, `process.argv[1]` won't behave as a Node script argument.
   - Double-loading (global + project-local) still collides on `factory_state` (documented).
   - `npm:pi-software-factory-gated@0.5.1` is advertised in `README.md` before npm publish rights are resolved, causing immediate 404s for npm-channel users.
3. **Gate Design & Trusted-Local Threat Model:**
   - `VERIFY` and `REVIEW` currently have no backward edge to `FIX`, turning real gate rejections into deadlocks.
   - `FACTORY_INDEPENDENT_DISABLED`, `FACTORY_JEV_DISABLED`, `action=reset`, `set_spec` risk downgrades, and unprotected `~/.pi/agent/factory/{config.json,secret}` negate the `wide`/`irreversible` guarantees in `v0.5.1`.
   - Even after hardening `edit`/`write`/`bash`/`powershell`, `bash` and `powershell` remain regex-filtered trusted-local guardrails (`SECURITY.md:19-21`), not OS sandboxes — making `diffExcerpt` (including untracked files) + `testTampering` + `specDigest` verification the true deterministic enforcement layer.
