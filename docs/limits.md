# Troubleshooting and limitations

- Empty history can mean an unborn branch, expired or disabled reflogs, or a shallow clone. Deep discovery only finds surviving objects. Avoid garbage collection until recovery is complete. Permanently pruned commits and never-retained edits cannot be restored.
- A tip might come from reset, rebase or branch deletion. Original names cannot reliably be inferred. Stash detection uses parent relationships and standard English subject prefixes. Custom messages and translations may be missed. Inspect parents yourself.
- Dirty flags cover the current working tree, excluding submodule internals. Missing objects, corrupt refs, large output, slow commands and incomplete clones may cause errors. Use a complete local copy. Deep scans can take many Git invocations.
- Stale plan or blocked undo means inspect current refs, worktrees, reflogs and files first. Generate a fresh plan if recovery is still needed. A later checkpoint or unrelated ref movement can disable undo.
- After interruption inspect the common directory with git rev-parse --git-common-dir. Confirm all GitRescue processes have exited before removing an empty stale gitrescue/lock directory. Check pending entries and actual refs manually. Do not retry a failed mutation blindly.
