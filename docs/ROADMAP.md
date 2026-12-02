# Roadmap — after the AGY audit

Status: **v0.4.0 shipped** (retry cap, zero-test guard, baseline diff, Jev
payload, expanded test-command guard). Next: **v0.4.1** risk tiers + independent
gate.

The external audit is in [AGY-AUDIT.md](AGY-AUDIT.md). This is our response:
what we accept, what we reject, and the revised plan.

## Verdict

AGY is right about the important things:

- v0.4's direction is correct but under-specified.
- v0.5 (splitter + worktrees + merge) is premature and conflicts with the current
  single-ticket state model. Defer it.
- The independent gate is higher value than the graph layer and should move
  earlier.
- The current Jev review gate is broken: it judges without seeing the review or
  the diff, and fails open.
- `RED_TEST` accepts `pytest` exit 5 (zero tests) as a valid red.
- The UI check is bypassed if the agent commits during FIX.
- `maxFixAttempts` is dead configuration.
- `roles.*` is advisory prose, not an actual model switch.
- `CONSTRAINTS.md` as an append-only log will rot.

Two corrections to AGY:

1. **`pi.setModel` exists, but it is not enough for independence.** It changes the
   model in the same session; the review still inherits the conversation's
   confirmation bias. The independent gate must run in a fresh subprocess or be a
   human approval, not just a model switch.
2. **Some of the X-article framing is hype.** The mechanics (gate, splitter,
   code node, learning edge, blast radius) are sound and old. The "loops are
   dead" framing is not. We keep the loop and add only the graph pieces that earn
   their coordination cost.

## Accepted findings

| # | Finding | Response |
|---|---|---|
| 1 | Jev review gate lacks review/diff and fails open | Fix in v0.4.0: send the review text and a bounded diff; fail closed for wide/irreversible. |
| 2 | `RED_TEST` accepts exit 5 / missing command | Fix in v0.4.0: zero-test and command-error guard in RED_TEST and FIX. |
| 3 | UI check bypassed by commits and parses porcelain badly | Fix in v0.4.0: capture `baseSha` + baseline dirty files; use `git diff --name-only baseSha`. |
| 4 | `maxFixAttempts` unused, no recovery path | Fix in v0.4.0: count failures, add `BLOCKED`, add `/factory replan`. |
| 5 | Roles are theater; review is same-model | Fix in v0.4.1: isolated review subprocess or human approval for wide/irreversible. |
| 6 | Bash can write source and read the HMAC secret | Document as trusted-local limit; block secret paths; add diff verification at gates. |
| 7 | v0.5 worktrees conflict with single state | Defer to v1.0+; read-only scout fan-out first. |
| 8 | `wide` has no delta over `contained` | Define explicit deltas: full verify, diff audit, independent gate. |
| 9 | Append-only constraints rot | Cap at 30 rules / 150 lines, opt-in, dedupe, prune. |
| 10 | `validateTestCommand` misses masked-green patterns | Expand patterns in v0.4.0. |
| 11 | Stale npm name and silent npm publish failure | Fix README; make npm publish visible/skipped, not hidden. |

## Revised roadmap

### v0.4.0 — tighten the single loop

The smallest slice that fixes real failures already observed.

1. **Retry cap + `BLOCKED` + `/factory replan`**
   - Track `fixAttempts[]` in state.
   - After `maxFixAttempts` (3), move `FIX -> BLOCKED`.
   - `BLOCKED` blocks edits; `/factory replan` moves to `SPEC` with a human note.
   - Keep the attempt logs.

2. **Zero-test / false-red guard**
   - Detect `pytest` exit 5, `node --test` 0 tests, Jest/Vitest no tests, Go
     `[no test files]`, Cargo `running 0 tests`.
   - Reject in RED_TEST and FIX/VERIFY.
   - Detect missing binaries (`127`, `9009`) separately from a failing test.

3. **Baseline diff**
   - Capture `baseSha` and pre-existing dirty files at `set_spec`.
   - Use `git diff --name-only <baseSha>` plus untracked files.
   - Fix UI detection after commits; reject test deletions/skips.
   - Scope guard: advisory for `contained`, hard for `wide`/`irreversible`.

4. **Jev payload fix**
   - Pass the review text and a bounded diff summary to Jev.
   - Fail closed for wide/irreversible; fallback to human/independent review.

5. **Expanded `validateTestCommand`**
   - Reject `|| true`, `; true`, `--passWithNoTests`, `node -e "process.exit(0)"`,
     `echo ok && exit 0`.

**Done when:** a ticket that fails 3 times stops cleanly with preserved evidence;
a zero-test run cannot turn red or green; a committed UI change still triggers
ego; Jev sees the review it is judging.

### v0.4.1 — risk tier and independent gate

- `risk: "contained" | "wide" | "irreversible"` on `set_spec`.
- `contained`: current gates.
- `wide`: full verify, diff audit, independent review.
- `irreversible`: explicit human approval at SPEC and before DONE.
- Independent review runs in a **fresh subprocess** (`pi -p` or RPC) with a scrubbed
  brief, not just `pi.setModel` in the same session.
- Fail closed when Jev or the independent reviewer is unavailable for
  wide/irreversible.

**Done when:** a wide ticket cannot reach DONE on the same model's self-review;
an irreversible ticket cannot pass without a recorded human approval.

### v0.4.2 — curated learning edge

- `record_retro` accepts an optional `constraint` (single rule, max 160 chars).
- Append only when non-empty and not a duplicate.
- Cap `docs/factory/CONSTRAINTS.md` at 30 rules / 150 lines; require pruning when
  full.
- `set_spec` and `buildKickoffPrompt` read the active constraints.
- Do not auto-append every retro. The human or reviewer chooses what becomes a
  standing rule.

**Done when:** a confirmed constraint changes the next ticket's brief, and the
constraints file stays small.

### v0.5 — read-only fan-out only

- Parallel `scout`/`researcher` subagents for read-heavy work.
- No parallel code writers.
- No worktrees, no merge node.
- Measure: did fan-out reduce wall time without increasing review defects?

### v1.0 — graph of writers, only if metrics demand it

- Splitter by seam/blast radius.
- Isolated worktrees with per-lane ports/env.
- Deterministic merge node.
- One gate and one human merge approval.
- Only if v0.4/v0.5 metrics show a real bottleneck.

## Not building

- A generic graph engine.
- A 20-node course framework.
- Parallel code-writing swarms.
- Confidence-score gating.
- An append-only memory that grows forever.
- A second package name or a fork of Pi.

## Metrics for the next release

Track these before adding more nodes:

| Metric | Why |
|---|---|
| False-pass rate | zero-test and review gaps |
| Retry count per ticket | whether 3 is right |
| Intervention count | how often the human has to restate |
| Review defect rate | whether the gate catches real issues |
| Wall time per ticket | coordination cost |
| Cost per accepted change | whether the graph earns its rent |
