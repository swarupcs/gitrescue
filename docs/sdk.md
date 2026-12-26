# TypeScript SDK

Build the workspace and import the ESM package from a workspace consumer or install its packed tarball. Calls are synchronous. Catch RescueError including GitError (status, stdout, stderr), validation and filesystem errors at the application boundary.

```ts
import { createGitRescue } from "@gitrescue/core";
const repo = createGitRescue(process.cwd());
const candidate = repo.lost()[0];
if (candidate) {
  const plan = repo.plan(candidate.commit, "saved");
  console.log(repo.execute(plan, { dryRun: true }));
  // After explicit review, repo.execute(plan, { yes: true }) returns a journal entry.
}
```

- scan(deep?), lost(deep?), branches(deep?) and stashes(deep?) return the CLI data. Only stashes defaults to deep discovery.
- timeline({ref, operation, commit, since, until}) accepts any subset. Dates are inclusive and parsed by Date.parse.
- plan(hash, branch?, kind?) returns a frozen RecoveryPlan. Kinds commit, branch, reset, detached and stash all preserve a commit using branch creation. Detached targets must match HEAD.
- checkpoint({dryRun:true}) previews a checkpoint. execute accepts that plan too. checkpoint({yes:true}) pins HEAD directly.
- history() lists entries newest first. inspect(id) retrieves one. undo(id,{dryRun:true}) previews removal and undo(id,{yes:true}) rechecks before deleting.

Keep plans in memory and pass them back unchanged. Avoid concurrent writers. The SDK never prompts.
