# Audit: pi-software-factory v0.2

Date: 2026-12-01. Scope: package source, Pi integration, gates, Jev, ego,
settings, upstream vendoring, test suite, and one live run.

## Verdict

**Release-ready for local use, not publish-ready.** The core loop is safe enough
to run on a real repo as long as you read the diff. Three limits remain: shell
writes can still bypass source-edit gates, the HMAC key is local, and the package
has no published update channel yet.

## AGY audit remediation (v0.4.0)

The independent AGY audit is in [AGY-AUDIT.md](AGY-AUDIT.md). Status of its
critical/high findings:

| AGY finding | Status |
|---|---|
| Jev review gate lacked review/diff and failed open | **Fixed**: payload now includes review text + bounded diff; fail-closed path for non-contained tiers |
| RED_TEST accepted zero-test/command-error exits | **Fixed**: `analyzeTestOutput` rejects exit 5, 0-test signatures, 127/9009 |
| UI detection bypassed by commits | **Fixed**: `baseSha` + baseline dirty files + `git diff --name-only baseSha` |
| Retry cap was dead config | **Fixed**: `BLOCKED` stage, `fixAttempts[]`, `/factory replan` |
| Roles/review same-model | **Fixed in v0.5.0**: `wide`/`irreversible` run a fresh-process independent reviewer; `irreversible` also needs `/factory approve`. |
| Bash can write source/read HMAC secret | **Open**: documented trusted-local limit |
| v0.5 worktrees conflict with single state | **Deferred**: v1.0+, read-only scouts first |
| `wide` has no delta over `contained` | **Fixed in v0.5.0**: full verify + independent review |
| Append-only constraints rot | **Fixed in v0.5.0**: optional single rule, deduped, 30-rule cap |
| `validateTestCommand` gaps | **Fixed**: `--passWithNoTests`, `exit 0`, `process.exit(0)` |
| README stale npm name | **Fixed**; release workflow visibility still open |

## Findings

| # | Severity | Finding | Status |
|---|---|---|---|
| 1 | High | `ego-browser` is installed but not on PATH, so the old check said "missing". | Fixed: searches `EGO_BROWSER_PATH` and `Program Files\Citro Labs\ego lite\Application\*\ego-browser.exe`. |
| 2 | High | `FACTORY_JEV_PROFILE` was shadowed by the config's `"auto"` value. | Fixed: env wins, then explicit profile, then auto. |
| 3 | High | Review gate accepted a one-line "no blocking findings" file. | Fixed: requires `## Standards`, `## Spec`, `Verdict: PASS`. |
| 4 | High | Retro gate accepted "fixed it". | Fixed: requires root cause and prevention, minimum length. |
| 5 | High | A text file renamed `.png` passed as browser evidence. | Fixed: PNG/JPEG/WebP magic bytes and minimum 8 KB. |
| 6 | High | Agent could edit `.factory/config.json` in FIX and disable the ego gate. | Fixed: config and state files are blocked in `edit`, `write`, and `bash`. |
| 7 | High | Review stage used `code-review`, which launches async subagents and stalled a live run. | Fixed: `factory-review` runs in-turn, no subagents. Live run then finished in 119s. |
| 8 | Medium | No settings panel and no role/model picker. | Fixed: `/factory settings`, `/factory roles`, `/factory setup`, `/factory doctor`. |
| 9 | Medium | Vendored skills were frozen copies with no update path. | Fixed: `/factory update [--apply]`, `VENDORED.json`, `scripts/update-vendor.mjs`. |
| 10 | Medium | Unreadable state could crash `session_start` or `tool_call`. | Fixed: safe state loader; errors block and tell the user to reset. |
| 11 | Medium | `summary()` assumed every field existed. | Fixed: defensive defaults for tampered or partial state. |
| 12 | Medium | Dead `input` handler was unreachable once a command was registered. | Fixed: removed; one command entry point. |
| 13 | Medium | A test command like `true`, `echo`, or `npm test || true` could fake red/green. | Fixed: `validateTestCommand` rejects no-ops and masked failures. |
| 14 | Low | Default researcher/scout model was not usable in OpenCode Go. | Fixed: defaults to `opencode-go/deepseek-v4.1-flash`. |
| 15 | Low | No changelog/version for package updates. | Fixed: `0.3.2` and `CHANGELOG.md`. |
| 16 | High | Glossaries, ADRs, and project context were never created. | Fixed: `/factory init` creates all three, idempotently. |
| 17 | High | Review findings stayed prose; the render-layer bug became nobody's work. | Fixed: `## Follow-ups` items become `.factory/tickets/`. |
| 18 | High | A backend-only ticket could ship with a broken UI. | Fixed: changed UI files force browser evidence. |
| 19 | Medium | A failed run left an orphan TRIAGE ticket. | Fixed: `/factory fix` resumes an empty TRIAGE ticket; `/factory resume` continues any active one. |
| 20 | Medium | No CI, release workflow, or GitHub home. | Fixed: CI/release workflows and repository metadata. |
| 21 | High | `pi-software-factory` on npm is owned by another publisher; publish returned 404. | Fixed: npm name is `pi-software-factory-gated`; GitHub release works. |
| 22 | High | `/factory init` wrote empty templates and stopped; no interview, no glossary update. | Fixed: it now starts a grilling session and fills the docs. |
| 23 | High | Test-command detection only read npm `scripts.test`; Python/uv repos got `(not detected)`. | Fixed: uv/pytest, Go, Rust, Deno, Composer, Makefile detection. |
| 24 | High | A 222s full suite was killed by the old 120s timeout, so `run_test` falsely reported failure and the init ticket stuck at FIX. | Fixed: default 300s, per-ticket `timeoutMs`, fast `testCommand` vs full `verifyCommand`. |

