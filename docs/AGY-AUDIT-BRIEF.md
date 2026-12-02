# AGY audit brief — pi-software-factory

You are an independent architecture and process auditor. Read this brief, then
read the repository. Do your own live web research. Do not trust this brief where
the code or the web disagrees.

## Project

- Repository: `D:/github_softwares/pi-software-factory`
- Public: https://github.com/RohannShetty/pi-software-factory
- npm name: `pi-software-factory-gated` (the name `pi-software-factory` is owned
  by another publisher)
- Current release: v0.3.4
- Host: Pi 1.7.0 coding agent, Windows 11, Node 22+
- Purpose: a gated software-factory loop for Pi, not a fork of Pi.

## What exists

- State machine: `TRIAGE -> SPEC -> RED_TEST -> FIX -> VERIFY -> REVIEW -> RETRO -> DONE`
- HMAC-signed `.factory/state.json`; direct writes blocked in edit/write/bash.
- `factory_state` tool: `start`, `set_spec`, `run_test`, `record_verify`,
  `record_browser`, `record_review`, `record_retro`.
- Tests: 37/37 pass. Live RPC runs reached DONE.
- `factory init` creates `GLOSSARY.md`, `docs/adr/0001-...`, `docs/factory/PROJECT.md`
  and starts a grilling walkthrough.
- `factory review` is same-session and in-turn, no subagents.
- `factory verify` uses ego-browser for UI evidence.
- Jev is used as a typed judge at browser/review gates.
- Vendored Matt Pocock skills at a pinned commit; `/factory update` updates them.
- CI and release workflows; v0.3.4 GitHub release with tarball.

## Known failures and fixes

1. First live run bypassed the harness and hand-wrote state. Fixed with HMAC and
   direct-write blocking.
2. `code-review` async subagents stalled the REVIEW stage. Replaced with an
   in-turn `factory-review`.
3. Full DocHarvest suite takes 222s, default timeout was 120s, so `run_test`
   falsely reported failure and the init ticket stuck at FIX. Fixed with 300s
   default and per-ticket `timeoutMs`.
4. `factory init` originally only wrote templates. Fixed to start a grilling
   session and detect `uv run pytest tests/ -q`.
5. Bash on this host lacks `head`, `tail`, `wc`, `xargs`, `rm`; the agent must use
   `read`/`ls`/`rg`/`find` or `python_eval`. This is environment, not package.
6. Review is same-model, not independent. Documented as an open risk.

## The plan under audit

### v0.4 — risk, retry cap, learning edge

1. Add `risk: "contained" | "wide" | "irreversible"` to `set_spec`.
   - contained: current gates.
   - wide: deterministic checks + full verify + review.
   - irreversible: human approval required; cannot auto-DONE.
2. Enforce `limits.maxFixAttempts` (3) in FIX: after 3 failed `run_test`, move to
   `BLOCKED`/`ESCALATE`, preserve attempts, and tell the user the plan needs
   diagnosis.
3. Learning edge: `record_retro` appends a constraint to
   `docs/factory/CONSTRAINTS.md`; kickoff reads it; `set_spec` receives it.
4. Zero-test guard: reject a green run whose output says `0 tests`, `no tests
   ran`, etc.
5. Diff scope guard: record allowed paths at `set_spec`; review rejects changes
   outside scope unless explicitly approved.

### v0.5 — graph layer

6. Splitter + worktrees: for multi-file features, split by seam/blast radius,
   one subagent per unit with isolated context, separate worktree; deterministic
   merge node; one gate.
7. Only when the task has genuinely independent units. No generic graph engine.

### v0.6 — independent gate

8. For wide/irreversible changes, use a separate model or human reviewer.

## Two articles to evaluate

- https://x.com/k1rallik/status/2122355711414038533
- https://x.com/6AW0RON0k/status/2127790992392585441

Their claims: loops need a verifier that can fail; a graph is when one loop is
not enough; four node types (splitter, worker, code node, gate); two return paths
(correction edge and learning edge); return the unit not the batch; cap retries
at 3; gate on blast radius/reversibility, not confidence; put the human at the
merge/irreversible step.

## What I need from you

1. Verdict: is the v0.4/v0.5/v0.6 plan correct, overbuilt, or underbuilt?
2. Findings by severity, with file/line references where possible.
3. What to keep, drop, or defer.
4. Concrete code-level changes, not slogans.
5. Independent live-web research: cite sources for or against the concepts.
6. A revised roadmap with a smaller first slice if the plan is too large.
7. Risks specific to this package: same-model review, shell writes, local HMAC,
   Windows bash gaps, npm distribution, Pi package API limits.

Do not modify files. Return a markdown audit.
