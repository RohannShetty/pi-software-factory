# Quickstart: one bug, start to finish

This is the v0.1 loop. It fixes one bug and refuses to skip the proof.

## 1. Install the browser and Jev

You need two services:

- **ego(lite)** with its `ego-browser` skill, for real-browser verification.
  Follow the onboarding at <https://lite.ego.app/>. Check it with:

  ```bash
  ego-browser --version
  ```

- **Jev**, for the go/no-go judgments. The client auto-detects a key in this
  order: `TYPESAFE_API_KEY`, `OPENCODE_ZEN_API_KEY`, `OPENROUTER_API_KEY`,
  `AI_GATEWAY_API_KEY`. It also reads the TypeSafe key Pi already stores in
  `~/.pi/agent/auth.json`.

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

## 3. Start a ticket

In the repository you want to fix:

```text
/factory fix cart total ignores quantity
```

The first turn is a normal Pi turn. The extension injects the current stage and
the kickoff procedure.

## 4. What happens, stage by stage

| Stage | You see | The agent must do |
|---|---|---|
| `TRIAGE` | A new `.factory/state.json` | Inspect, no edits |
| `SPEC` | Acceptance criteria and test command | Call `factory_state set_spec` |
| `RED_TEST` | Only test files are writable | Add a test that fails for the right reason |
| `FIX` | Source edits unlock | Make the test pass |
| `VERIFY` | Test evidence, plus browser evidence for UI | Run the test, drive ego-browser, record evidence |
| `REVIEW` | `.factory/review.md` required | Run `code-review`, save findings |
| `RETRO` | `.factory/retro.md` required | Run `retro`, record cause and prevention |
| `DONE` | Ticket closed | Start a new one |

Check progress at any time:

```text
/factory status
```

## 5. Try it on the sandbox first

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

## 6. If a gate blocks you

The block message is the instruction. Common ones:

- **"define acceptance criteria first"** — call `factory_state set_spec`.
- **"write the failing test first"** — you are in `RED_TEST`; edit only test files.
- **"test passed, so it is not a red test"** — the test does not reproduce the bug.
- **"browser evidence needs..."** — run the `factory-verify` skill and save a screenshot.
- **"review not found"** — write `.factory/review.md` first.

Do not look for a bypass. The gate is the product.
