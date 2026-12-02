
# AGY audit — independent review of v0.4/v0.5/v0.6

- Auditor: `agy` 1.5.22
- Model: `gemini-4-hydrogen-high`
- Agent: `ai-architect`
- Mode: sandboxed, read-only
- Date: 2026-12-01
- Brief: `docs/AGY-AUDIT-BRIEF.md`
- Outcome: accepted with two corrections; roadmap revised in `docs/ROADMAP.md`

The full audit follows. The package response is in `docs/ROADMAP.md`.

---

# Architecture & Roadmap Audit: `pi-software-factory` (v0.4 / v0.5 / v0.6)

## 1. Verdict

**Overall: The v0.4/v0.5/v0.6 roadmap is overbuilt in v0.5, underbuilt on core enforcement mechanics in v0.4, and mis-sequenced on v0.6.**

1. **v0.4 (Risk, Retry Cap, Learning Edge, Zero-Test Guard, Diff Scope Guard)** is **directionally right** because every item targets a documented failure mode (agent loops, reward-hacked empty tests, unreviewed wide diffs, forgotten constraints). However, the implementation sketch in [AGY-AUDIT-BRIEF.md](file:///D:/github_softwares/pi-software-factory/docs/AGY-AUDIT-BRIEF.md#L49-L64) leaves major loopholes: `risk: "wide"` has no meaningful delta over existing gates, `maxFixAttempts` lacks a recovery/re-plan transition, `zero-test` breaks `RED_TEST` differently than `FIX` (e.g., `pytest` exit code 5), `diff scope` via `REVIEW` comes too late and breaks if work was committed or the tree started dirty, and an append-only `CONSTRAINTS.md` causes context bloat.
2. **v0.5 (Splitter + Worktrees + Merge Node)** is **overbuilt and premature**. It contradicts both this package's own hard-won lesson in [EVIDENCE.md](file:///D:/github_softwares/pi-software-factory/docs/EVIDENCE.md#L115-L120) (async subagents stalled the loop) and external evidence against parallel code-writing swarms (Cognition's *"Don't Build Multi-Agents"*). Worse, the single `.factory/state.json` per `cwd` architecture in [state.js](file:///D:/github_softwares/pi-software-factory/lib/state.js#L6-L35) cannot coordinate multi-worktree parallel execution without a full orchestrator rewrite.
3. **v0.6 (Independent Gate)** is **underbuilt as a mechanism, yet cheaper to ship than v0.5**. [config.js](file:///D:/github_softwares/pi-software-factory/lib/config.js#L16-L23) and [factory.config.json](file:///D:/github_softwares/pi-software-factory/factory.config.json#L3-L10) already configure `roles.reviewer` and `roles.evidenceAuditor`, and Pi's `ExtensionAPI` already supports `pi.setModel(...)`. Moving a lightweight independent/human gate ahead of multi-worktree graphs delivers far more safety per line of code.

*(Note on the two X articles in [AGY-AUDIT-BRIEF.md](file:///D:/github_softwares/pi-software-factory/docs/AGY-AUDIT-BRIEF.md#L76-L85): live web search could not retrieve the text of `x.com/k1rallik/status/2122355711414038533` or `x.com/6AW0RON0k/status/2127790992392585441`, so the claims summarized in the brief were evaluated independently against primary engineering literature cited in Section 5.)*

---

## 2. Findings by Severity

### Critical

1. **Jev review gate judges without seeing `.factory/review.md` or the diff, and silently fails open**
   - In [index.ts](file:///D:/github_softwares/pi-software-factory/extensions/factory/index.ts#L852-L869), `record_review` validates `.factory/review.md` only for length/headings, then calls `jevGate(state, cwd, "review")` *before* writing `state.evidence.review`.
   - In `jevGate` ([index.ts](file:///D:/github_softwares/pi-software-factory/extensions/factory/index.ts#L117-L127)), the payload sent to Jev contains only `{ ticket, acceptance, stage, evidence, cwd }` — **neither the text of `.factory/review.md` nor `git diff` is sent**. Jev is literally asked *"Does this review report a blocking defect..."* with `evidence.review === null`.
   - Furthermore, [index.ts](file:///D:/github_softwares/pi-software-factory/extensions/factory/index.ts#L139) returns `{ ok: true, skipped: true }` on *any* `!result.ok` (network error, HTTP 4xx/5xx, timeout). While failing open may be intentional for local dev without a key, silently passing a `wide` or `irreversible` gate on a network error defeats v0.4/v0.6.

2. **`RED_TEST` accepts any non-zero exit (including `pytest` exit 5 "0 tests" and missing commands)**
   - In [index.ts](file:///D:/github_softwares/pi-software-factory/extensions/factory/index.ts#L737-L751), `run_test` during `RED_TEST` advances to `FIX` whenever `result.exitCode !== 0`.
   - Live runner semantics show `pytest` exits with **code 5** when 0 tests are collected, and missing binaries or shell syntax errors exit with `1` / `127` / `9009` (Windows). Currently, a broken command or empty test file unlocks `FIX` source edits immediately.

3. **`git status --porcelain` UI detection is bypassed if the agent commits during `FIX`, and parses paths unsafely**
   - In [index.ts](file:///D:/github_softwares/pi-software-factory/extensions/factory/index.ts#L776-L781), `record_verify` runs `git status --porcelain` and slices `line.slice(3).trim()`.
   - If the agent commits its edits via `bash` during `FIX`, `git status --porcelain` is empty, so `uiFiles` is `[]` and a UI change silently skips `ego-browser`.
   - `line.slice(3).trim()` also mangles renames (`R  old -> new`) and quoted paths with spaces. Any v0.4 diff-scope guard built on `git status --porcelain` will inherit both bugs and will falsely accuse the ticket of pre-existing dirty files unless anchored to a `baseSha` captured at `start`/`set_spec`.

### High

4. **`limits.maxFixAttempts` is dead configuration and has no non-destructive escape transition**
   - [config.js](file:///D:/github_softwares/pi-software-factory/lib/config.js#L38) and [factory.config.json](file:///D:/github_softwares/pi-software-factory/factory.config.json#L24) already define `limits.maxFixAttempts: 3`, yet [index.ts](file:///D:/github_softwares/pi-software-factory/extensions/factory/index.ts#L754-L764) overwrites `state.evidence.greenTest` without counting failures, and `STAGES` / `ALLOWED` in [state.js](file:///D:/github_softwares/pi-software-factory/lib/state.js#L11-L31) have no `BLOCKED` stage.
   - If v0.4 adds `BLOCKED` without an explicit recovery action (e.g., `replan` transitioning `BLOCKED -> SPEC` or `BLOCKED -> FIX` after human diagnosis), the user's only exit would be `/factory reset`, which archives `.factory/state.json` (`resetState` at [state.js](file:///D:/github_softwares/pi-software-factory/lib/state.js#L166-L171)) and destroys the preserved attempt log the brief asks to keep.

5. **`roles.*` configuration is theater; `factory-review` runs same-model, same-context**
   - [index.ts](file:///D:/github_softwares/pi-software-factory/extensions/factory/index.ts#L232-L289) implements role model pickers and availability checks, and [prompt.js](file:///D:/github_softwares/pi-software-factory/lib/prompt.js#L45) injects `Role preferences: ...` as prose, **but nothing ever switches models (`pi.setModel`) or isolates review context**.
   - [factory-review/SKILL.md](file:///D:/github_softwares/pi-software-factory/skills/factory-review/SKILL.md#L8-L10) instructs the same turn/model that just wrote the fix to review its own diff.

6. **Shell writes can bypass all `edit`/`write` stage gates and read the local HMAC secret**
   - [index.ts](file:///D:/github_softwares/pi-software-factory/extensions/factory/index.ts#L894-L905) blocks `bash` only when the command string matches `/\.factory[\\/](state|config)\.json/i`.
   - `bash` can still modify source/test files during `TRIAGE`, `SPEC`, `RED_TEST`, `VERIFY`, or `REVIEW`, and can read `SECRET_FILE` (`~/.pi/agent/factory/secret`, [state.js](file:///D:/github_softwares/pi-software-factory/lib/state.js#L8-L9)) to compute a valid HMAC signature.

7. **v0.5 splitter + worktrees + merge node conflicts with single-ticket state and UI/runtime constraints**
   - `STATE_FILE` is a single `.factory/state.json` at `join(cwd, ".factory", "state.json")` ([state.js](file:///D:/github_softwares/pi-software-factory/lib/state.js#L6-L35)). Worktrees do not share untracked `.factory/` state.
   - `ego-browser` and dev servers (fixed ports, local DBs) cannot safely run in parallel across worktrees without per-lane port/environment allocation, and Pi's core tools bind to `cwd` — meaning a mis-scoped subagent can edit the primary checkout instead of its worktree.

### Medium

8. **`risk: "contained" | "wide" | "irreversible"` is under-differentiated between `contained` and `wide`**
   - In [AGY-AUDIT-BRIEF.md](file:///D:/github_softwares/pi-software-factory/docs/AGY-AUDIT-BRIEF.md#L51-L54), `contained` keeps current gates (`set_spec`, `RED_TEST`, `FIX`, `VERIFY` with `verifyCommand`, `REVIEW`, `RETRO`), while `wide` says *"deterministic checks + full verify + review"*. Current `set_spec` ([index.ts](file:///D:/github_softwares/pi-software-factory/extensions/factory/index.ts#L699)) already defaults `verifyCommand = params.verifyCommand || params.testCommand`, so `contained` and `wide` execute the exact same pipeline unless `wide` explicitly enforces something distinct (e.g., non-empty `verifyCommand` distinct from targeted test, zero-skip diff audit, and v0.6 independent review/human confirm).

9. **Append-only `docs/factory/CONSTRAINTS.md` will rot and bloat prompts**
   - [gates.js](file:///D:/github_softwares/pi-software-factory/lib/gates.js#L206-L229) only checks that retro is >= 150 chars and contains `"root cause"` and `"prevent"`. Automatically appending every retro's `prevention` line into `docs/factory/CONSTRAINTS.md` and feeding it into every future kickoff/`set_spec` will accumulate vague, stale, or contradictory rules without an eviction/curation loop.

10. **`validateTestCommand` misses common zero-effort / masked green patterns**
    - [gates.js](file:///D:/github_softwares/pi-software-factory/lib/gates.js#L25-L40) rejects leading `true`/`echo` and trailing `|| true`, but allows `echo ok && exit 0`, `node -e "process.exit(0)"`, `jest --passWithNoTests`, or `pytest || true` wrapped in subshells.

### Low

11. **Stale npm package name in README and silent npm publish failure in CI**
    - [README.md](file:///D:/github_softwares/pi-software-factory/README.md#L163) lists `pi install npm:pi-software-factory@1.2.3` instead of `pi-software-factory-gated` ([package.json](file:///D:/github_softwares/pi-software-factory/package.json#L2)).
    - [.github/workflows/release.yml](file:///D:/github_softwares/pi-software-factory/.github/workflows/release.yml#L24-L27) sets `continue-on-error: true` on `npm publish`, which masks auth/token failures during tagged releases.
    - [package.json](file:///D:/github_softwares/pi-software-factory/package.json#L51-L55) and [.github/workflows/ci.yml](file:///D:/github_softwares/pi-software-factory/.github/workflows/ci.yml#L19-L20) run `npm test` and `npm pack --dry-run` but have no `tsc --noEmit` check for [index.ts](file:///D:/github_softwares/pi-software-factory/extensions/factory/index.ts).

---

## 3. Keep / Drop / Defer

| Plan Item | Decision | Rationale |
|---|---|---|
| **1. `risk` field on `set_spec` (`contained` / `wide` / `irreversible`)** | **Keep (simplified)** | Ground gate strictness in reversibility/blast radius, not model confidence. Make `irreversible` require explicit human confirmation (`ctx.ui.confirm` or CLI pause) before `FIX` and before `DONE`; require `wide` to trigger independent review + full suite + diff audit. |
| **2. Retry cap (`maxFixAttempts: 3`) -> `BLOCKED`** | **Keep (with recovery path)** | Directly prevents LLM doom loops and token burn. Must record `fixAttempts[]` history, add `BLOCKED` stage, and provide `/factory replan` (moves `BLOCKED -> SPEC` with human note) so diagnostic context is preserved instead of forcing `/factory reset`. |
| **3. Learning edge (`CONSTRAINTS.md`)** | **Keep (capped & gated, not blind append)** | Keep `CONSTRAINTS.md`, but cap it (e.g., max 30 active rules / <= 150 lines) and require explicit `addConstraint` approval or human confirmation at `record_retro` instead of auto-appending every ticket's prose. |
| **4. Zero-test guard** | **Keep (expand to `RED_TEST` + diff check)** | Essential for `node --test` (exits 0 on 0 tests) and `pytest` (exits 5 on 0 tests). Enforce `tests > 0` in **both** `RED_TEST` (prevent false red) and `FIX`/`VERIFY` (prevent hollow green), plus scan diff for `.skip` / `.only` / deleted tests. |
| **5. Diff scope guard** | **Defer strict allowlist; Keep baseline + test-tamper guard in v0.4** | Pre-declaring exact `allowedPaths` at `set_spec` before diagnosis creates busywork or `**/*` evasion. Instead, record `baseSha` / baseline dirty files at `set_spec`, compute real `git diff` at `run_test`/`record_verify`/`record_review`, reject test-file deletions/skips during `FIX`, and flag out-of-scope files in `REVIEW` (hard-block only if `risk !== "contained"` and unapproved). |
| **6. & 7. v0.5 Splitter + worktrees + merge node** | **Drop from near-term roadmap (Defer to v1.0+)** | High complexity, incompatible with single `.factory/state.json`, high conflict rate for parallel writers, and unnecessary for a bug-fix factory. If multi-unit parallelism is ever needed, keep subagents **read-only** (scout/researcher) and keep writes single-threaded. |
| **8. v0.6 Independent gate (separate model or human)** | **Promote to v0.4.1 / v0.5 (ahead of graphs)** | Much higher ROI than worktrees. Implement using Pi's `pi.setModel()` (using the already-configured `roles.reviewer`) + a fresh isolated review prompt/Jev diff payload, or human `ctx.ui.confirm` for `wide`/`irreversible`. |

---

## 4. Concrete Code-Level Changes

### A. State Machine & Retry Cap ([lib/state.js](file:///D:/github_softwares/pi-software-factory/lib/state.js), [lib/gates.js](file:///D:/github_softwares/pi-software-factory/lib/gates.js), [extensions/factory/index.ts](file:///D:/github_softwares/pi-software-factory/extensions/factory/index.ts))

1. **Extend `STAGES` and `ALLOWED` in [lib/state.js](file:///D:/github_softwares/pi-software-factory/lib/state.js#L11-L31):**
   - Add `"BLOCKED"` to `STAGES`.
   - Allow transitions: `FIX: ["VERIFY", "BLOCKED"]`, `BLOCKED: ["SPEC", "FIX"]` (only triggered by user command `/factory replan` or `factory_state` `replan` when interactive/approved, resetting `fixAttemptsSincePlan` while keeping full `evidence.fixAttempts` audit log).
2. **Track baseline & attempts in `createState` ([lib/state.js](file:///D:/github_softwares/pi-software-factory/lib/state.js#L89-L118)):**
   ```js
   spec: {
     acceptance: [],
     testCommand: "",
     verifyCommand: "",
     timeoutMs: null,
     ui: false,
     risk: "contained", // "contained" | "wide" | "irreversible"
     scopeGlobs: [],    // optional advisory/enforced globs for wide/irreversible
     baseSha: null,     // captured via `git rev-parse HEAD` at set_spec
     baselineDirty: [], // untracked/modified files present before ticket started
   },
   evidence: {
     redTest: null,
     greenTest: null,
     fixAttempts: [],   // [{ at, command, exitCode, log, summary }]
     humanApprovals: [],
     ...
   }
   ```
3. **Enforce `maxFixAttempts` in `run_test` ([extensions/factory/index.ts](file:///D:/github_softwares/pi-software-factory/extensions/factory/index.ts#L754-L764)):**
   - Read `const maxAttempts = Number(config.limits?.maxFixAttempts || 3);`
   - Do **not** count infrastructure timeouts (`result.timedOut`) or missing-binary exits (`127` / `9009`) against code-fix retries without distinguishing them, or allow them to surface immediately as env failure.
   - On failing test in `FIX`, push to `state.evidence.fixAttempts` (and keep `state.evidence.greenTest = evidence`). If `attemptsSinceLastPlan >= maxAttempts`, call `advance(state, "BLOCKED", "Max fix attempts reached")`, write state, and return the failing outputs + `"Diagnosis needed. Do not guess again; ask user to inspect and run /factory replan."`
   - Update `checkEditAllowed` ([lib/gates.js](file:///D:/github_softwares/pi-software-factory/lib/gates.js#L51-L116)) so `BLOCKED` blocks all edits (`allow: false`) until `/factory replan`.

### B. Zero-Test & False-Red Guard ([lib/gates.js](file:///D:/github_softwares/pi-software-factory/lib/gates.js), [extensions/factory/index.ts](file:///D:/github_softwares/pi-software-factory/extensions/factory/index.ts#L737-L767))

Add `analyzeTestOutput(command, result)` in [lib/gates.js](file:///D:/github_softwares/pi-software-factory/lib/gates.js):
- Detect zero-test signatures across Node/Jest/Vitest/Pytest/Go/Cargo:
  - `node --test`: `/^# tests 0\b/m` or `/\btests\s+0\b/i`
  - `pytest`: `exitCode === 5` or `/collected 0 items|no tests ran/i`
  - `jest` / `vitest`: `/no tests found|0 passed,\s*0 total/i`
  - `go test`: `/\[no test files\]/i`
  - `cargo test`: `/running 0 tests/i`
- Detect missing command / shell error: `exitCode === 127 || exitCode === 9009` or `/not recognized as an internal or external command|command not found/i`.
- **In `RED_TEST`:** reject `zeroTests` and `commandError` even though `exitCode !== 0` (`"Test command did not execute a failing test (0 tests or command missing)."`). Stay in `RED_TEST`.
- **In `FIX`:** if `exitCode === 0` and `zeroTests` is true, reject advancement to `VERIFY` (`"Green run executed 0 tests; rejected."`).

### C. Baseline Git Diff & Test-Tampering Guard ([lib/gates.js](file:///D:/github_softwares/pi-software-factory/lib/gates.js), [extensions/factory/index.ts](file:///D:/github_softwares/pi-software-factory/extensions/factory/index.ts#L776-L785))

Replace `git status --porcelain` string slicing in [index.ts](file:///D:/github_softwares/pi-software-factory/extensions/factory/index.ts#L776-L780) with a `getChangedFiles(cwd, baseSha, baselineDirty)` helper using:
- `git diff --name-only ${baseSha} --` (catches both uncommitted **and** committed edits made during the ticket!)
- plus `git ls-files --others --exclude-standard` minus `baselineDirty` and `.factory/`.
- Use `getChangedFiles` in `record_verify` for UI detection (fixes the commit-bypass bug) and in `FIX -> VERIFY` / `record_review` to check:
  1. **Test-tampering guard:** inspect `git diff ${baseSha} -- <test-files>` for newly added `.skip(`, `.only(`, `xit(`, `xdescribe(`, `@pytest.mark.skip`, or net test-file deletion without justification.
  2. **Scope guard:** if `spec.scopeGlobs.length > 0`, flag any changed file outside `scopeGlobs` (excluding `.factory/` and test files); for `wide`/`irreversible`, require explicit human approval (`ctx.ui.confirm` or recorded approval token) before `REVIEW` passes.

### D. Fix `jevGate` Context & Independent Gate ([extensions/factory/index.ts](file:///D:/github_softwares/pi-software-factory/extensions/factory/index.ts#L96-L156), [extensions/factory/index.ts](file:///D:/github_softwares/pi-software-factory/extensions/factory/index.ts#L852-L873))

1. In `record_review`, read the `.factory/review.md` text and `git diff --stat` / bounded diff excerpt and pass both into `jevGate` so Jev actually inspects the review and diff.
2. In `jevGate`, when `state.spec.risk === "wide" || state.spec.risk === "irreversible"`, do **not** silently return `{ ok: true, skipped: true }` if Jev errors or is missing — require either Jev pass, an independent reviewer model run, or explicit human `ctx.ui.confirm`.
3. For `risk: "irreversible"`, enforce two human checkpoints via `ctx.ui.confirm` (or block in headless/RPC mode with a clear `waiting_human` message):
   - At `set_spec`: confirm the spec, blast radius, and rollback plan before entering `RED_TEST`.
   - At `record_review` / before `DONE`: require explicit human sign-off (`record_approval` / `ctx.ui.confirm`) before transitioning to `DONE`.
4. Wire `roles.reviewer` to an actual model switch via `pi.setModel` (after verifying `ctx.modelRegistry.find(...)`) when entering `REVIEW`, or a dedicated `/factory review-independent` command that runs a fresh non-recursive `pi -p` / isolated session using `config.roles.reviewer` without parent-turn reasoning trace.

### E. Bounded Learning Edge ([extensions/factory/index.ts](file:///D:/github_softwares/pi-software-factory/extensions/factory/index.ts#L875-L888), [lib/prompt.js](file:///D:/github_softwares/pi-software-factory/lib/prompt.js#L25-L48))

- Do **not** auto-append every `record_retro` to `docs/factory/CONSTRAINTS.md`.
- Add an optional `constraint?: string` parameter to `record_retro` (e.g., max 160 chars, single rule with mechanism/check) only written when non-empty and deduplicated against existing lines.
- Enforce a hard cap (e.g., max 30 entries / 150 lines in `docs/factory/CONSTRAINTS.md`; warn or require pruning/consolidation when exceeded) and inject only the concise active constraints into `set_spec` / `buildKickoffPrompt`.

### F. Block Secret Access in `bash` ([extensions/factory/index.ts](file:///D:/github_softwares/pi-software-factory/extensions/factory/index.ts#L897))

- Expand the `bash` block regex to also block references to `.pi/agent/factory/secret` and `FACTORY_SECRET_FILE` (while remembering regexes on `bash` are defense-in-depth, not a security boundary).

---

## 5. Independent Live-Web Research & Citations

| Topic | Claim in Brief / X Threads | What Live Engineering Sources Actually Support |
|---|---|---|
| **Loops vs. Graphs** | Loops need a verifier that can fail; graphs only when one loop is not enough (splitter, worker, code node, gate). | **Confirmed.** Anthropic's *"Building Effective Agents"* (`anthropic.com/engineering/building-effective-agents`) recommends starting with simple composable workflows (such as the evaluator-optimizer loop with deterministic feedback) and avoiding complex multi-agent/graph frameworks unless a single loop demonstrably fails. Geoffrey Huntley's *"Ralph Wiggum"* pattern likewise shows that a single loop anchored to disk/git state plus deterministic compiler/test backpressure beats complex orchestration for well-scoped tasks. |
| **Verification Gates & Reward Hacking** | Reject `0 tests` green runs; check diff scope; prevent agent gaming. | **Strongly confirmed.** Documented RL/agent reward-hacking analyses show coding agents under pass pressure delete tests, add skips, or match empty globs (`node --test` exits `0` when 0 tests run; `pytest` exits `5` when 0 tests collect, which would falsely pass `RED_TEST` here). Defensive harnesses segregate grader/test write access or audit diffs before passing. |
| **Blast Radius & Reversibility** | Gate on blast radius/reversibility, not model confidence; put the human at merge/irreversible steps. | **Confirmed.** Production HITL governance models show LLM confidence is poorly calibrated; autonomy should be keyed to **Blast Radius x Reversibility**. Low blast radius + high reversibility (local branch tests) needs minimal friction; high blast radius + low reversibility (migrations, destructive ops, public API breaks) requires explicit human plan/merge approval. |
| **Retry Caps** | Cap retries at 3; move to `BLOCKED`/`ESCALATE` and require diagnosis. | **Confirmed.** Runtime analyses of coding-agent "doom loops" (OpenRouter Agent SDK docs, Anthropic's Evaluator-Optimizer guidance) recommend hard iteration caps (typically 2-3 strikes on identical/failing repair loops) plus context scrubbing/escalation to an advisor model or human, rather than endlessly appending failed traces. |
| **Learning Edges** | Append retro constraints to `CONSTRAINTS.md` and feed them into future specs. | **Supported with strict caveats.** Shinn et al.'s *Reflexion* and practitioner experience with *Compound Engineering* / `CLAUDE.md` warn of **"catastrophic remembering" / memory bloat**: unbounded append-only lessons dilute instruction adherence beyond ~150-200 lines and preserve stale rules after refactors. Learning edges require budgets, deduplication, and pruning ("two-strike rule" + LRU/staleness eviction). |
| **Multi-Agent Orchestration & Worktrees** | v0.5 splitter + parallel worktree workers + merge node. | **Cautioned against for code writes.** Cognition's *"Don't Build Multi-Agents"* (`cognition.ai/blog/dont-build-multi-agents`) documents that parallel code-writing subagents suffer context fragmentation ("game of telephone") and conflicting implicit design decisions at seams. Anthropic's *"How We Built Our Multi-Agent Research System"* (`anthropic.com/engineering/multi-agent-research-system`) shows fan-out excels primarily for **read-heavy parallel search**, while shared-state code writes remain brittle. Pi extension ecosystems (`pi-git-worktrees`, `@tintinweb/pi-subagents`) also highlight `cwd`-scoping pitfalls across worktrees. |

---

## 6. Revised Roadmap (Smaller First Slice)

Instead of shipping all 5 items in v0.4 and jumping to worktree graphs in v0.5:

1. **v0.4.0 (Tighten the Single Loop — smallest high-value slice)**
   - **Retry cap + `BLOCKED` + `/factory replan`**: activate existing `limits.maxFixAttempts: 3`, log `fixAttempts[]`, add `BLOCKED -> SPEC|FIX` recovery.
   - **Zero-test & command-error guard**: block `0 tests` / exit 5 / missing binary in **both** `RED_TEST` (false red) and `FIX`/`VERIFY` (hollow green), plus `.skip`/`.only`/test-deletion diff check.
   - **Baseline git diff fix**: record `baseSha` + `baselineDirty` at `set_spec`; fix committed-file UI-check bypass and `git status` rename parsing.
   - **Fix `jevGate` payload**: actually send `.factory/review.md` and diff summary to Jev.

2. **v0.4.1 (Risk Tiering & Independent Gate — replaces v0.6's placement)**
   - Add `risk: "contained" | "wide" | "irreversible"` + optional `scopeGlobs` to `set_spec`.
   - Enforce human `ctx.ui.confirm` (or headless pause) for `irreversible` at `SPEC` and before `DONE`.
   - Wire `roles.reviewer` using `pi.setModel` (or isolated fresh-context review) for `wide`/`irreversible`, and fail closed on Jev errors for non-`contained` tickets.

3. **v0.4.2 (Curated Learning Edge)**
   - Add opt-in `constraint` field to `record_retro` -> bounded `docs/factory/CONSTRAINTS.md` (max 30 rules / 150 lines, duplicate check), loaded into `set_spec` / kickoff.

4. **v0.5+ (Only if single-loop metrics demand it)**
   - Read-only parallel `scout` / `researcher` fan-out (safe under Cognition/Anthropic rules) **before** ever attempting parallel worktree writers or merge nodes.

---

## 7. Package-Specific Risks

1. **Same-model review bias:** Currently `factory-review` runs in the exact same turn and context window ([factory-review/SKILL.md](file:///D:/github_softwares/pi-software-factory/skills/factory-review/SKILL.md#L8-L10)), and `roles.reviewer` in [config.js](file:///D:/github_softwares/pi-software-factory/lib/config.js#L19) is advisory prompt text only. Even switching models mid-session with `pi.setModel` still shares the prior conversation's confirmation bias unless the review runs in a fresh session/sub-process or with a scrubbed context.
2. **Shell write & secret-read gaps:** `pi.on("tool_call")` ([index.ts](file:///D:/github_softwares/pi-software-factory/extensions/factory/index.ts#L894-L905)) cannot stop `bash` from writing source/test files or reading `~/.pi/agent/factory/secret` ([state.js](file:///D:/github_softwares/pi-software-factory/lib/state.js#L8-L9)). The local HMAC key only stops accidental edits and naive tool-free writes; real tamper resistance requires baseline `git diff` verification at gates and treating the harness as trusted-local-assistant ([SECURITY.md](file:///D:/github_softwares/pi-software-factory/SECURITY.md#L19-L27)), not an adversarial sandbox.
3. **Windows `bash` / `cmd.exe` gaps:** As noted in [AGY-AUDIT-BRIEF.md](file:///D:/github_softwares/pi-software-factory/docs/AGY-AUDIT-BRIEF.md#L43-L44), the host shell lacks POSIX coreutils (`head`, `tail`, `wc`, `xargs`, `rm`), and Node's `execAsync` ([index.ts](file:///D:/github_softwares/pi-software-factory/extensions/factory/index.ts#L48)) runs via `cmd.exe` on Windows. Test commands using POSIX syntax (`FOO=1 cmd`, single quotes, `rm -rf`, `;`) or multi-line commands fail unpredictably across Windows vs. CI (`ubuntu-latest` in [ci.yml](file:///D:/github_softwares/pi-software-factory/.github/workflows/ci.yml#L10)). Also, `renameSync` on `.factory/state.json` ([state.js](file:///D:/github_softwares/pi-software-factory/lib/state.js#L145)) can hit transient `EPERM`/`EBUSY` on Windows Defender/file-watcher locks.
4. **npm distribution & docs drift:** Publishing under `pi-software-factory-gated` ([package.json](file:///D:/github_softwares/pi-software-factory/package.json#L2)) works around the taken `pi-software-factory` name, but [README.md](file:///D:/github_softwares/pi-software-factory/README.md#L163) still instructs users to install `npm:pi-software-factory@1.2.3`, and [release.yml](file:///D:/github_softwares/pi-software-factory/.github/workflows/release.yml#L26) uses `continue-on-error: true` on `npm publish`, hiding broken npm releases behind green GitHub Releases.
5. **Pi package API & loader limits:**
   - Unpinned `"*"` peerDependencies on `@earendil-works/pi-coding-agent` and `typebox` ([package.json](file:///D:/github_softwares/pi-software-factory/package.json#L47-L50)) with no `tsc --noEmit` step in [ci.yml](file:///D:/github_softwares/pi-software-factory/.github/workflows/ci.yml) risks silent breakage on Pi `ExtensionAPI` changes (`tool_call`, `before_agent_start`, `setModel`, `sendUserMessage`).
   - Double-loading the package (global + project-local) causes a `factory_state` tool-name collision ([README.md](file:///D:/github_softwares/pi-software-factory/README.md#L43-L45)).
   - Interactive `ctx.ui.confirm` gates planned for `irreversible` or `BLOCKED` recovery will need a non-hanging fallback when running in Pi `--mode rpc` or print mode (`ctx.hasUI === false`, already partially handled in `startTicket`/`setupWizard` at [index.ts](file:///D:/github_softwares/pi-software-factory/extensions/factory/index.ts#L191)).
