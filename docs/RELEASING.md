# Releasing

## Versioning

Semantic versioning:

- `patch` — bug fix, no behavior change for operators.
- `minor` — new command, new gate, new provider, backward-compatible.
- `major` — state format break, removed command, changed gate contract.

Update `package.json` and `CHANGELOG.md` in the same commit.

## Pre-release checklist

```bash
npm test
npm pack --dry-run
node scripts/update-vendor.mjs
```

Then verify the tarball contains:

- `extensions/factory/index.ts`
- `lib/*.js`
- `skills/factory-*`
- `skills/vendor/mattpocock/VENDORED.json`
- `factory.config.json`
- `docs/`

## Tag and release

```bash
git tag v0.5.0
git push origin main --tags
```

The `Release` workflow runs tests, packs the tarball, and creates or updates a
GitHub Release with the tarball. It is idempotent when the release already
exists.

npm publishing is intentionally **not** in the workflow while the registry name
and publish rights are unresolved. When that changes, add a separate publish job
with its own `NPM_TOKEN` gate; do not hide a failed publish behind
`continue-on-error`.

## Install channels

| Channel | How it updates |
|---|---|
| `pi install git:github.com/RohannShetty/pi-software-factory@v0.5.0` | `pi update --extensions` |
| `pi install npm:pi-software-factory-gated@0.5.0` | `pi update --extensions`; exact pin does not move |
| `pi install D:/github_softwares/pi-software-factory` | `git pull`, then `/reload` |

## Vendored skills

`/factory update` compares against upstream. `/factory update --apply` clones,
copies, and rewrites `skills/vendor/mattpocock/VENDORED.json`. Commit the result
as its own change so the upstream bump is reviewable.
