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
git tag v0.3.3
git push origin main --tags
```

The `Release` workflow runs tests, packs the tarball, publishes to npm when
`NPM_TOKEN` is set, and creates a GitHub Release with the tarball.

Required repository secret:

```text
NPM_TOKEN   npm automation token with publish access
```

Without it, the workflow still runs tests and creates a GitHub Release, but npm
publish is skipped.

## Install channels

| Channel | How it updates |
|---|---|
| `pi install git:github.com/RohannShetty/pi-software-factory@v0.3.3` | `pi update --extensions` |
| `pi install npm:pi-software-factory-gated@0.3.3` | `pi update --extensions`; exact pin does not move |
| `pi install D:/github_softwares/pi-software-factory` | `git pull`, then `/reload` |

## Vendored skills

`/factory update` compares against upstream. `/factory update --apply` clones,
copies, and rewrites `skills/vendor/mattpocock/VENDORED.json`. Commit the result
as its own change so the upstream bump is reviewable.
