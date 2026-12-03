# Quickstart: one bug, start to finish

Fix one bug and record the evidence at each factory gate.

## 1. Install the browser and Jev

Set up the services required by your ticket:

- **ego(lite)** with its `ego-browser` skill, for real-browser verification.
  Follow the onboarding at <https://lite.ego.app/>. Check it with:

  ```bash
  ego-browser --version
  ```

- **Jev**, for the go/no-go judgments. The client auto-detects the keys Pi already
  stores in `~/.pi/agent/auth.json`: **TypeSafe** (`typesafe`) first, then
  **OpenCode Go** (`opencode-go`). Environment overrides are
  `TYPESAFE_API_KEY` and `OPENCODE_API_KEY`. If you already signed in to one
  supported provider through Pi, no separate configuration is required.

A missing Jev key is advisory for a `contained` ticket. `wide` and `irreversible`
tickets require a working judge and a fresh-process reviewer.

## 2. Install the package

Install a published Git tag, or install a checkout by path. The npm package is
unpublished. You can also extract the tarball from a GitHub Release and install
that folder. Use only one registration.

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

`/factory doctor` prints the same checks and the active constraint count. `/factory settings` edits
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
| `REVIEW` | `.factory/review.md` required | Use `factory-review`, write `## Standards`, `## Spec`, `## Follow-ups`, and `Verdict: PASS` |
| `RETRO` | `.factory/retro.md` required | Use `retro`, write `Root cause:` and `Prevention:` |
| `DONE` | Ticket closed | Start a new one |

After retro, `/factory learn` lets a human confirm a proposed rule. Retro alone
does not change standing instructions.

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
