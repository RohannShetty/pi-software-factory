---
name: factory-verify
description: Verify a factory ticket in a real browser with ego(lite). Use when a UI change needs screenshot evidence before the review gate.
---

# Factory Verify

Use this during the VERIFY stage when `spec.ui` is true. The goal is evidence, not a vibe check.

## Preflight

1. Confirm `ego-browser` is available:

   ```bash
   ego-browser --version
   ```

   If it is missing, stop and tell the user to install ego(lite) and its `ego-browser` skill.

2. Read the acceptance criteria from `factory_state` status.
3. Start the app with the project's own command. Do not invent a different server.

## Run the flow

1. Open the target URL in an ego Space. Do not take over the user's tabs.
2. Follow the primary user flow exactly as a user would: click, type, submit, navigate.
3. For each acceptance criterion, record pass/fail and what you saw.
4. Capture a screenshot of the final state. Save it under `.factory/evidence/`.
5. Collect console errors and failed network requests.
6. If login is required, stop and ask the user to complete it. Never enter passwords, OTPs, or card numbers.

## Record evidence

Call `factory_state` with:

- `action: "record_browser"`
- `url`: the page you verified
- `screenshot`: the saved path
- `notes`: one line per acceptance criterion, plus console errors

Jev judges whether the evidence is sufficient. If it says insufficient, do not argue; capture better evidence or report the gap.

## What counts as failure

- A button that does nothing.
- A value that is visibly wrong.
- A console error on the happy path.
- A criterion you did not actually exercise.
- A screenshot that does not show the claimed state.

Report failures plainly. A blocked ticket is better than a false pass.
