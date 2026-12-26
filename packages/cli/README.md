# GitRescue

Recover from Git mistakes without overwriting your work. Inspect local history, find commits that have fallen out of reach, and give a selected commit a new branch. Core commands work offline without credentials or telemetry.

## Try it from source

Use Node 22.13+ or 24, pnpm 11.25.0 and a recent Git (2.45+ recommended). Use trusted local repositories with complete objects.

```sh
git clone https://github.com/swarupcs/gitrescue.git
cd gitrescue
pnpm install --frozen-lockfile
pnpm build
node packages/cli/dist/index.js --help
npm install -g ./packages/cli
gitrescue scan
```

In the affected repository, stop automated cleanup and back up the entire repository including its Git directory and working files. Start with `gitrescue lost` or `gitrescue timeline`. Inspect a full hash with `git show HASH`. Preview with `gitrescue recover commit HASH --branch saved --dry-run`, then repeat without the preview flag to confirm. Inspect `git log saved` before switching. Interactive terminals can run `gitrescue recover` directly.

**Default checkpoints protect commits only.** Optional --working and --untracked snapshots support isolated restoration. Keep a separate backup of staged, unstaged, untracked and ignored files. GitRescue cannot reconstruct pruned objects or edits Git never stored.
