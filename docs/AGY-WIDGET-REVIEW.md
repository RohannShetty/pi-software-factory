# AGY review — compact factory widget

- Auditor: `agy` 1.5.22
- Model: `gemini-4-hydrogen-xhigh`
- Agent: `thermo-nuclear-code-quality-review-subagent`
- Mode: sandboxed, read-only
- Date: 2026-12-05
- Brief: `docs/AGY-WIDGET-REVIEW-BRIEF.md`
- Verdict: **Request Changes** — width/UTF-16 crash vector, `/factory status`
  clobber, stale approval chip, BLOCKED markers, and test gaps.
- Disposition: critical/high/medium findings fixed in the working tree; low
  structural findings addressed by the single-builder rewrite.

The claude-mem outage notice was removed from the raw output; it is not part of
the review.

---

## Verdict: **Request Changes (Do Not Approve)**

The compact widget direction (themed Pi `Component` for TUI, plain lines for RPC) fits Pi 1.7/1.8's `setWidget` contract, and `npm run typecheck` plus all 104 tests in `npm test` pass today. However, the change fails the maintainability and correctness bars:

1. **Confirmed Pi TUI crash vector** from a custom UTF-16 `.length` truncator (`truncate` / `renderSegments`) that overflows terminal columns on wide Unicode characters or tabs, splits surrogate pairs, and drops overflow text without an ellipsis.
2. **Broken `/factory status` integration** that overwrites the `"factory"` widget slot with the 20-line `summary()` array, which Pi clips at 10 lines (`MAX_WIDGET_LINES`).
3. **Inaccurate domain formatting** (`BLOCKED` pipeline markers, stale `humanApprovals`, missing browser/verify/pending-review chips, truncated `/factory replan` at 80 columns).
4. **Structural duplication and dead code**: `widget.ts` maintains two parallel renderers (`*Segments` vs `factoryWidgetLines` / `plainPipeline`) that have already drifted, duplicates `WidgetComponent` instead of Pi's `Component`, types the boundary as `any`, and leaves `!state` and `state.tampered` branches unreachable from live callers.
5. **Misleading tests** in `tests/widget.test.js` that mock out ANSI codes and assert `.length <= width` instead of `visibleWidth`.

---

## Confirmed Defects by Severity

### Critical / High