## Open risks

1. **Shell source writes.** `bash` can still write source during RED_TEST. The
   state file and config are blocked; other files are not. A diff guard is the
   next hardening step.
2. **Local HMAC key.** The key lives in `~/.pi/agent/factory/secret`. It stops
   accidental edits and blind forgery, not a determined local process.
3. **Review independence.** `factory-review` is the same model in the same
   session. It is a brake, not an independent reviewer. Use `code-review` with
   subagents manually when independence matters more than speed.
4. **npm publish needs an account.** The package name is now
   `pi-software-factory-gated`; the GitHub Release exists. `npm publish` still
   requires `npm login` or a valid `NPM_TOKEN` with publish rights.
5. **Skill drift.** Upstream Matt skills are copied. `/factory update --apply`
   updates them, but the wrapper skills may need a matching edit when an upstream
   procedure changes.

## Answers to the questions asked

### Is there an agents/models walkthrough?

Yes. `/factory setup` checks ego, Jev, and every role model, then offers the role
picker. `/factory roles` is the standalone picker. It reads
`ctx.modelRegistry.getAvailable()` so it only lists models usable in this
session. `/factory doctor` prints the same checks at any time.

### Is there a settings panel?

Yes, a package-level one: `/factory settings`. It edits `.factory/config.json`:
Jev profile/model/gate, ego requirement, test timeout, role models, show config,
reset. Pi's built-in `/settings` remains separate and controls Pi itself.

### Do upstream Matt updates reach the package?

Not automatically. The skills are vendored at a pinned commit. `/factory update`
compares against upstream; `/factory update --apply` copies the selected skills
and rewrites `VENDORED.json`. Package updates depend on install type:
`pi update --extensions` for git/npm, `git pull` for a local path.

## Verification run

```text
npm test                         44 pass, 0 fail
/factory update                  vendored == upstream
ego-browser live                 PNG 10,496 bytes, snapshot showed $7 bug
live RPC /factory fix            DONE, signed, 7 factory_state calls, 119s
```
