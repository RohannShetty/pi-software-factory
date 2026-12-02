# AGY audit brief #2 — after v0.4.0

You are auditing a Pi package and its next plan. Read the code, not just this
brief. Do independent live-web research. Return a markdown audit.

## Project

- Path: `D:/github_softwares/pi-software-factory`
- GitHub: https://github.com/RohannShetty/pi-software-factory
- npm name: `pi-software-factory-gated`
- Current release: v0.4.0 (tag), current main: post-v0.4.0 self-review
- Host: Pi 1.7.0, Windows 11, Node 22+
- Tests: 43/43 pass
- Live v0.4.0 run: DONE in 76s, signed state, baseSha captured, 0 fix attempts
- Previous AGY audit: `docs/AGY-AUDIT.md`

## What v0.4.0 changed

1. **Retry cap + BLOCKED**
   - `FIX` counts failed `run_test` calls in `evidence.fixAttempts`.
   - After `limits.maxFixAttempts` (3), moves `FIX -> BLOCKED`.
   - `BLOCKED` blocks edits; `/factory replan` moves to `SPEC` and preserves
     attempts.
2. **Zero-test guard**
   - `analyzeTestOutput` rejects pytest exit 5, `# tests 0`, `no tests ran`,
     `[no test files]`, `running 0 tests`, and missing commands (127/9009).
3. **Baseline diff**
   - `set_spec` captures `baseSha` and baseline dirty files.
   - `record_verify` uses `git diff --name-only baseSha` + untracked files.
   - `testTampering` rejects added `.skip`/`.only`/`xit`/`@pytest.mark.skip` and
     deleted test files.
4. **Jev payload**
   - `record_review` sends the review text and a bounded diff to Jev.
   - `jevGate` has a fail-closed branch for non-contained risk tiers.
5. **Test command guard**
   - Rejects `--passWithNoTests`, `exit 0`, `process.exit(0)`, `|| true`, etc.

## Self-review of v0.4.0

Found and fixed after the tag:

- `dirtyFiles` treated a rename as the old path, not the new path. Fixed.
- A BLOCKED ticket told the user to `/factory resume`; it now says
  `/factory replan`.

No known critical regression. That is the claim to attack.

## Plan under audit

### v0.4.1 — risk tiers + independent gate

- `set_spec` gets `risk: contained | wide | irreversible`.
- `contained`: current gates.
- `wide`: full verify, diff audit, independent review.
- `irreversible`: explicit human approval at SPEC and before DONE.
- Independent review in a **fresh subprocess** or human approval, not just
  `pi.setModel` in the same session.
- Fail closed when Jev or the independent reviewer is unavailable for
  wide/irreversible.

### v0.4.2 — curated learning edge

- `record_retro` accepts one optional `constraint` (max 160 chars).
- Append only if non-empty and not duplicate.
- Cap `docs/factory/CONSTRAINTS.md` at 30 rules / 150 lines.
- `set_spec`/kickoff read active constraints.
- No auto-append of every retro.

### v0.5 — read-only fan-out

- Parallel scout/researcher subagents only.
- No parallel code writers, worktrees, or merge node.

### v1.0 — graph of writers

- Only if metrics demand it.

## Questions

1. Are the AGY-1 critical findings actually fixed? Any regression?
2. Is `baseSha` + `dirtyFiles` correct for commits, renames, submodules, and
   non-git directories? What breaks?
3. TypeSafe docs say ask **atomic** questions, not one broad judgment. Should the
   review/browser Jev gates be decomposed into multiple questions? Design the
   exact questions.
4. What is the right independent-gate mechanism for a Pi package: fresh
   `pi` subprocess, `pi-subagents`, `pi.setModel`, or human? Give a concrete
   command/API shape that works on Windows.
5. What exactly should `wide` change versus `contained`? Is human approval needed
   for wide, or only irreversible?
6. Should timeouts/missing-binary failures count against `maxFixAttempts`? We
   currently exclude them. Is that right?
7. Does `analyzeTestOutput` have false positives/negatives? List them.
8. Is `git diff baseSha` enough for scope/tamper, or do we need
   `git diff --cached`/staged/untracked separately? What about submodules?
9. Is the capped learning edge design sound, or will it still rot?
10. Any Pi API/TypeScript issue: `pi.setModel`, extension lifecycle, tool schema,
    `--print` subprocess, Windows paths.

## Source links

- Pi: https://pi.dev/ ; docs:
  https://github.com/earendil-works/pi/tree/main/packages/coding-agent
- Pi packages: https://pi.dev/packages
- Matt Pocock skills: https://github.com/mattpocock/skills
- TypeSafe Jev introduction: https://docs.typesafe.ai/introduction
- System One: https://docs.typesafe.ai/concepts/system-one
- Jev coding agents: https://docs.typesafe.ai/introduction/coding-agents
- ego(lite): https://lite.ego.app/
- Anthropic harness: https://www.anthropic.com/engineering/harness-design-long-running-apps
- Building effective agents: https://www.anthropic.com/research/building-effective-agents
- Cognition, Don't Build Multi-Agents: https://cognition.ai/blog/dont-build-multi-agents
- Pragmatic Engineer, loop engineering: https://newsletter.pragmaticengineer.com/p/what-is-loop-engineering
- Software Factories (Greenfield/Short): https://www.softwarefactories.com/TheBook.html
- Karpathy Software 3.0: https://www.youtube.com/watch?v=LCEmiRjPEtQ
- The two X articles:
  https://x.com/k1rallik/status/2122355711414038533
  https://x.com/6AW0RON0k/status/2127790992392585441

## Output contract

- Verdict: is the v0.4.1/v0.4.2/v0.5 plan correct, overbuilt, or underbuilt?
- Findings by severity, with file/line references where possible.
- Keep / drop / defer.
- Concrete code-level changes.
- Cited sources for or against the claims.
- A smaller first slice if the plan is too large.
- Package-specific risks: same-model review, shell writes, HMAC, Windows bash,
  npm distribution, Pi extension API.

Do not modify files. Return markdown.
