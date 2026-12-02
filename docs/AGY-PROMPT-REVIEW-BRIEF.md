# AGY prompt review brief — v0.5.2 build prompt and current Phase B

You are reviewing a **build prompt for another coding agent**, not implementing
it. Read the prompt, the repo, and the audit docs. Your job is to find stale
facts, brittle hardcoding, contradictions, missing gates, and places where the
prompt should state an invariant instead of dictating an implementation.

## Project

- Repo: `D:/github_softwares/pi-software-factory`
- Current HEAD: `200fb32 Restrict reset, preserve spec risk and guard factory paths`
- Branch: `main`, 2 commits ahead of `origin/main`, working tree clean
- Current package version: `0.5.1`
- Tests: 52/52 pass locally, no skips
- Phase A (recovery edges) and Phase B (reset/risk/shell guards) are implemented
- Known Phase B gaps reported by the implementer:
  1. `/factory replan` still resets `risk` to `contained`
  2. a custom `FACTORY_SECRET_FILE` path is not covered by the edit guard
- Phases C–H and release gates remain open
- No push, tag, or release has been made

## File under review

`docs/V0.5.2-BUILD-PROMPT.md`

Also read:

- `docs/AGY-AUDIT-3.md`
- `docs/AGY-AUDIT-3-RESPONSE.md`
- `docs/ROADMAP.md`
- `docs/V0.5.2-BUILD-PROMPT.md`
- the actual code paths the prompt names

## What is wrong with the prompt today (hypotheses to verify)

1. **Stale state:** it says 47/47 tests and describes Phase A/B as future work;
   Phase B is now committed and the suite is 52/52.
2. **Brittle hardcoding:** it contains exact test counts, commit-independent line
   numbers (`actions.ts:255`), fixed model names, fixed package versions, fixed
   paths, and exact implementation names (`RISK_RANK`, `recoverToFix`,
   `FACTORY_REVIEW_JSON`). Those become false when the code moves.
3. **Over-prescription:** it tells the agent exactly which functions/fields to
   add instead of stating the invariant (bounded recovery, no downgrade, resolved
   secret path, strict reviewer verdict). This stops the agent from reading the
   current code and choosing a better implementation.
4. **Under-specified acceptance:** the two Phase B gaps are not in the prompt;
   the prompt says Phase B is future work, so an agent following it could redo
   or skip the missing pieces.
5. **Release plan ambiguity:** it mixes “v0.5.2” hardening with a current
   provider-only fix; it does not clearly say what is already committed and what
   still blocks a tag.
6. **Verification duplication:** it repeats many tests already covered by the
   repo’s test suite; it should require the agent to discover and extend the
   existing suite, not invent a parallel checklist.
7. **Potential contradiction:** it says “do not use the factory loop on the
   package itself until the suite is green” while the Phase B ticket was run on
   the package. Clarify the dogfood rule without invalidating completed work.
8. **Hardcoded “facts” that should be discovered:** Pi host release path,
   available model IDs, TypeSafe/OpenCode Go credentials, whether npm is
   published, current test count, current package version, current CI skip count.

## Questions

1. Which exact lines/sections are stale, false, or likely to become false?
2. Which instructions are **invariants** that must stay exact, versus
   implementation details the agent should decide?
3. Which security/gate requirements must remain non-negotiable and testable?
4. What should the prompt tell the agent to inspect/discover at runtime rather
   than assume?
5. Does the prompt correctly cover the two Phase B gaps? What is missing?
6. Is the Phase C–H ordering correct, and is any item overbuilt or underbuilt?
7. Is the release gate sufficient to prevent a false “ready” claim?
8. Propose a revised **outline** for a less hardcoded, principle-based prompt.
   Do not write the whole replacement; give section goals and the invariants
   each section must preserve.
9. Identify any place where the prompt would force an agent to edit code that is
   already correct, or to add tests that duplicate existing coverage.
10. Flag any audit finding that the prompt treats as settled but the code does
    not actually satisfy.

## Output contract

Return markdown:

1. Verdict: keep, rewrite, or split the prompt.
2. Findings by severity with section/line references and a concrete mechanism.
3. Stale-fact table: claim, why it is stale, source of truth to use instead.
4. Hardcoded-vs-invariant table: exact text, classification, rewrite guidance.
5. Missing Phase B/C–H requirements.
6. Proposed prompt outline (principles + acceptance gates, no code recipes).
7. Release-gate corrections.
8. Any live-web research that changes the answer, with citations.

Do not edit files. Read the actual code; do not trust this brief where it
disagrees.
