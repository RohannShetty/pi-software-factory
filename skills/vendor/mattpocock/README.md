# Vendored: mattpocock/skills

Source: https://github.com/mattpocock/skills
Commit: `fe3b143d813e0d9f0b22531e4e4c5f239745d643` (2026-11-30)
Release: v1.3.2 (2026-10-29)
License: MIT, copyright Matt Pocock. See `LICENSE` in this directory.

These files are copied unmodified from the upstream repository. Do not edit them
in place. Update by re-copying from a fresh upstream checkout, then recording the
new commit here.

## Why these skills

The factory package uses Matt's skills as the upstream procedure layer:

| Upstream skill | Used by |
|---|---|
| `grill-with-docs` | Aligning on a ticket before spec |
| `grilling` | Shared interview primitive |
| `domain-modeling` | Glossary and ADR format |
| `tdd` | RED_TEST and FIX stages |
| `code-review` | Optional manual review; the default REVIEW stage uses our `factory-review` to avoid async subagents |
| `retro` | RETRO stage |
| `to-spec`, `to-tickets`, `triage` | Turning a bug report into a scoped ticket |
| `diagnosing-bugs` | Reproducing before fixing |
| `pr` | PR body shape after DONE |
| `implement` | Build discipline |
| `codebase-design` | Seam and module vocabulary |
| `setup-matt-pocock-skills` | Tracker and label configuration |
| `software-factory` | Canonical factory vocabulary |
| `loop-me` | Designing recurring workflows |
| `writing-for-agents`, `handoff` | Supporting docs and handoffs |

## Update procedure

Preferred:

```text
/factory update          # compare vendored commit with upstream
/factory update --apply  # clone, copy, and rewrite VENDORED.json
```

Manual equivalent:

```bash
node scripts/update-vendor.mjs
node scripts/update-vendor.mjs --apply
```

Check the upstream `LICENSE` is still MIT before copying. If a selected skill
gains a new relative dependency, add it to `VENDORED.json` and the `pi.skills`
array in `package.json`.
