# Releasing

## Prove the candidate before tagging

From a clean checkout, run the same commands as CI:

```bash
npm ci
npm test
npm run typecheck
npm pack --dry-run
git status --short
```

CI runs the suite on Node 22, 24, and 26. Require zero unexplained skips.
Check the dry-run file list for `extensions/factory/index.ts`, `lib/`, owned and
vendored skills, `factory.config.json`, and user docs. Exclude credentials,
local state, and session artifacts.

Use isolated temporary repositories for real contained and wide tickets.
Exercise the failure paths in the build contract, not just `DONE`. Before
publishing a tag, load the local checkout or extracted tarball in a clean Pi
agent directory. Verify one registration and `/factory doctor`. Obtain the
independent audit and close or explicitly accept its critical and high findings.

## Tag and publish the GitHub release

After the pre-tag gate passes, update `package.json`, `package-lock.json`,
`CHANGELOG.md`, and the install docs together. Tag only the verified commit and
push only the new tag, not every local tag:

```bash
tag="v$(node -p 'require("./package.json").version')"
git tag "$tag"
git push origin main "refs/tags/$tag"
```

The tag workflow runs `npm ci`, tests, typecheck, and pack before creating a
GitHub Release. Re-running it updates the existing tarball. Verify both the
hosted CI result and the release asset, then test installing the public tag.

The npm package is unpublished. Do not publish to npm.

## Install channels

- **Pinned Git tag:** `pi install git:github.com/RohannShetty/pi-software-factory@v0.5.1`. Change the pin explicitly when upgrading.
- **GitHub Release tarball:** Extract the archive and install the package folder with `pi install <folder>`.
- **Local checkout:** `pi install <checkout>`. Update the checkout with Git, then run `/reload`.

Use one installation at a time. A global and project-local copy can register the
same `factory_state` tool twice.

## Vendored skills

`/factory update` checks the upstream revision. A deliberate vendor update is
its own change; do not mix it into release hardening.
