---
name: factory-review
description: Review a factory diff against standards and the ticket spec in one turn. Use at the REVIEW gate; the harness adds an independent reviewer for wide/irreversible tickets.
---

# Factory Review

This is the worker's REVIEW procedure. It runs in the current turn and writes one
artifact. Do **not** spawn subagents yourself; the harness runs a fresh-process
independent reviewer for `wide` and `irreversible` tickets after you call
`record_review`. Async subagents are what make the gate stall.

## Inputs

- The diff: `git diff` for uncommitted work, or `git diff <base>...HEAD` if the
  work is committed. Use the fixed point the user named; otherwise use `HEAD`.
- The standards: `CODING_STANDARDS.md`, `CONTRIBUTING.md`, `AGENTS.md`, and the
  repository's existing style.
- The spec: the acceptance criteria from `factory_state status`.

## Procedure

1. Run `git status --short` and `git diff --stat`. If the diff is empty, stop and
   report that there is nothing to review.
2. Read the diff. Do not review code you did not read.
3. **Standards axis.** List only real violations of a documented repo standard,
   plus obvious Fowler smells (duplicated code, feature envy, primitive
   obsession, speculative generality). Cite the file and line. Skip anything the
   linter or type checker already enforces.
4. **Spec axis.** For each acceptance criterion, state whether the diff
   implements it, partially implements it, or misses it. Quote the criterion.
   Flag scope creep separately.
5. Write `.factory/review.md` in exactly this shape:

```markdown
## Standards
- <finding, or "No violations found.">

## Spec
- <criterion>: <pass/partial/miss> — <evidence>

## Follow-ups
None
<!-- or replace None with: - [ ] finding that needs its own ticket -->

Verdict: PASS
```

Use `Verdict: FAIL` only when a finding must be fixed before the ticket can
advance. A style preference is not a FAIL.

6. Call `factory_state` with `action: "record_review"`. Every `- [ ]` item in
   `## Follow-ups` becomes a ticket under `.factory/tickets/`. Use `None` when
   there is nothing to hand off.

## Rules

- Review the diff, not the whole repository.
- A finding needs a file, a line, and a reason. "Could be cleaner" is not a
  finding.
- Do not edit source during REVIEW.
- If the diff is too large to read, review the files that the acceptance criteria
  touch and say what you skipped.
- The review is the brake. A false PASS is worse than a slow review.