#### 1. Width overflow and UTF-16 truncation can crash Pi's TUI renderer
- **Where:** [extensions/factory/widget.ts](file:///D:/github_softwares/pi-software-factory/extensions/factory/widget.ts#L24-L42) (`widget.ts:24-42`), compared against Pi host [tui-main-screen.js](file:///D:/github_softwares/pi-software-factory/node_modules/@earendil-works/pi-tui/dist/tui-main-screen.js#L473-L504) and [utils.js](file:///D:/github_softwares/pi-software-factory/node_modules/@earendil-works/pi-tui/dist/utils.js#L1165-L1288).
- **Failure mechanism:**
  - `truncate` and `renderSegments` measure UTF-16 code units (`text.length`) and slice with `text.slice(0, width - 1)` instead of measuring terminal display columns (`visibleWidth`) and grapheme clusters.
  - Wide glyphs (CJK, emoji, width 2) and `\t` (width 3 in Pi's `normalizeTerminalOutput`) have `.length === 1` (or `2` for surrogate pairs), so `truncate()` passes lines whose `visibleWidth(line) > width` (verified directly: `ticket.id = "漢字測試"` at `width = 14` yields `visibleWidth = 16`; `"票据-🔥-123"` at `width = 40` yields `visibleWidth = 42`; `"a\tb"` at `width = 14` yields `visibleWidth = 16`). In Pi's `TuiMainScreen.doRender()` (`tui-main-screen.js:473-504`), any rendered line with `visibleWidth(line) > width` triggers `this.stop()` and throws `Rendered line N exceeds terminal width`.
  - `text.slice(0, width - 1)` can bisect astral surrogate pairs (`"🚀x"` -> lone high surrogate + `"…"`), and unstripped `\n`/`\r`/`\x1b` inside `ticket.id` or `stage` splits a single line or injects raw escapes into `output.append(line)`.
  - At exact segment boundaries (`remaining === 0`), `renderSegments` exits at `if (remaining <= 0) break;` without emitting `"…"` (`width = 9` on the header emits `"◆ FACTORY"` while silently dropping the ticket ID, stage, and risk).
- **Concrete fix:** Delete `truncate()` and `renderSegments()` completely. Sanitize dynamic strings with `replaceControlCharacters()` and pass each styled line through `truncateToWidth(line, width, "…")` from `@earendil-works/pi-tui`.

#### 2. `/factory status` (plus `/factory verify` and `/factory help`) clobbers the compact widget and gets truncated at 10 lines by Pi
- **Where:** [extensions/factory/actions.ts](file:///D:/github_softwares/pi-software-factory/extensions/factory/actions.ts#L207-L218) (`actions.ts:207-218`, also `actions.ts:284` and `actions.ts:351`), compared against Pi host [interactive-mode.js](file:///D:/github_softwares/pi-software-factory/node_modules/@earendil-works/pi-coding-agent/dist/modes/interactive/interactive-mode.js#L2037-L2046) and `interactive-mode.js:2099`.
- **Failure mechanism:**
  - `/factory status` calls `ctx.ui.setWidget("factory", body.split("\n"))` with the exact `"factory"` widget key. That replaces the compact `FactoryWidget` component above the editor with the 20-line plain-text `summary()` array until the next `factory_state` tool mutation.
  - Because `InteractiveMode.MAX_WIDGET_LINES` is `10` in both Pi 1.7 and Pi 1.8 (`interactive-mode.js:2040,2099`), Pi slices the 20-line `summary()` array to 10 lines and appends `... (widget truncated)`. Lines 11–20 (plan version, red/green status, fix attempts, recoveries, independent review, browser, review, retro, next action) are hidden in TUI. `/factory help` (`17` lines at `actions.ts:351`) suffers the same 10-line cut and also clobbers `"factory"`.
- **Concrete fix:** Stop writing full-detail command output to the `"factory"` status slot. Emit `/factory status`, `/factory verify`, and `/factory help` through a transcript custom message (`pi.sendMessage({ customType: ..., content: body, display: true })` from `index.ts`) or a dedicated non-status output path (`ctx.ui.custom` / `notify`), leaving `"factory"` owned solely by `syncUi`.

---

### Medium

#### 3. Stale `humanApprovals` falsely render as `approval ✓`
- **Where:** [extensions/factory/widget.ts](file:///D:/github_softwares/pi-software-factory/extensions/factory/widget.ts#L105-L107) (`widget.ts:105-107`, `widget.ts:190`), compared against [lib/state.js](file:///D:/github_softwares/pi-software-factory/lib/state.js#L95-L105) (`lib/state.js:95-105`, `275`, `314`).
- **Failure mechanism:** Both `evidenceSegments` and `factoryWidgetLines` check `evidence.humanApprovals?.length` instead of `currentApproval(state)`. Any state carrying a stale approval from an earlier `planVersion` or modified spec digest renders `"approval ✓"` in green while `nextAction()` and `summary()` correctly report `REQUIRED (not approved for the current plan and spec)`.
- **Concrete fix:** Import and call `currentApproval(state)` from `../../lib/state.js` so the widget matches the gate invariant.

#### 4. `BLOCKED` pipeline markers erase completed stages and misattribute `!` to `FIX`
- **Where:** [extensions/factory/widget.ts](file:///D:/github_softwares/pi-software-factory/extensions/factory/widget.ts#L58-L80) (`widget.ts:58-80`) and [extensions/factory/widget.ts](file:///D:/github_softwares/pi-software-factory/extensions/factory/widget.ts#L142-L152) (`widget.ts:142-152`), compared against [lib/state.js](file:///D:/github_softwares/pi-software-factory/lib/state.js#L27-L37) (`lib/state.js:27-37`, `247`) and [extensions/factory/state-tool.ts](file:///D:/github_softwares/pi-software-factory/extensions/factory/state-tool.ts#L248) (`state-tool.ts:248,281,307`).
- **Failure mechanism:** A ticket can transition to `BLOCKED` from `RED_TEST`, `FIX`, `VERIFY`, `REVIEW`, or `RETRO`. Yet both `pipelineSegments` and `plainPipeline` hardcode `! FIX`, reset `TRIAGE`, `SPEC`, and `RED` to pending `·`, and omit `✓` on all completed stages.
- **Concrete fix:** Derive the last active stage and completed stages from `state.history` (or highest stage reached before `BLOCKED`) so completed stages keep `✓` and `!` lands on the stage that actually blocked.

#### 5. Critical pipeline and next-action commands disappear at 40, 60, and even 80 columns
- **Where:** [extensions/factory/widget.ts](file:///D:/github_softwares/pi-software-factory/extensions/factory/widget.ts#L58-L80) (`widget.ts:58-80`, `135-140`, `172-173`) and [lib/state.js](file:///D:/github_softwares/pi-software-factory/lib/state.js#L268-L297).
- **Failure mechanism:**
  - `pipelineSegments` is **74 columns** wide (and **85 columns** when `BLOCKED`). At **80 columns**, `! BLOCKED` is chopped to `! B…`; at **60** and **40 columns**, `REVIEW`, `RETRO`, `DONE`, and `! BLOCKED` are cut off, hiding the current stage completely on late-stage tickets.
  - `nextSegments` puts verbose `nextAction(state)` prose (`lib/state.js:268-297`) on a single truncated line. At **80 columns**, `BLOCKED` (`106` cols) chops off `/factory replan`, `SPEC` irreversible (`91` cols) chops off the end, and `RED_TEST` / `REVIEW` (`89` cols) chop off `factory_state run_test` / `record_review`. At 40–60 columns, none of those actionable commands survive.
- **Concrete fix:**
  - At narrow widths (`width < pipelineWidth`), window or compact the pipeline around the active stage (e.g., compact markers `✓✓✓●···` or elided prefix/suffix around the active stage) so the current stage and `! BLOCKED` stay visible down to 40 columns.
  - Provide concise widget-oriented next-action text (leading with the command, e.g., `next  /factory replan (recovery/fix budget exhausted)`) or wrap the `next` line with `wrapTextWithAnsi` (capped to 2 lines) so the command is never clipped off at 80 columns.

#### 6. TUI/RPC evidence-chip drift, miscolored `review FAIL`, and missing `browser` evidence
- **Where:** [extensions/factory/widget.ts](file:///D:/github_softwares/pi-software-factory/extensions/factory/widget.ts#L82-L109) (`widget.ts:82-109`) vs `widget.ts:175-193`.
- **Failure mechanism:**
  - When neither `independentReview` nor `review` exists, RPC (`line 189`) emits `"review pending"` whereas TUI (`lines 95-104`) drops the chip completely.
  - TUI (`line 101`) styles `"review FAIL"` (`independentReview.ok === false`) as `"warning"` instead of `"error"`, and styles `evidence.review` (`line 103`) unconditionally as `"success"` even if `verdict` is not `"PASS"`.
  - When `needsBrowser(state)` is true, neither TUI nor RPC displays browser evidence status (`browser ✓` / `browser ·`), hiding the required UI gate at `VERIFY`–`DONE`.
  - When `state.stage` is missing (`{}`), `headerSegments` (`line 114`) renders `UNKNOWN` and `nextAction` renders `Unknown stage`, while `pipelineSegments` (`line 59`) defaults missing stage to `"TRIAGE"` and draws `● TRIAGE` as active.
- **Concrete fix:** Unify TUI and RPC through one builder (see Code-Judo section), use `"error"` for `FAIL`, gate `"success"` on `verdict === "PASS"`, add the `browser` chip when `needsBrowser(state)` is true, and default missing stage consistently to `"UNKNOWN"` (no active marker).

#### 7. Dead `!state` and `state.tampered` branches, plus `/factory reset` and `session_start` widget lifecycle bugs
- **Where:** [extensions/factory/widget.ts](file:///D:/github_softwares/pi-software-factory/extensions/factory/widget.ts#L155-L164) (`widget.ts:155-164`, `220-233`, `251-254`), [extensions/factory/index.ts](file:///D:/github_softwares/pi-software-factory/extensions/factory/index.ts#L161-L172) (`index.ts:161-172`), [extensions/factory/actions.ts](file:///D:/github_softwares/pi-software-factory/extensions/factory/actions.ts#L236-L237) (`actions.ts:236-237`).
- **Failure mechanism:**
  - `setFactoryWidget(ctx, null)` returns after `ctx.ui.setWidget("factory", undefined)`, making the idle card in `FactoryWidget` (`lines 220-225`) and `factoryWidgetLines` (`lines 155-157`) dead code in live sessions.
  - `index.ts:163-167`, `actions.ts`, and `state-tool.ts` all bail out on `loaded.error` / `state?.tampered` before calling `syncUi` or `setFactoryWidget`, making the `state.tampered` integrity card (`lines 158-164`, `227-233`) completely unreachable while leaving any prior widget un-updated on error.
  - `/factory reset` (`actions.ts:237`) calls `ctx.ui.setWidget("factory", [])` instead of `syncUi(ctx, null)`. In Pi TUI (`interactive-mode.js:2032-2053`), `[]` leaves an empty `Container` entry registered under `"factory"` instead of removing it; in RPC (`rpc-mode.js:130-138`, `docs/rpc-extension-ui.md:144`), it emits `widgetLines: []` instead of `widgetLines: undefined`.
  - `index.ts:169-170` duplicates `syncUi` instead of calling `syncUi(ctx, loaded.state)`.
- **Concrete fix:** Use `syncUi(ctx, null)` in `/factory reset` (`actions.ts:237`) and `syncUi(ctx, loaded.state)` in `index.ts:161-172` (passing `loaded.state` when `loaded.state?.tampered` if you want the integrity card shown, or deleting the dead idle/tampered branches if you only clear/notify).

#### 8. `FactoryWidget` width cache sentinel collision (`-1`) and `print`/`json` headless waste
- **Where:** [extensions/factory/widget.ts](file:///D:/github_softwares/pi-software-factory/extensions/factory/widget.ts#L200-L215) (`widget.ts:200-215`, `249-259`), compared against Pi host [print-mode.js](file:///D:/github_softwares/pi-software-factory/node_modules/@earendil-works/pi-coding-agent/dist/modes/print-mode.js#L73-L75) and [runner.js](file:///D:/github_softwares/pi-software-factory/node_modules/@earendil-works/pi-coding-agent/dist/core/extensions/runner.js#L133-L164).
- **Failure mechanism:**
  - Initializing `cachedWidth = -1` collides with `render(-1)`: calling `render(-1)` first returns `[]` from cache, whereas calling `render(80)` then `render(-1)` returns `["", "", ""]`. Non-integer or `NaN` widths are not clamped.
  - `setFactoryWidget` does not check `ctx.hasUI === false` or `ctx.mode === "print" || ctx.mode === "json"`, so headless `print`/`json` sessions needlessly execute `factoryWidgetLines(state)` and `noOpUIContext.setWidget`.
- **Concrete fix:** Use `private cachedWidth: number | undefined;` and normalize `width = Number.isFinite(width) ? Math.max(0, Math.floor(width)) : 0;`. Guard `setFactoryWidget` with `if (ctx?.hasUI === false || ctx?.mode === "print" || ctx?.mode === "json" || !ctx?.ui?.setWidget) return;` (preserving compatibility with test stubs that omit `ctx.mode`).

---

### Low / Structural & Test Quality

#### 9. `tests/widget.test.js` masks real failures with a no-op theme and UTF-16 `.length` assertions
- **Where:** [tests/widget.test.js](file:///D:/github_softwares/pi-software-factory/tests/widget.test.js#L10-L13) (`widget.test.js:10-13`, `44-50`, `63-74`).
- **Failure mechanism:**
  - `theme = { fg: (_token, text) => text, bold: (text) => text }` emits no ANSI escapes, so tests never verify valid `ThemeColor` tokens, ANSI-preserving truncation, or `invalidate()` after a theme change (the test suite passes while `visibleWidth` crashes wait in production).
  - `line.length <= width` (`line 48`) fails on real Pi `Theme` output and misses wide CJK/emoji/tab width overflows.
  - `width = 32` (`line 46`) never checks whether `REVIEW` or `! BLOCKED` or `/factory replan` remains legible, and no tests cover `BLOCKED` (from `RED_TEST`/`REVIEW`), `DONE`, `irreversible` (valid vs stale approval), `print`/`json` modes, `/factory reset`, or `/factory status` not clobbering the widget.
- **Concrete fix:** Use Pi's real `Theme` (e.g., `initTheme("dark", false); theme`) and `visibleWidth` from `@earendil-works/pi-tui`, test `invalidate()` across a `setTheme("light")` swap, test CJK/emoji/tab/newline inputs, test `BLOCKED` / `DONE` / stale-approval `irreversible` / `print` / `json`, and add a regression check in `tests/load.test.js` or `tests/widget.test.js` that `/factory status` does not replace the compact widget with a truncated 20-line widget.

#### 10. Loose `any` boundaries and bespoke `WidgetComponent` type in `widget.ts`
- **Where:** [extensions/factory/widget.ts](file:///D:/github_softwares/pi-software-factory/extensions/factory/widget.ts#L4-L7) (`widget.ts:4-7`, `249-256`).
- **Failure mechanism:** Redefining `WidgetComponent` instead of implementing `Component` from `@earendil-works/pi-tui` and typing `setFactoryWidget(ctx: any, state: any)` bypasses compiler verification of Pi's `ExtensionContext` / `setWidget` contract across Pi 1.7 and 1.8.
- **Concrete fix:** Implement `Component` from `@earendil-works/pi-tui`, type `setFactoryWidget` with a structural slice of `ExtensionContext` (`Pick<ExtensionContext, "ui"> & Partial<Pick<ExtensionContext, "mode" | "hasUI">>`) or `ExtensionContext`, and keep `unknown` / typed `FactoryState` rather than `any`.

---

## Structural Simplification / Code-Judo Proposal

Right now [extensions/factory/widget.ts](file:///D:/github_softwares/pi-software-factory/extensions/factory/widget.ts#L58-L247) is **260 lines** because it builds the exact same 2–4 lines **twice** in two parallel pipelines (`headerSegments` + `pipelineSegments` + `nextSegments` + `evidenceSegments` vs `factoryWidgetLines` + `plainPipeline`), plus a custom `truncate` + `renderSegments` engine.

**The code-judo move deletes ~110 lines and makes TUI/RPC drift structurally impossible:**

1. Define a single plain-theme fallback object:
   ```ts
   type StyleTheme = Pick<Theme, "fg" | "bold">;
   const PLAIN_THEME: StyleTheme = { fg: (_token, text) => text, bold: (text) => text };
   ```
   (Or `style(text, opts)` if switching to `theme.style` — wait: using `theme.style(text, { fg, bold })` in Pi 1.7/1.8 avoids `fg(bold(text))` SGR-22 interactions with `dimTokens`, and a 3-line `PLAIN_THEME` adapter handles both.)
2. Write **one** pure builder `buildWidgetLines(state: FactoryState | null, theme: StyleTheme): string[]` that handles header, pipeline (derived from `state.history` for `BLOCKED`), compact `next` line, and evidence chips (using `currentApproval(state)` and `needsBrowser(state)`).
3. Then:
   - `factoryWidgetLines(state)` is a 1-liner: `return buildWidgetLines(state, PLAIN_THEME);` (no separate `plainPipeline`, no duplicated chips, no drift).
   - `FactoryWidget.render(width)` calls `buildWidgetLines(this.state, this.theme)` and maps each line through `truncateToWidth(line, safeWidth, "…")` from `@earendil-works/pi-tui` (deleting `truncate` and `renderSegments` completely).
   - `index.ts` and `actions.ts` (`/factory reset`, `session_start`) call `syncUi(ctx, state)` as the single UI synchronization entry point, while `/factory status` / `verify` / `help` stop touching the `"factory"` widget key.

---

## Taste / Design Notes (Non-Blocking)

- **Horizontal padding:** Pi's `string[]` widget wrapper uses `new Text(line, 1, 0)` (`interactive-mode.js:2041`) with 1-column left/right padding, whereas `FactoryWidget` renders flush at column 0 (`0`-padded). Flush-left saves 2 columns at narrow widths and matches Pi's `docs/tui.md` custom component example, so either choice is fine as long as it is intentional.
- **Unicode vs ASCII glyphs:** `◆`, `◇`, `✓`, `●`, `·`, `─`, `…` all measure `visibleWidth === 1` in `@earendil-works/pi-tui` (verified in Pi's `utils.js` and consistent with Pi's own UI components). Only legacy East-Asian ambiguous-width terminal fonts would widen `◆`/`●`/`─`/`…` to 2 cells; an ASCII toggle is optional, not a Pi host defect.
- **`DONE` marker:** In `pipelineSegments` (`widget.ts:67-69`), `DONE` renders as `● DONE` in bold green instead of `✓ DONE`. Showing `✓ DONE` in bold green would read more consistently as completed.

---

## Disposition after fixes

| Finding | Status |
|---|---|
| Width/UTF-16 crash vector | Fixed: single builder plus `truncateToWidth`/`replaceControlCharacters`; tested with ANSI, CJK, emoji, and control characters. |
| `/factory status`/`verify`/`help` clobbering `"factory"` | Fixed: status/help return a transcript detail message; verify no longer writes the widget. |
| Stale approval chip | Fixed: uses `currentApproval(state)`. |
| BLOCKED markers | Fixed: derives the blocked stage from history and keeps completed markers. |
| Truncated next action | Fixed: concise command-first labels instead of full `nextAction()` prose. |
| TUI/RPC drift and browser chip | Fixed: one builder; browser chip added when required; `review FAIL` is red. |
| Idle/tampered/reset/session lifecycle | Fixed: `syncUi(ctx, null)` clears; session start/error clears or renders the integrity card. |
| Width cache/headless waste | Fixed: undefined sentinel, finite width clamp, print/json/hasUI guard. |
| Test quality | Fixed: `visibleWidth`, ANSI theme, wide glyphs, control characters, headless modes. |
| Structural duplication/`any` | Fixed: one `buildWidgetLines` builder, Pi `Component`, typed boundary. |
| `DONE` marker | Kept `● DONE` in bold green; the header already says `DONE` and the completed pipeline is green. |
