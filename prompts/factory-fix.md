---
description: Start or continue a gated factory bug fix
argument-hint: "[bug description]"
---
Run the `factory-fix` skill for the active ticket.

If no ticket is active, start one with `${@:-the bug described by the user}`.

Do not edit source before `set_spec` and a failing test are recorded. Use the `factory_state` tool for every stage transition.
