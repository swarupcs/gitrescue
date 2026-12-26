# Contributing

Use the versions in README. Run pnpm install --frozen-lockfile, then pnpm lint, pnpm check, pnpm typecheck, pnpm test and bash tests/smoke.sh. Unix terminal tests require Python 3. Use pnpm format before committing. Test mutations only in disposable repositories. Include a failure path, safety explanation and pnpm changeset for package changes.

## Release procedure

Verify control and availability of all three npm names. Run Prepare release manually with permission to open version PRs. Review versions, changelogs and CLI version output. After merging, rebuild and smoke test the exact release commit. Inspect npm pack --dry-run in each package and run pnpm -r publish --dry-run --access public. The workflow only prepares candidates. Obtain explicit publishing authorization before any live publish. Tag the reviewed commit and prepare a GitHub release using the changelog and approved tarballs.

The Validate npm release workflow defaults to dry-run packaging. Before enabling publication, verify ownership of gitrescue, @gitrescue/core and @gitrescue/mcp. Configure npm trusted publishing for publish.yml and protect the npm-production environment with required reviewers. Only after release authorization set the repository variable GITRESCUE_PUBLISH_ENABLED to true and dispatch the approved version tag with the same tag as confirmation. The workflow checks every tarball version before publication. The VS Code extension is packaged separately and requires separate Marketplace authorization.
