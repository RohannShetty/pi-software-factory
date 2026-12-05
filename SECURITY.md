# Security

## Reporting

Report a vulnerability privately through GitHub Security Advisories:

https://github.com/RohannShetty/pi-software-factory/security/advisories/new

Do not open a public issue for a credential leak, a gate bypass, or a way to make
the harness record a false pass. Include:

- the package version,
- Pi version,
- the exact prompt or tool call,
- the state file and evidence, with secrets removed.

## Scope

The harness runs with the same OS permissions as Pi. It reads and writes files,
runs test commands, and can launch `ego-browser`. Treat the package as trusted
local code, not a sandbox.

Known limits are documented in [docs/AUDIT.md](docs/AUDIT.md):

- shell commands can still write source files outside the edit gate;
- the HMAC key is local;
- `wide` and `irreversible` tickets require a fresh-process independent reviewer;
  `contained` tickets use the same-session review artifact.

## Secrets

The package never needs a secret in the repository. Jev keys come from the
environment or `~/.pi/agent/auth.json`. Screenshots and session exports can
contain page data; keep them out of commits.
