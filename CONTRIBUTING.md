# Contributing

Thanks for helping. This package is small on purpose: a gated loop, a state
machine, and vendored procedures. Keep changes boring and testable.

## Setup

```bash
git clone https://github.com/RohannShetty/pi-software-factory.git
cd pi-software-factory
npm test
```

Node 22.19 or newer. Pi 1.7.0 is the current target. The extension-load and
live-loop tests use the locally installed Pi at
`~/.pi/agent/install/releases/1.7.0`; they skip when that host is absent, so CI
still runs the pure unit tests.

## What to test

Three layers:

1. **Unit**: `lib/state.js`, `lib/gates.js`, `lib/config.js`, `lib/jev.js`,
   `lib/init.js`.
2. **Extension load**: jiti loads `extensions/factory/index.ts` with a mock
   `ExtensionAPI`; the registered tool is called directly.
3. **Live loop**: copy `../factory-sandbox`, run `/factory fix` through Pi RPC,
   and check the signed state, review, and retro.

## Rules

- One bug, one test, one small diff.
- Never weaken a gate to make a test pass. If a gate is wrong, change it with a
  test that proves the old behavior was wrong.
- State and config are harness-owned. Do not let the agent write them.
- Vendored skills stay unmodified. Update them with `npm run vendor:update`, not
  by hand.
- Do not commit `.factory/`, `.pi/`, logs, tokens, or session exports.
- Update `CHANGELOG.md` for user-facing changes.
- Run `npm test` and `npm pack --dry-run` before opening a PR.

## Releasing

See [docs/RELEASING.md](docs/RELEASING.md).
