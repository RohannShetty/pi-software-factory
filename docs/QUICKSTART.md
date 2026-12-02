# Quickstart: one bug, start to finish

This is the v0.1 loop. It fixes one bug and refuses to skip the proof.

## 1. Install the browser and Jev

You need two services:

- **ego(lite)** with its `ego-browser` skill, for real-browser verification.
  Follow the onboarding at <https://lite.ego.app/>. Check it with:

  ```bash
  ego-browser --version
  ```

- **Jev**, for the go/no-go judgments. The client auto-detects the keys Pi already
  stores in `~/.pi/agent/auth.json`: **TypeSafe** (`typesafe`) first, then
  **OpenCode Go** (`opencode-go`). Environment overrides are
  `TYPESAFE_API_KEY` and `OPENCODE_API_KEY`. Both are already present in Pi, so
  the normal setup needs no extra account.

If you have no key, the gates still run, but Jev records `skipped` instead of
making a judgment.

## 2. Install the package

From this directory:

```bash
pi install D:/github_softwares/pi-software-factory
```

For a one-off run without changing settings:

```bash
pi -e D:/github_softwares/pi-software-factory
```

## 3. Run setup once

Inside Pi:

```text
/factory setup
```

It checks three things:

| Check | What it means |
|---|---|
| ego | `ego-browser` was found, with its path and version |
| Jev | a provider key was found, with the profile and model |
| role models | each configured role exists in this session |

`/factory doctor` prints the same checks at any time. `/factory settings` edits
Jev, ego, timeout, and config. `/factory roles` opens a model picker for each
role.

## 4. Start a ticket

In the repository you want to fix:

```text
/factory fix cart total ignores quantity
```

The first turn is a normal Pi turn. The extension injects the current stage and
the kickoff procedure.

## 5. What happens, stage by stage

| Stage | You see | The agent must do |
|---|---|---|
| `TRIAGE` | A new `.factory/state.json` | Inspect, no edits |
| `SPEC` | Acceptance criteria and test command | Call `factory_state set_spec` |
| `RED_TEST` | Only test files are writable | Add a test that fails for the right reason |
| `FIX` | Source edits unlock | Make the test pass |
| `VERIFY` | Test evidence, plus browser evidence for UI | Run the test, drive ego-browser, record evidence |
| `REVIEW` | `.factory/review.md` required | Use `factory-review`, write `## Standards`, `## Spec`, `Verdict: PASS` |
| `RETRO` | `.factory/retro.md` required | Use `retro`, write `Root cause:` and `Prevention:` |
| `DONE` | Ticket closed | Start a new one |

Check progress at any time:

```text
/factory status
```

## 6. Try it on the sandbox first

The sandbox is deliberately broken:

```bash
cd D:/github_softwares/factory-sandbox
npm test          # fails: 3 !== 6 and 7 !== 10
npm start         # http://127.0.0.1:4310 shows the wrong total
```

Then run the loop on it. The expected fix is one line in `src/cart.js`:

```js
return item.price * item.quantity;
```

Expected end state: `.factory/state.json` says `DONE`, the test passes, and the
review and retro files exist.

## 7. If a gate blocks you

The block message is the instruction. Common ones:

- **"define acceptance criteria first"** — call `factory_state set_spec`.
- **"write the failing test first"** — you are in `RED_TEST`; edit only test files.
- **"test passed, so it is not a red test"** — the test does not reproduce the bug.
- **"browser evidence needs..."** — run the `factory-verify` skill and save a screenshot.
- **"review not found"** — write `.factory/review.md` first.

Do not look for a bypass. The gate is the product.
