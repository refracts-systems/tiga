# Releasing

Every package releases at one version from a git tag. GitHub Actions publishes to npm with
trusted publishing ([`.github/workflows/release.yml`](../.github/workflows/release.yml)): npm
checks the workflow by OIDC, so there is no npm token and no one-time password, and each package
gets a provenance statement linking it to the commit and the run.

## Cut a release

1. Bump every package to the same version: `solid-tiga`, `@solid-tiga/vite`, `@solid-tiga/web`
   and `@solid-tiga/test` (`@solid-tiga/nativescript` is private and moves with them).
2. Turn the CHANGELOG's top section into `## 0.1.0-beta.2 (YYYY-MM-DD)`. Its text becomes the
   GitHub release notes.
3. Check locally:

   ```sh
   pnpm check
   node scripts/release.ts check v0.1.0-beta.2
   node scripts/release.ts publish v0.1.0-beta.2 --dry-run   # packs and dry-runs every package
   ```

4. Merge to `main`, then tag that commit and push the tag:

   ```sh
   git tag v0.1.0-beta.2
   git push origin v0.1.0-beta.2
   ```

The workflow refuses a tag that does not match every package's version, runs the same checks as
CI, publishes in dependency order (`solid-tiga` first), and creates the GitHub release. A version
with a hyphen (`0.1.0-beta.2`, `0.1.0-rc.1`) goes to npm's `next` tag and is marked a prerelease;
`0.1.0` goes to `latest`. A package already on npm at that version is skipped, so a failed run
can be re-run from the Actions page.

## One-time setup on npmjs.com

For each of the four packages, open its settings page on npmjs.com, add a trusted publisher, and
choose GitHub Actions with:

| field             | value              |
| ----------------- | ------------------ |
| organization/user | `refracts-systems` |
| repository        | `tiga`             |
| workflow filename | `release.yml`      |
| environment       | `npm`              |

Then, under "Publishing access", require two-factor authentication and disallow tokens: the
workflow does not need a token, so a leaked one cannot publish. The `npm` environment appears in
the repo's settings after the first run; add required reviewers there to approve each release.
