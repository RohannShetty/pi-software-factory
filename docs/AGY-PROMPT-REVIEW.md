# AGY review #4 — build prompt and Phase A/B

- Auditor: `agy` 1.5.22
- Model: `gemini-4-hydrogen-xhigh`
- Agent: `thermo-nuclear-code-quality-review-subagent`
- Mode: sandboxed, read-only
- Date: 2026-12-03
- Brief: `docs/AGY-PROMPT-REVIEW-BRIEF.md`
- Outcome: **rewrite and split the prompt.** It is stale after Phase A/B, hardcodes facts that moved, and omits new regressions.

The claude-mem outage notice was removed from the raw output; it is not part of
the audit.

---

# Review of [docs/V0.5.2-BUILD-PROMPT.md](file:///D:/github_softwares/pi-software-factory/docs/V0.5.2-BUILD-PROMPT.md) and Current Phase A/B Changes

## 1. Verdict

**Rewrite and split the prompt** into:
1. A **state-independent, principle-based hardening brief** (stating runtime discovery rules, architectural invariants, and acceptance gates without hardcoded counts, line numbers, or code recipes), and
2. A **current-delta / release-gate checklist** that treats Phase H's provider fix (`6b0d60b`) and Phase A/B (`ad02197`, `200fb32`) as already-landed baseline commits—with their specific regressions and remaining gaps—rather than future greenfield tasks.

