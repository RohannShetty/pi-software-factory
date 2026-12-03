---
name: factory-fix
description: Run one gated bug fix in a repo using the software-factory loop. Use when /factory fix starts a ticket or when the user asks to fix one bug with proof.
---

# Factory Fix

You are inside a gated loop. The `factory_state` tool owns the state. Do not skip stages and do not edit source early.

## Stage order

```
TRIAGE -> SPEC -> RED_TEST -> FIX -> VERIFY -> REVIEW -> RETRO -> DONE
```

## Procedure

Use the vendored upstream skills rather than reinventing their procedures:

- `diagnosing-bugs` to reproduce before changing code.
- `tdd` for the red-green cycle and test quality rules.
- `code-review` for the REVIEW stage.
- `retro` for the RETRO stage.
- `software-factory` for the canonical vocabulary (task, trigger, run, runner, ticket tracker, git host, orchestrator).

1. **Read the repo first.** Read `GLOSSARY.md`, `docs/factory/PROJECT.md`, and relevant `docs/adr/*.md` if they exist. Find the failing behavior, the test runner, and the closest existing test. Do not edit source. Use `diagnosing-bugs` if the cause is not obvious. If the change introduces domain language and those docs are missing, run `/factory init` or ask the user before inventing terms.
2. **Set the spec.** Call `factory_state` with:
   - `action: "set_spec"`
   - `acceptance`: 2–5 concrete, checkable statements
   - `testCommand`: the **smallest** command that proves this change, not the full suite
   - `verifyCommand`: the full suite, if it is different
   - `timeoutMs`: only when the suite needs more than 5 minutes (5,000–1,800,000)
   - `risk`: `contained` (default), `wide`, or `irreversible`
   - `ui: true` only if the change is visible in a browser
   For `wide` and `irreversible`, `verifyCommand` must be the full suite and must differ from `testCommand`. For `irreversible`, stop after `set_spec` and ask the human to run `/factory approve`; do not edit source before that approval.
3. **Write the red test.** Follow `tdd`: test at a public seam, use an independent expected value, and do not mock internals. Only test files are writable in RED_TEST.
4. **Prove red.** Call `factory_state` with `action: "run_test"`. A passing test is rejected; fix the test until it fails for the right reason.
5. **Fix the source.** Make the smallest change that satisfies the spec. Never weaken, skip, or delete the test.
6. **Prove green.** Call `factory_state` with `action: "run_test"` until it exits 0. That moves the ticket to VERIFY.
7. **Verify.**
   - UI change: use the `factory-verify` skill, drive the app with `ego-browser`, capture a screenshot, then call `factory_state` with `action: "record_browser"`.
   - Non-UI change: call `factory_state` with `action: "record_verify"`.
8. **Review.** Use the `factory-review` skill. Review the diff yourself in this turn; do not spawn subagents. Save `.factory/review.md` with `## Standards`, `## Spec`, `## Follow-ups` (`None` or `- [ ] ...`), and a final `Verdict: PASS` line, then call `factory_state` with `action: "record_review"`. For `wide`/`irreversible` the harness spawns a fresh independent reviewer; wait for its verdict.
9. **Retro.** Run the `retro` skill. Write `.factory/retro.md` with explicit `Root cause:` and `Prevention:` sections, then call `factory_state` with `action: "record_retro"`. Optionally propose one single-line `constraint` (max 160 chars). The human runs `/factory learn` to confirm it; the retro does not write standing rules.

## Rules

- If a gate blocks you, report the exact reason. Do not look for a bypass.
- Use the `read`, `ls`, `rg`, and `find` tools for inspection. Avoid bash commands built on `head`, `tail`, `wc`, and `xargs`; they are missing on some hosts.
- `.factory/state.json` belongs to the `factory_state` tool. Never read, write, move, or delete it with bash or file tools. Direct writes are blocked and invalidate the run.
- Do not mark done because code compiles. Evidence is a command exit code or a browser screenshot.
- Keep the diff small. One bug, one fix, one test.
- If the test is flaky, fix the test or the environment before claiming green.
- If the bug cannot be reproduced, stop and report what you tried.
