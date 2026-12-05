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

After the local and audit gates pass, update `package.json`, `package-lock.json`,
`CHANGELOG.md`, and the install docs together. Push `main` without a tag first.
Wait for all hosted CI lanes for that exact commit to succeed:

```bash
git push origin main
gh run list --workflow ci.yml --commit "$(git rev-parse HEAD)"
gh run watch <ci-run-id> --exit-status
```

Tag only that verified commit and push only the new tag:

```bash
tag="v$(node -p 'require("./package.json").version')"
git tag "$tag"
git push origin "refs/tags/$tag"
```

The tag workflow must pass the shared Node matrix before publishing a release.
Re-running it updates the existing tarball. Verify the workflow and release
asset, then test installing the public tag.

The npm package is unpublished. Do not publish to npm.

## Install channels

- **Pinned Git tag:** `pi install git:github.com/RohannShetty/pi-software-factory@v0.5.3`. Change the pin explicitly when upgrading.
- **GitHub Release tarball:** Extract the archive and install the package folder with `pi install <folder>`.
- **Local checkout:** `pi install <checkout>`. Update the checkout with Git, then run `/reload`.

Use one installation at a time. A global and project-local copy can register the
same `factory_state` tool twice.

## Vendored skills

`/factory update` checks the upstream revision. A deliberate vendor update is
its own change; do not mix it into release hardening.