As written, [V0.5.2-BUILD-PROMPT.md](file:///D:/github_softwares/pi-software-factory/docs/V0.5.2-BUILD-PROMPT.md) is **contradictory and dangerously stale**: following it literally will cause an agent to re-implement already-committed work, miss **four newly introduced Phase A/B bugs** (including a broken CI suite and a new `tsc` failure), skip accepted fixes from [AGY-AUDIT-3-RESPONSE.md](file:///D:/github_softwares/pi-software-factory/docs/AGY-AUDIT-3-RESPONSE.md), and hit a tag/install Catch-22 at the release gate.

---

## 2. Findings by Severity

### Critical

1. **Phase A & Phase B broke CI (`npm test` crashes outside a local Pi `1.7.0` host), while the prompt reports stale `47/47` / `39 pass / 6 skipped` numbers.**
   - **Where:** [tests/recovery.test.js](file:///D:/github_softwares/pi-software-factory/tests/recovery.test.js#L9-L11), [tests/guards.test.js](file:///D:/github_softwares/pi-software-factory/tests/guards.test.js#L10-L16), [tests/load.test.js](file:///D:/github_softwares/pi-software-factory/tests/load.test.js#L9-L23), [V0.5.2-BUILD-PROMPT.md](file:///D:/github_softwares/pi-software-factory/docs/V0.5.2-BUILD-PROMPT.md#L40-L41) & [L174-L176](file:///D:/github_softwares/pi-software-factory/docs/V0.5.2-BUILD-PROMPT.md#L174-L176).
   - **Mechanism:** Unlike [tests/load.test.js](file:///D:/github_softwares/pi-software-factory/tests/load.test.js#L19-L23) (which guards `hasHost`), both test files committed in Phase A/B unconditionally `await import(...)` `~/.pi/agent/install/releases/1.7.0/node_modules/jiti/lib/jiti.mjs` at top level. On GitHub Actions (`ubuntu-latest`), where Pi `1.7.0` is absent, `npm test` now crashes immediately with `ERR_MODULE_NOT_FOUND` rather than skipping 6 tests. Furthermore, [tests/load.test.js](file:///D:/github_softwares/pi-software-factory/tests/load.test.js#L202-L203) and [L323](file:///D:/github_softwares/pi-software-factory/tests/load.test.js#L323) copy `../factory-sandbox` from a sibling directory outside the repo—so even fixing the Pi `1.7.0` lookup in Phase G will still fail CI with `ENOENT` unless those two tests create self-contained fixtures.

2. **Phase B left two live security/tier bypasses open—and the prompt's over-prescription directly caused the secret-path gap.**
   - **Where:** [extensions/factory/actions.ts](file:///D:/github_softwares/pi-software-factory/extensions/factory/actions.ts#L147), [lib/gates.js](file:///D:/github_softwares/pi-software-factory/lib/gates.js#L122), [extensions/factory/index.ts](file:///D:/github_softwares/pi-software-factory/extensions/factory/index.ts#L98-L107), [lib/state.js](file:///D:/github_softwares/pi-software-factory/lib/state.js#L8-L9), [V0.5.2-BUILD-PROMPT.md](file:///D:/github_softwares/pi-software-factory/docs/V0.5.2-BUILD-PROMPT.md#L76-L78).
   - **Mechanism:**
     - `/factory replan` ([actions.ts](file:///D:/github_softwares/pi-software-factory/extensions/factory/actions.ts#L147)) still resets `state.spec.risk = "contained"`, silently stripping `wide`/`irreversible` gates whenever a high-risk ticket blocks and replans.
     - Prompt [L76-L78](file:///D:/github_softwares/pi-software-factory/docs/V0.5.2-BUILD-PROMPT.md#L76-L78) hardcoded `~/.pi/agent/factory/config.json` and `~/.pi/agent/factory/secret` instead of stating the invariant ("protect the resolved secret and config paths"). Consequently, `200fb32` hardcoded `.pi/agent/factory/(config.json|secret)` in [checkEditAllowed](file:///D:/github_softwares/pi-software-factory/lib/gates.js#L122) and matched only the literal env var name `FACTORY_SECRET_FILE` in [index.ts](file:///D:/github_softwares/pi-software-factory/extensions/factory/index.ts#L100). When `FACTORY_SECRET_FILE` points to any custom path, both `edit`/`write` and `bash`/`powershell` allow reading or overwriting the HMAC key.

3. **Phase A introduced a `VERIFY`/`REVIEW` wipeout bug on artifact/parameter typos and a new TypeScript `tsc` error.**
   - **Where:** [extensions/factory/state-tool.ts](file:///D:/github_softwares/pi-software-factory/extensions/factory/state-tool.ts#L286-L290), [L364-L365](file:///D:/github_softwares/pi-software-factory/extensions/factory/state-tool.ts#L364-L365), [L427-L428](file:///D:/github_softwares/pi-software-factory/extensions/factory/state-tool.ts#L427-L428), [lib/state.js](file:///D:/github_softwares/pi-software-factory/lib/state.js#L198-L207), [tests/recovery.test.js](file:///D:/github_softwares/pi-software-factory/tests/recovery.test.js#L13-L31).
   - **Mechanism:**
     - `ad02197` wired `reject(...)` -> `recoverToFix` onto parameter/artifact checks where source edits are *not* needed: missing/bad screenshot path in `record_browser` ([L365](file:///D:/github_softwares/pi-software-factory/extensions/factory/state-tool.ts#L365)) and missing/malformed `.factory/review.md` in `record_review` ([L428](file:///D:/github_softwares/pi-software-factory/extensions/factory/state-tool.ts#L428)). Even though `.factory/*` is writable in `VERIFY` and `REVIEW`, calling `record_review` before writing `.factory/review.md` (or omitting `## Follow-ups`) wipes `evidence.greenTest`, kicks the ticket back to `FIX`, forces re-running `run_test` + `record_verify`/`record_browser`, and burns 1 of 3 recovery attempts. Worse, [tests/recovery.test.js](file:///D:/github_softwares/pi-software-factory/tests/recovery.test.js#L24) asserts this exact missing-file kickback instead of testing `Verdict: FAIL`, `testTampering`, `record_browser` rejection, `independentReview` `FAIL`, or `jevGate` `FAIL`.
     - Running `tsc 7.0.2 --noEmit --strict` reveals a **new** `TS2345` error introduced at [state-tool.ts](file:///D:/github_softwares/pi-software-factory/extensions/factory/state-tool.ts#L365): `validateBrowserEvidence` returns an untyped object so `verdict.reason` is `string | undefined`, which `reject(reason: string)` rejects. Meanwhile the old `TS2345` cited in the prompt as `actions.ts:255` shifted to [actions.ts:259](file:///D:/github_softwares/pi-software-factory/extensions/factory/actions.ts#L259) after `200fb32`.

4. **Internal contradiction in Phase D (`independentReview` disable flag) and missing `gateOnInsufficientEvidence` closure.**
   - **Where:** [V0.5.2-BUILD-PROMPT.md](file:///D:/github_softwares/pi-software-factory/docs/V0.5.2-BUILD-PROMPT.md#L103-L106), [lib/jev-gates.js](file:///D:/github_softwares/pi-software-factory/lib/jev-gates.js#L86).
   - **Mechanism:** Prompt [L103-L106](file:///D:/github_softwares/pi-software-factory/docs/V0.5.2-BUILD-PROMPT.md#L103-L106) simultaneously commands: *"remove the `FACTORY_INDEPENDENT_DISABLED` pass-through from production"*, *"It may exist only behind an explicit test stub"*, and *"If disabled for wide/irreversible, the gate fails."* If removed from [lib/review.js](file:///D:/github_softwares/pi-software-factory/lib/review.js#L54-L56), no env flag exists to disable it (tests should use `FACTORY_PI_ENTRY` with a stub script, as [AGY-AUDIT-3.md](file:///D:/github_softwares/pi-software-factory/docs/AGY-AUDIT-3.md#L159) specified). Separately, [lib/jev-gates.js](file:///D:/github_softwares/pi-software-factory/lib/jev-gates.js#L86) still lets `config.jev.gateOnInsufficientEvidence === false` pass an `"insufficient"` browser verdict on `wide`/`irreversible`, which the prompt forgot to include in Phase D.

### High

5. **Release-gate Catch-22 and CI/workflow gaps block safe verification.**
   - **Where:** [V0.5.2-BUILD-PROMPT.md](file:///D:/github_softwares/pi-software-factory/docs/V0.5.2-BUILD-PROMPT.md#L5-L6), [L226-L228](file:///D:/github_softwares/pi-software-factory/docs/V0.5.2-BUILD-PROMPT.md#L226-L228), [L236-L243](file:///D:/github_softwares/pi-software-factory/docs/V0.5.2-BUILD-PROMPT.md#L236-L243), [L251-L262](file:///D:/github_softwares/pi-software-factory/docs/V0.5.2-BUILD-PROMPT.md#L251-L262); [.github/workflows/ci.yml](file:///D:/github_softwares/pi-software-factory/.github/workflows/ci.yml#L13-L20); [.github/workflows/release.yml](file:///D:/github_softwares/pi-software-factory/.github/workflows/release.yml#L15-L22).
   - **Mechanism:**
     - Section 5 forbids tagging/pushing `0.5.2` until *"clean install from the tag works in a temp project"*, which is impossible to verify against GitHub before the tag is pushed. Additionally, `~/.pi/agent/settings.json` on this host already registers `'git:github.com/RohannShetty/pi-software-factory'` globally (at `0.5.1`, not `0.3.3`), so `pi install ... -l` without an isolated `PI_CODING_AGENT_DIR` / `--no-extensions` will hit a duplicate `factory_state` conflict rather than proving a clean install.
     - Neither [ci.yml](file:///D:/github_softwares/pi-software-factory/.github/workflows/ci.yml) nor [release.yml](file:///D:/github_softwares/pi-software-factory/.github/workflows/release.yml) runs `npm ci` / `npm install` (required once `devDependencies` are added in Phase G for `npm run typecheck`), `release.yml` omits `typecheck`, and `ci.yml` only tests Node `[22, 24]`—omitting Node `26` where the `ℹ tests 0` bug exists.
     - Section 4 hardcodes Unix `/tmp/agy-audit4.*` redirection and specific `--model` / `--agent` flags inside the prompt instead of allowing cross-platform paths and runtime-discovered reviewer invocation.

6. **Phase A/B skipped the accepted structural refactor of `state-tool.ts` and `lib/state.js` recovery edge bugs.**
   - **Where:** [extensions/factory/state-tool.ts](file:///D:/github_softwares/pi-software-factory/extensions/factory/state-tool.ts#L292-L420), [lib/state.js](file:///D:/github_softwares/pi-software-factory/lib/state.js#L198-L207) & [L272](file:///D:/github_softwares/pi-software-factory/lib/state.js#L272).
   - **Mechanism:** `record_verify` and `record_browser` still duplicate ~45 lines of `greenTest`/`changedFiles`/`testTampering`/`verifyCommand` logic; `state-tool.ts` (`496` lines) and `actions.ts` (`replan`/`approve`) still never sync `ctx.ui.setStatus`/`setWidget`; [recoverToFix](file:///D:/github_softwares/pi-software-factory/lib/state.js#L198-L207) hardcodes `> 3` instead of using `config.limits`, logs a spurious `FIX` history step immediately before `BLOCKED` on the 4th rejection, and doesn't display `recoveryAttempts` in `summary()`; and [summary()](file:///D:/github_softwares/pi-software-factory/lib/state.js#L272) still prints `{ ok: true, skipped: true }` as `"PASS"` because `ok` is checked before `skipped`.

7. **Phase C–G ordering puts `tsc --noEmit` and CI test repair near the end (`G`) instead of first.**
   - **Where:** [V0.5.2-BUILD-PROMPT.md](file:///D:/github_softwares/pi-software-factory/docs/V0.5.2-BUILD-PROMPT.md#L82-L181).
   - **Mechanism:** Keeping Phase G near the bottom meant Phase A/B landed without `tsc` (creating [state-tool.ts:365](file:///D:/github_softwares/pi-software-factory/extensions/factory/state-tool.ts#L365)) and without fixing CI's host-path dependency (breaking CI on `tests/recovery.test.js` and `tests/guards.test.js`). Also, Phase H (`lib/jev.js`) is already committed in `6b0d60b`, so placing it as future "Required work" invites churn on working code.

### Medium

8. **Prompt contradicts itself on dogfooding and forces test breakage without naming affected suites.**
   - **Where:** [V0.5.2-BUILD-PROMPT.md](file:///D:/github_softwares/pi-software-factory/docs/V0.5.2-BUILD-PROMPT.md#L31-L32), [tests/load.test.js](file:///D:/github_softwares/pi-software-factory/tests/load.test.js#L284-L289), [tests/init.test.js](file:///D:/github_softwares/pi-software-factory/tests/init.test.js#L18-L22) & [L69](file:///D:/github_softwares/pi-software-factory/tests/init.test.js#L69).
   - **Mechanism:** Ground rule [L31-L32](file:///D:/github_softwares/pi-software-factory/docs/V0.5.2-BUILD-PROMPT.md#L31-L32) forbids running the loop on the package "until the suite is green" (it was already green locally at `47/47`, and Phase B ran cleanly without leaving `.factory/` artifacts), and hardcodes `D:/github_softwares/factory-sandbox`. Meanwhile, Phase F omits updating [tests/load.test.js](file:///D:/github_softwares/pi-software-factory/tests/load.test.js#L288-L289) (which currently expects `record_retro` to auto-append `CONSTRAINTS.md`) and [tests/init.test.js](file:///D:/github_softwares/pi-software-factory/tests/init.test.js#L18-L22) (which hardcodes exact length `3` for `initProject` outputs).

9. **Several accepted fixes from [AGY-AUDIT-3-RESPONSE.md](file:///D:/github_softwares/pi-software-factory/docs/AGY-AUDIT-3-RESPONSE.md) were dropped from the build prompt.**
   - **Where:** [extensions/factory/ui.ts](file:///D:/github_softwares/pi-software-factory/extensions/factory/ui.ts#L244), [extensions/factory/actions.ts](file:///D:/github_softwares/pi-software-factory/extensions/factory/actions.ts#L106-L118) & [L180](file:///D:/github_softwares/pi-software-factory/extensions/factory/actions.ts#L180), [lib/git.js](file:///D:/github_softwares/pi-software-factory/lib/git.js#L88) & [L110](file:///D:/github_softwares/pi-software-factory/lib/git.js#L110), [lib/config.js](file:///D:/github_softwares/pi-software-factory/lib/config.js#L95-L97), [lib/state.js](file:///D:/github_softwares/pi-software-factory/lib/state.js#L165-L178).
   - **Mechanism:** Dropped items include: `$hetty` POSIX shell expansion in `updateVendoredSkills` ([ui.ts:244](file:///D:/github_softwares/pi-software-factory/extensions/factory/ui.ts#L244)), `.factory/metrics.jsonl` ledger for `v0.6.0` gating, `specDigest` + `planVersion` + `ctx.mode` binding on `/factory approve` ([actions.ts:180](file:///D:/github_softwares/pi-software-factory/extensions/factory/actions.ts#L180)), post-review `changedFiles` recheck, `...tests` `ENAMETOOLONG` + `-z` in `lib/git.js`, stage-aware `/factory resume`, and Windows `EPERM`/`EBUSY` + `.tmp` cleanup in `saveProjectConfig`/`writeState`.

---

## 3. Stale-Fact Table

| Claim in [V0.5.2-BUILD-PROMPT.md](file:///D:/github_softwares/pi-software-factory/docs/V0.5.2-BUILD-PROMPT.md) (or docs) | Why it is stale / false | Source of truth to use instead |
|---|---|---|
| `main contains an unreleased provider correction` ([L38-L39](file:///D:/github_softwares/pi-software-factory/docs/V0.5.2-BUILD-PROMPT.md#L38-L39)) as the only unreleased change | `main` now has 6 commits past `v0.5.1` (`694ea99`, `0198b45`, `6b0d60b`, `ea42a6e`, `ad02197`, `200fb32`), including Phase A and Phase B | `git log v0.5.1..HEAD --oneline` and `git status --short` |
| `Tests: 47/47 locally, but CI currently runs 39 pass / 6 skipped` ([L40-L41](file:///D:/github_softwares/pi-software-factory/docs/V0.5.2-BUILD-PROMPT.md#L40-L41)) | Locally **52/52** across 10 files (`47 + 5` from `recovery.test.js` + `guards.test.js`); `39+6=45` was already stale against `47` (`47-6=41`); CI now **crashes** on `1.7.0` `jiti` imports in `recovery.test.js` & `guards.test.js` | Run `npm test` and inspect `tests/*.test.js` + `.github/workflows/ci.yml` |
| Phase A (`VERIFY`/`REVIEW` deadlock) is unstarted ([L48-L68](file:///D:/github_softwares/pi-software-factory/docs/V0.5.2-BUILD-PROMPT.md#L48-L68)) | Implemented in `ad02197`, with remaining bugs: artifact typos kick back to `FIX`, `state-tool.ts:365` fails `tsc`, `state.js:272` prints skipped as `PASS`, `recovery.test.js` crashes CI | Inspect [lib/state.js](file:///D:/github_softwares/pi-software-factory/lib/state.js), [extensions/factory/state-tool.ts](file:///D:/github_softwares/pi-software-factory/extensions/factory/state-tool.ts), [tests/recovery.test.js](file:///D:/github_softwares/pi-software-factory/tests/recovery.test.js) |
| Phase B (reset / risk downgrade / global paths / powershell) is unstarted ([L69-L81](file:///D:/github_softwares/pi-software-factory/docs/V0.5.2-BUILD-PROMPT.md#L69-L81)) | Implemented in `200fb32`, except `replan` resets `risk` to `"contained"`, custom `FACTORY_SECRET_FILE` is unguarded, and `guards.test.js` crashes CI | Inspect [actions.ts](file:///D:/github_softwares/pi-software-factory/extensions/factory/actions.ts#L147), [gates.js](file:///D:/github_softwares/pi-software-factory/lib/gates.js#L122), [index.ts](file:///D:/github_softwares/pi-software-factory/extensions/factory/index.ts#L98-L107), [tests/guards.test.js](file:///D:/github_softwares/pi-software-factory/tests/guards.test.js) |
| `Fix actions.ts:255` ([L171](file:///D:/github_softwares/pi-software-factory/docs/V0.5.2-BUILD-PROMPT.md#L171)) | Shifted to [actions.ts:259](file:///D:/github_softwares/pi-software-factory/extensions/factory/actions.ts#L259) after `200fb32`; Phase A also added `TS2345` at [state-tool.ts:365](file:///D:/github_softwares/pi-software-factory/extensions/factory/state-tool.ts#L365) | Run `npm run typecheck` (`tsc --noEmit`) |
| `instead of hardcoding 1.7.0` in `load.test.js` only ([L174-L176](file:///D:/github_softwares/pi-software-factory/docs/V0.5.2-BUILD-PROMPT.md#L174-L176)) | `1.7.0` is now hardcoded in **three** test files (`load.test.js`, `recovery.test.js`, `guards.test.js`), and `load.test.js` also depends on external `../factory-sandbox` | Search `tests/*.test.js` for host-path & sibling-repo assumptions |
| Phase H (`Keep the provider stack correct`) needs `askJev` live run + `EVIDENCE.md` ([L182-L193](file:///D:/github_softwares/pi-software-factory/docs/V0.5.2-BUILD-PROMPT.md#L182-L193)) | Provider logic and live TypeSafe + OpenCode Go proof are already committed in `6b0d60b` ([lib/jev.js](file:///D:/github_softwares/pi-software-factory/lib/jev.js), [docs/EVIDENCE.md](file:///D:/github_softwares/pi-software-factory/docs/EVIDENCE.md#L203-L221)); README no longer has wrong Vercel URL | Inspect [lib/jev.js](file:///D:/github_softwares/pi-software-factory/lib/jev.js), [tests/jev.test.js](file:///D:/github_softwares/pi-software-factory/tests/jev.test.js), [README.md](file:///D:/github_softwares/pi-software-factory/README.md#L103-L126) |
| `global Pi install is still v0.3.3` ([AGY-AUDIT-3-RESPONSE.md:114](file:///D:/github_softwares/pi-software-factory/docs/AGY-AUDIT-3-RESPONSE.md#L114)) | `~/.pi/agent/settings.json` points to `git:github.com/RohannShetty/pi-software-factory`, whose checkout is already `0.5.1` | Inspect `~/.pi/agent/settings.json` and `pi list` at runtime |

---

## 4. Hardcoded-vs-Invariant Table

| Exact text in [V0.5.2-BUILD-PROMPT.md](file:///D:/github_softwares/pi-software-factory/docs/V0.5.2-BUILD-PROMPT.md) | Classification | Rewrite guidance |
|---|---|---|
| `v0.5.2` / `v0.5.1` ([L1, L5, L37, L246, L261](file:///D:/github_softwares/pi-software-factory/docs/V0.5.2-BUILD-PROMPT.md#L1)) | **Hardcoded fact (discover)** | Discover version/tag from [package.json](file:///D:/github_softwares/pi-software-factory/package.json) and `git describe --tags --abbrev=0`; determine bump per [docs/RELEASING.md](file:///D:/github_softwares/pi-software-factory/docs/RELEASING.md). |
| `47/47 locally, but CI currently runs 39 pass / 6 skipped` ([L40-L41](file:///D:/github_softwares/pi-software-factory/docs/V0.5.2-BUILD-PROMPT.md#L40-L41)) | **Stale hardcoded fact (discover)** | Remove counts; require discovering test status by running `npm test` and auditing CI workflow parity. |
| `D:/github_softwares/factory-sandbox` ([L32, L222](file:///D:/github_softwares/pi-software-factory/docs/V0.5.2-BUILD-PROMPT.md#L32)) | **Hardcoded local path (discover/isolate)** | State invariant: run live loop proofs in a fresh temporary copy of a sandbox repo (or generated fixture); never leave `.factory/` state in the package repo. |
| `ALLOWED gains VERIFY: ["REVIEW", "FIX"] ... recoverToFix(state, reason) ... Cap recovery at 3` ([L56-L65](file:///D:/github_softwares/pi-software-factory/docs/V0.5.2-BUILD-PROMPT.md#L56-L65)) | **Over-prescription -> Invariant** | State invariant: gate rejections requiring code/test changes transition to `FIX`, clear stale green evidence, record reason/origin, and bound per-plan recovery retries using configured limits before entering `BLOCKED` without losing evidence. |
| `define RISK_RANK = { contained: 0, wide: 1, irreversible: 2 }` ([L73](file:///D:/github_softwares/pi-software-factory/docs/V0.5.2-BUILD-PROMPT.md#L73)) | **Over-prescription -> Invariant** | State invariant: risk order `contained < wide < irreversible` is monotonic within a ticket (across `SPEC` edits and `/factory replan`); spec edits clear prior approval. |
| `Protect ~/.pi/agent/factory/config.json and ~/.pi/agent/factory/secret` ([L76-L78](file:///D:/github_softwares/pi-software-factory/docs/V0.5.2-BUILD-PROMPT.md#L76-L78)) | **Unsafe hardcoded path -> Invariant** | State invariant: block `edit`/`write` and every shell tool (`bash`, `powershell`) from reading/modifying repo `.factory/{state,config}.json`, global factory config, and the **resolved** signing secret path (including `FACTORY_SECRET_FILE`). |
| `Match ^(?:#\|ℹ)\s*tests\s+0, ^(?:#\|ℹ)\s*pass\s+0` ([L89](file:///D:/github_softwares/pi-software-factory/docs/V0.5.2-BUILD-PROMPT.md#L89)) | **Over-prescription + Invariant** | State invariant: zero executed or all-skipped test runs (including Node 26 `ℹ` reporter) never count as red or green and never overwrite `greenTest`; charge zero-test and passing `RED_TEST` runs to the configured invalid-run budget. |
| `Do not add OpenRouter back... TypeSafe (typesafe) and OpenCode Go (opencode-go)` ([L25-L28](file:///D:/github_softwares/pi-software-factory/docs/V0.5.2-BUILD-PROMPT.md#L25-L28)) | **Non-negotiable product invariant** | Keep concise in one place (provider constraints), without duplicating into a fake future work phase (`H`). |
| `jevGate ... wide/irreversible fail closed; contained may still skip` ([L101-L106](file:///D:/github_softwares/pi-software-factory/docs/V0.5.2-BUILD-PROMPT.md#L101-L106)) | **Non-negotiable gate invariant** | Keep exact fail-closed behavior for `wide`/`irreversible` (including disabled Jev, insufficient browser evidence, and no production bypass flag for independent review). |
| `stdio: ["pipe", "pipe", "pipe"]`, `--tools read,grep,find,ls`, `--no-skills ... --no-approve`, `FACTORY_REVIEW_JSON: {...}` ([L123-L130](file:///D:/github_softwares/pi-software-factory/docs/V0.5.2-BUILD-PROMPT.md#L123-L130)) | **Mixed (security invariant + implementation detail)** | Keep invariants: prompt delivered without OS argv limits (`stdin`/file), strictly read-only tools (no shell), isolated from repo skills/context/extensions/project-trust, untrusted quote boundary for worker prose, and unambiguous machine-validated verdict parsing (sentinel or `--mode json`). |
| `reject \r/\n; max 160 characters ... cap at 30 rules ... !ctx.hasUI` ([L149-L160](file:///D:/github_softwares/pi-software-factory/docs/V0.5.2-BUILD-PROMPT.md#L149-L160)) | **Boundary & safety invariant** | Keep invariants: worker only proposes single-line bounded constraints; only an interactive human command writes normalized deduplicated rules up to the 30-rule cap; injected only at kickoff/`SPEC`/`REVIEW`. |
| `Fix actions.ts:255 ... instead of hardcoding 1.7.0` ([L171-L176](file:///D:/github_softwares/pi-software-factory/docs/V0.5.2-BUILD-PROMPT.md#L171-L176)) | **Hardcoded fact -> Invariant** | State invariant: compile-time `typecheck` passes with zero errors (`npm run typecheck`) and `npm test` runs all tests without host-version hardcoding or external sibling directories, with zero skipped tests in CI. |
| `agy --model gemini-4-hydrogen-xhigh --agent thermo-nuclear-code-quality-review-subagent ... > /tmp/...` ([L236-L243](file:///D:/github_softwares/pi-software-factory/docs/V0.5.2-BUILD-PROMPT.md#L236-L243)) | **Brittle environment prescription** | Instruct the agent to submit a factual audit brief to an independent `agy` review (discovering/preserving OS-safe output paths) without hardcoding Unix `/tmp` or fixed model IDs if environment differs. |

---

## 5. Missing Phase B / C–H Requirements

1. **Close Phase A/B regressions and gaps:**
   - Preserve `state.spec.risk` in `/factory replan` ([actions.ts:147](file:///D:/github_softwares/pi-software-factory/extensions/factory/actions.ts#L147)).
   - Protect the dynamically resolved `SECRET_FILE` (`FACTORY_SECRET_FILE`) and global config path in **both** [checkEditAllowed](file:///D:/github_softwares/pi-software-factory/lib/gates.js#L122) and the `tool_call` `bash`/`powershell` hook ([index.ts:98-107](file:///D:/github_softwares/pi-software-factory/extensions/factory/index.ts#L98-L107)).
   - Do **not** kick `VERIFY -> FIX` or wipe `greenTest` on fixable artifact/invocation errors in `record_browser` (bad path/missing screenshot) or missing/malformed `.factory/review.md` (`record_review` missing `## Follow-ups` or short text); reserve `recoverToFix` for real code/test/verification rejections (`Verdict: FAIL`, `testTampering`, `verifyCommand` failure, `independentReview` `FAIL`, `jevGate` failure), and update [tests/recovery.test.js](file:///D:/github_softwares/pi-software-factory/tests/recovery.test.js) to test those real mechanisms.
   - Fix [lib/state.js:272](file:///D:/github_softwares/pi-software-factory/lib/state.js#L272) (`summary()` checking `ok` before `skipped`), display `recoveryAttempts` in `summary()`, and make recovery limits respect `config.limits` without emitting a fake `FIX` history entry on block.
   - Fix the new Phase A TypeScript error at [state-tool.ts:365](file:///D:/github_softwares/pi-software-factory/extensions/factory/state-tool.ts#L365).
   - Add `hasHost`/local-`devDependencies` resolution to `tests/recovery.test.js`, `tests/guards.test.js`, and `tests/load.test.js`, and make [tests/load.test.js](file:///D:/github_softwares/pi-software-factory/tests/load.test.js#L202) independent of `../factory-sandbox`.

2. **Structural cleanup accepted in [AGY-AUDIT-3-RESPONSE.md](file:///D:/github_softwares/pi-software-factory/docs/AGY-AUDIT-3-RESPONSE.md) but missing from prompt:**
   - Extract shared pre-verify checks (`runPreVerifyChecks`) to eliminate the ~45-line duplication between `record_verify` and `record_browser`, and decompose [state-tool.ts](file:///D:/github_softwares/pi-software-factory/extensions/factory/state-tool.ts) cleanly.
   - Extract `commitState(cwd, state, ctx)` so every state transition (tool and `/factory replan`/`approve`) updates `ctx.ui.setStatus`/`setWidget`.
   - Fix `$hetty` POSIX shell expansion in `updateVendoredSkills` ([ui.ts:244](file:///D:/github_softwares/pi-software-factory/extensions/factory/ui.ts#L244)) using `execFile`/`spawn` without shell interpolation.
   - Make `/factory resume` ([actions.ts:106-118](file:///D:/github_softwares/pi-software-factory/extensions/factory/actions.ts#L106-L118)) stage-aware instead of replaying the initial `TRIAGE` prompt at `VERIFY`/`REVIEW`/`BLOCKED`.
   - Fix `saveProjectConfig` ([lib/config.js:95-97](file:///D:/github_softwares/pi-software-factory/lib/config.js#L95-L97)) Windows `EPERM`/`EBUSY` retries and clean up failed `.tmp` files in `writeState` ([lib/state.js:165-178](file:///D:/github_softwares/pi-software-factory/lib/state.js#L165-L178)).
   - Emit `.factory/metrics.jsonl` on `DONE`/`BLOCKED` so `v0.6.0` read-only fan-out has empirical gating data.

3. **Gate integrity & Windows completeness (Phases D–F):**
   - Phase D: Close [lib/jev-gates.js:86](file:///D:/github_softwares/pi-software-factory/lib/jev-gates.js#L86) so `gateOnInsufficientEvidence: false` cannot pass `wide`/`irreversible`, and bound Jev input payload sizes cleanly inside `jevGate`.
   - Phase E: Resolve the same-model policy when `availableModelIds(ctx).length > 1` (warn vs reject unless `allowSameModelReviewer`); bind `/factory approve` to `specDigest`, `planVersion`, and `ctx.mode` and verify it in `record_review`; re-check `changedFiles` after `independentReview`; fix `...tests` `ENAMETOOLONG` and add `-z` in [lib/git.js:88,110](file:///D:/github_softwares/pi-software-factory/lib/git.js#L88); handle `independentReview` entrypoint cleanly when `process.argv[1]` is absent or compiled.
   - Phase F: Update `/factory help`, `index.ts` command completions, [tests/load.test.js:288](file:///D:/github_softwares/pi-software-factory/tests/load.test.js#L288), and [tests/init.test.js:18-22,69](file:///D:/github_softwares/pi-software-factory/tests/init.test.js#L18-L22) when `CONSTRAINTS.md` moves from `record_retro` to `/factory learn` + `initProject`.

---

## 6. Proposed Prompt Outline (Principle-Based, No Code Recipes)

1. **Role, Goal & Discovery-First Protocol**
   - Inspect current `git log`, `package.json` version, `npm test`, `npm run typecheck` (once wired), and Pi host capabilities/models/auth names (`hasKey` only) before acting.
   - Code wins over stale docs; treat [AGY-AUDIT-3.md](file:///D:/github_softwares/pi-software-factory/docs/AGY-AUDIT-3.md) and [AGY-AUDIT-3-RESPONSE.md](file:///D:/github_softwares/pi-software-factory/docs/AGY-AUDIT-3-RESPONSE.md) as baseline verification targets.
   - Do not modify `skills/vendor/`, re-introduce OpenRouter, expose Vercel in setup menus, or leave `.factory/` state in the package repository.

2. **Phase 1 — Typecheck, CI Parity & Test Harness Hygiene (Do First)**
   - Add `tsconfig.json` (`strict`, `noEmit`, `NodeNext`) and `devDependencies` (`typescript`, `@types/node`, Pi host, `typebox`) while keeping `peerDependencies` `"*"`.
   - Fix all TS/JSDoc boundary errors and eliminate avoidable `any` casts across extensions and `lib/`.
   - Eliminate hardcoded Pi release paths and sibling-repo dependencies (`../factory-sandbox`) from `tests/` so `npm test` runs with **0 skips** locally and in CI.
   - Update CI/release workflows: run `npm ci`, `npm test`, and `npm run typecheck` across supported Node versions (including Node 26); gate GitHub Release creation on `success()`.

3. **Phase 2 — Close Remaining Phase A/B Gaps & Deduplicate `VERIFY`/`state-tool`**
   - Preserve monotonic `risk` across `SPEC` edits and `/factory replan`; clear approvals on spec change and bind approval evidence (`specDigest`, `planVersion`, `mode`).
   - Guard all harness-owned files including resolved `FACTORY_SECRET_FILE` across `edit`, `write`, `bash`, and `powershell`.
   - Fix `summary()` skipped-vs-PASS rendering, make `recoverToFix` apply only to genuine code/test/gate rejections (not fixable artifact typos) within configurable limits, deduplicate `VERIFY` checks, and sync `ctx.ui` status/widget across all transitions.
   - Fix `$hetty` shell-expansion risks and Windows atomic-write retries/cleanup.

4. **Phase 3 — Zero-Test, Invalid-Run Budgets & UI/Command Hardening**
   - Reject zero-test and all-skipped output across all supported runners including Node 26's `ℹ` reporter; never record `greenTest` on zero-test runs.
   - Charge zero-test runs and passing `RED_TEST` runs to the configurable invalid-run budget before blocking.
   - Unify UI surface detection (`frontend`/`web` parity with `init`) and reject masked shell fallbacks, inline eval no-ops, and list-only test flags.

5. **Phase 4 — Fail-Closed Judges & Read-Only Independent Reviewer Protocol**
   - Fail closed on `wide`/`irreversible` whenever Jev is disabled/unavailable or reports insufficient browser evidence; remove `FACTORY_INDEPENDENT_DISABLED` from production.
   - Keep `contained` advisory when Jev is unconfigured, record accurate probability/confidence semantics for `noul` vs `choice`, and bound Jev payload sizes.
   - Deliver reviewer prompts without CLI `argv` length limits, isolate the reviewer with read-only tools and no ambient skills/context/project-trust, quote worker prose as untrusted data, include bounded untracked-file excerpts, check `changedFiles` post-review, fix `testTampering` Windows argv/expansion edges, enforce multi-model reviewer preference + explicit same-model audit logging, and parse a strict final verdict contract.

6. **Phase 5 — Curated Learning Edge, Stage-Aware UX & Metrics Ledger**
   - Separate proposal (`record_retro`) from interactive human acceptance (`/factory learn`), enforcing single-line bounded normalized rules up to the 30-rule cap.
   - Inject active constraints only into kickoff, `SPEC`, and `REVIEW` contexts; surface status in `doctor`, `init`, and `help`; update affected existing tests.
   - Record minimal `.factory/metrics.jsonl` outcomes on `DONE`/`BLOCKED` and make `/factory resume` stage-appropriate.

7. **Phase 6 — Verification, Release-Candidate Audit & Tagging Gate**
   - Extend the existing suite rather than maintaining duplicate manual checklists; prove failure paths live in an isolated temporary sandbox (including `wide` independent review) and validate clean package loading in an isolated Pi agent environment.
   - Verify docs (`README.md`, `CHANGELOG.md`, `docs/RELEASING.md`) accurately reflect install channels (explicitly marking npm unpublished) and current commands/limitations.
   - Submit an independent audit brief on the release candidate, resolve critical/high findings, and only then tag/push/verify CI & GitHub Release.

---

## 7. Release-Gate Corrections

1. **Break the tag-vs-install Catch-22:** Pre-tag release gates must verify `pi install <local-checkout-or-packed-tgz> -l` inside an isolated temporary `PI_CODING_AGENT_DIR` (preventing collision with the user's global `git:github.com/RohannShetty/pi-software-factory` entry). Tag verification via `git:...<tag>` happens *after* tagging/pushing as a post-release verification step.
2. **Require zero skips and CI workflow parity:** A green local `npm test` is insufficient if CI omits `npm ci`, `npm run typecheck`, or Node 26, or if tests depend on `~/.pi/agent/install/releases/...` or `../factory-sandbox`. Require `npm ci && npm test && npm run typecheck` to be green on CI across Node 22/24/26.
3. **Separate RC readiness from release publication:** Clarify that AGY Audit #4 audits the **untagged release candidate** (`package.json` version bumped or ready to bump, docs updated, all gates green). Only after Audit #4 critical/high findings are closed or accepted in writing may the agent tag, push, and verify the GitHub Release workflow.
4. **Update unpublished-channel docs everywhere:** Update not just [README.md:28](file:///D:/github_softwares/pi-software-factory/README.md#L28) & [L188](file:///D:/github_softwares/pi-software-factory/README.md#L188), but also [docs/RELEASING.md:51](file:///D:/github_softwares/pi-software-factory/docs/RELEASING.md#L51) and [docs/REFERENCES.md:20](file:///D:/github_softwares/pi-software-factory/docs/REFERENCES.md#L20) so no doc instructs users to install a 404 npm package.
5. **Preserve provider stack check without re-doing Phase H code:** Confirm live `askJev` readiness for configured providers (`hasKey` / status only, never printing secrets) and refresh [docs/EVIDENCE.md](file:///D:/github_softwares/pi-software-factory/docs/EVIDENCE.md) only if behavior changed.

---

## 8. Live-Web Research That Changes the Answer

1. **`pi-software-factory-gated` is still unpublished (HTTP 404 on npm):**
   - Verified via `https://registry.npmjs.org/pi-software-factory-gated` (HTTP 404) and `site:npmjs.com "pi-software-factory-gated"` (no package found; [pi.dev](https://vertexaisearch.cloud.google.com/grounding-api-redirect/AUZIYQGWj2poaJkkAI9AHrqggm-0lW2ApHp4PgOwQNE7FRHFwIbKj4U4F00gOfVO20yQ23Zn1YEBWO7uA3_CoPemadg2bGsfxBm6WbVVtJk5rVi9yledUHoRk8z_EZo4leRc_QVRHmug1EBX4-xomr3mmQ2XoWw=) / [npmjs.com](https://vertexaisearch.cloud.google.com/grounding-api-redirect/AUZIYQFlg5PWE9g0I6JMzyUlIAy4jFjVq2OhORb5I2A5QOtQi_hPoH0vC6SS3xqUkhWs23zqNJqPfvBbNy54aVzEjPp-pCkfDq3P4BOpkIp8FYe3HDAFBNbGOy5hnMBx9xjgnd_IxSjWPEmZzv2rZVan4xIrwuzH)).
   - **Impact:** All docs must drop/mark `npm:pi-software-factory-gated@...` as unavailable and point users to pinned Git tags/tarballs.

2. **TypeScript `7.0.2` is the current npm `typescript@latest` and matches the host's installed `tsc` (`7.0.2`); `@earendil-works/pi-coding-agent@1.7.0` bundles `jiti@2.7.0` and `typebox@1.3.27`:**
   - Verified via npm registry (`typescript@7.0.2`, `typebox@1.4.7`, `@earendil-works/pi-coding-agent@1.7.0` — [Microsoft TS 7](https://vertexaisearch.cloud.google.com/grounding-api-redirect/AUZIYQEGZFcW2Znq1um8mekmPWAAJZSK7XCe_DmlzPHc1VWr8lgvzgO0xVTLm3S3qPpJXuLfd9ZXtnBkFCN7Yh-m0My8D2D_Vp84JXqywZqO4QcI1F_KQYKi9_AZ4Jfa9rv2XmRQs7HJ5cI0gfOctmPpiD6dVaglQfDLoflj), [npmjs.com](https://vertexaisearch.cloud.google.com/grounding-api-redirect/AUZIYQGgt9RSvRo6JL9agKbrGuWWdUudj2mhigkKkwQs4hEbPTd0vjSAANfHYKvBLAiHEu6dn6aTExWHdszcmZklcBVwyJXqhnBVa7viW-oTmIyaV3b15GYXuG6u0mW44YAj8jqw-0r9zD_uAqXx9R-hhg056RgN)) and local Pi 1.7.0 `package.json`.
   - **Impact:** Do not pin TS `5.8` if testing with TS 7 (`7.0.2` already runs cleanly against this repo and caught `actions.ts:259` and `state-tool.ts:365`). Adding `@earendil-works/pi-coding-agent` and `typebox` to `devDependencies` also supplies `jiti` in `node_modules` for CI tests without installing Pi globally on CI runners.

3. **TypeSafe System One `noul` vs `choice` semantics and Vercel AI Gateway routing:**
   - Verified via [docs.typesafe.ai](https://vertexaisearch.cloud.google.com/grounding-api-redirect/AUZIYQHFzFArOSMGIrISETfWyCPHqnWKddxWWrxKUdzz7TMLKNlu7nnT6_j6OpJQpu9XB-lHJrD0j2hTZh7bwbCGF1N784mP0hh0HOM6Wwa7MeAaGWLosT7bBzpMfA==) (`noul` returns `[0,1]` probability without a standalone `confidence` field; `jev-1.14` context limits apply) and [Vercel AI SDK / Gateway docs](https://vertexaisearch.cloud.google.com/grounding-api-redirect/AUZIYQFxm8895Jnwp7x5TAAwk122FG09FKisdrjZEXaonH_hM0Ni-t2ww2A_zRYtgh6Kaj9cvHVYj9XB_3yFC62mnrddT1c09rfUAqAStLkzjcdOfUkQIvCdKz-9VsFpEbXoZiznfN8d34FPg0oDiEblC4c=) + Pi `1.7.0` catalogs (`https://ai-gateway.vercel.sh/typesafe/v1` serves `typesafe-ai/jev` and `jev-1.14.0`).
   - **Impact:** Confirms Phase D must keep confidence honest on `noul`/missing fields, bound payload sizes sent to `jevGate`, and treat `lib/jev.js` endpoints as settled.
