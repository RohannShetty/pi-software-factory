# AGY review brief — compact factory widget

You are reviewing an uncommitted UI change in `D:/github_softwares/pi-software-factory`.
Read the code and the Pi host types. Do not edit files.

## Goal

Replace the current 20-line plain-text factory widget above the editor with a
compact, themed three-line status card:

- line 1: ticket id, stage, risk
- line 2: stage pipeline with completed/current/pending markers
- line 3: next action
- optional line 4: evidence chips at VERIFY/REVIEW/RETRO/DONE/BLOCKED
- full detail remains under `/factory status`

## Files

- `extensions/factory/widget.ts` (new)
- `tests/widget.test.js` (new)
- `extensions/factory/ui.ts` (`syncUi`)
- `extensions/factory/index.ts` (`session_start`)
- `extensions/factory/actions.ts` (start/resume)
- `CHANGELOG.md`

## Host context

- Pi host: `~/.pi/agent/install/releases/1.8.0`, package peer is `*`, dev
  dependency is 1.7.0.
- `ctx.mode` is `"tui" | "rpc" | "json" | "print"`.
- `setWidget(key, string[] | componentFactory, {placement})`.
- RPC `setWidget` only emits `string[]`; component factories are ignored.
- `Theme` exposes `fg(token, text)`, `bg(token, text)`, `bold(text)`.
- Theme tokens include `accent`, `success`, `warning`, `error`, `muted`, `dim`,
  `text`, `selectedBg`, `border`.
- `Component.render(width)` returns lines; `invalidate()` is called on theme
  change.

## What to check

1. Does `setFactoryWidget` choose the right path for TUI vs RPC vs print/json?
2. Does the component satisfy the Pi `Component` contract and survive width
   changes, theme invalidation, and state replacement?
3. Is the truncation correct for ANSI-styled segments, Unicode glyphs, and
   terminal display width? It currently truncates before applying style.
4. Are `fg` token names and style composition valid in Pi 1.7/1.8?
5. Does the widget stay within the requested width at 40/60/80/120 columns?
6. Are `BLOCKED`, `DONE`, tampered, empty, wide, and irreversible states honest
   and readable?
7. Is the RPC plain-text fallback compact and accurate, especially the completed
   stage markers?
8. Is `/factory status` still the full-detail path, and does it accidentally
   restore the 20-line widget?
9. Does the new widget duplicate state formatting or drift from `summary()`?
10. Are the tests meaningful, or do they only assert the implementation?
11. Does the change break package typecheck, the Pi extension load test, or RPC
    behavior?
12. Any accessibility/terminal portability issue: no-color terminals, narrow
    widths, ASCII fallback, double-width characters, copy/paste.

## Current test evidence

- `npm test`: 104/104 pass locally.
- `npm run typecheck`: clean.
- `npm pack --dry-run`: includes the new files.
- Manual render at 80/60/40 columns was inspected.

## Output

Return findings by severity with `path:line` references and a concrete failure
mechanism. Separate confirmed defects from taste. Recommend the smallest fixes.
If the design is sound, say so plainly. Do not edit the repository.
