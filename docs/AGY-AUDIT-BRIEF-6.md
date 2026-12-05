# AGY audit brief #6 — v0.5.3 release candidate

You are an independent release auditor. Audit the **current working tree and
candidate commit**, not the old v0.5.2 tag. Do not modify files or create tags.

## Project

- Repository: `D:/github_softwares/pi-software-factory`
- Candidate code commit: `e8fff622dd5b41e1d3e6104199ddddc7a788dd59`
- Candidate version: `0.5.3`
- Prior frozen release: `v0.5.2` at `2feb30d5e71a20f29c7d7228ffc5163396699c9f`
- Tests: 114/114 pass locally, 0 skipped
- Typecheck: `tsc --noEmit` clean
- No tag, release, or npm publish exists for 0.5.3.

## What changed since v0.5.2

- Pi file-tool path normalization for `@`, `~/`, `file://`, Windows `/c/`, and
  `PI_CODING_AGENT_DIR`; `read` aliases and `grep` guarded.
- Shell guard normalizes dot segments, double slashes, globs, `~`, and `file://`;
  custom secret paths are matched absolutely and relatively. Shell glob syntax
  and recursive shell search tools are rejected outright; PowerShell `dir` recursion and
  `-Depth` aliases are covered, command-boundary whitespace/newlines are
  normalized, and relative secret overrides resolve once.
- Directory `grep` is rejected when its path is the repository root, a protected
  directory, or an ancestor of any protected file, including custom secret
  backups.
- Tracked diff excerpts and diff stats omit sensitive/protected paths.
- Review/retro artifacts must be newer than the current stage entry; stale
  artifacts are archived on new ticket and replan.
- Tool uses `safeReadState`; verification reads do not create a signing secret.
- Downstream evidence is cleared on recovery and replan.
- Compact widget: width-aware pipeline, width <= 0 returns no lines, integrity
  card reachable, contained-REVIEW wording fixed, evidence chips for SPEC/FIX.
- Secondary widgets removed from doctor/init/setup/update/settings; status/help
  use transcript detail; detail messages filtered from LLM context.
- Tests isolate `FACTORY_SECRET_FILE`; width/ANSI/CJK/invalidate/status tests added.

## What to audit

1. **Release truth:** Is 0.5.3 a coherent candidate? Does package.json,
   package-lock, README, RELEASING, CHANGELOG, and issue template agree? Is the
   v0.5.2 tag still untouched? Is npm still unsupported?
2. **Security:** Try to bypass `isProtectedPath`, `checkEditAllowed`,
   `shellTouchesProtected`, `read`, `grep`, `bash`, and `powershell` with `@`,
   `~/`, `file://`, `/c/`, `/./`, globs, `PI_CODING_AGENT_DIR`, case changes,
   symlinks, relative paths, and custom `FACTORY_SECRET_FILE`.
3. **Correctness:** Verify artifact freshness, archive/replan behavior,
   `safeReadState`, evidence clearing, risk/approval monotonicity, recovery
   budgets, zero-test/false-red detection, and Git redaction. Look for stale
   PASS/FAIL chips or state fields.
4. **Reviewer/Jev:** Verify fail-closed behavior for wide/irreversible, strict
   verdict parsing, stdin delivery, read-only tools, untracked excerpts,
   post-review diff recheck, and separation from the worker.
5. **Widget/UI:** Verify TUI vs RPC behavior, width 0/narrow/wide, ANSI/Unicode,
   `invalidate()`, idle/integrity cards, `DONE`/BLOCKED markers, contained
   REVIEW text, and that `/factory status`/`doctor`/`help` do not create
   stacked/clipped widgets or pollute LLM context.
6. **Tests:** Do the tests prove behavior or only implementation? Are any
   skipped? Do they leak to `~/.pi/agent`? Are index hooks, `context`, read/grep,
   reviewer `wide`, and widget invalidation covered?
7. **Docs:** Find stale claims, false statements, version mismatches, and
   historical docs presented as current. Specifically check `DESIGN.md`,
   `CONTRIBUTING.md`, `ROADMAP.md`, `NEXT-PLAN.md`, and `EVIDENCE.md`.
8. **Release gate:** Is this safe to tag v0.5.3 after hosted CI? What must be
   fixed first? What can be accepted as a documented limitation?
9. **Product:** In plain language, what does the product do, what is automated,
   what is human-controlled, and what can a user rely on today?
10. **v0.6:** Confirm NO-GO until real metrics exist; check whether the metrics
    ledger can actually measure the proposed thresholds.

## Output

- Verdict: PASS / FAIL / PASS with limitations.
- Findings by severity with `path:line` and a reproducible mechanism.
- Claims-vs-reality table.
- Exact commands and results (do not trust this brief).
- Accept/fix/defer recommendation per finding.
- Smallest release scope.
- Do not claim a test, live run, or audit result you did not actually perform.

Read the code. The brief is a hypothesis, not evidence.
