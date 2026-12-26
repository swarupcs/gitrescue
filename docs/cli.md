# Command reference

Run `gitrescue --help` or append `--help` to a command. All commands accept `--cwd PATH`, `--json`, `--verbose` (runtime on stderr) and `--no-color`. Use `--version` for the CLI version.

| Command             | Result                                                                                                                  |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| scan, doctor        | Health report with HEAD, findings, suggested actions, candidates and recent movements                                   |
| timeline            | Oldest first. Combine --ref main, --since 2025-01-01, --until ISO_DATE, --operation reset and --commit PREFIX as needed |
| lost                | Commits reachable through reflogs but outside current refs                                                              |
| branches            | Unreachable tips that could represent deleted branches                                                                  |
| stashes             | Stash-like merges including a deep search                                                                               |
| recover             | Interactive candidate selection and confirmation                                                                        |
| recover commit HASH | Protect a full commit ID with a new branch                                                                              |
| recover branch HASH | Name a suspected deleted tip                                                                                            |
| recover stash HASH  | Keep a stash snapshot for inspection                                                                                    |
| recover reset HASH  | Save an earlier position without moving the current branch                                                              |
| checkpoint          | Pin current HEAD                                                                                                        |
| checkpoints [ID]    | List journals or inspect one                                                                                            |
| undo ID             | Delete a verified rescue branch while retaining pins                                                                    |
| config              | Display repository preferences                                                                                          |

Use `--deep` with scan, doctor, lost, branches or the wizard to include unreachable objects from fsck. This may be slow. Recovery accepts `--branch NAME` and defaults to rescue/ plus ten hash characters. Choose an unused ASCII name. Write commands accept `--dry-run` and require interactive approval or explicit `--yes`. JSON and redirected input disable prompts. JSON output contains one result or error object or a list. Exit codes are 0 for success (including findings), 1 for operational failures, 2 for syntax errors and 130 for cancellation.

## Additional commands

| Command                        | Behavior                                                                                |
| ------------------------------ | --------------------------------------------------------------------------------------- |
| doctor                         | Adds next steps, operation details, conflicts, worktrees and likely pre-reset positions |
| guide, recover interrupted     | Read-only guidance for interrupted operations                                           |
| worktrees                      | Show paths, branches, detached state and lock status                                    |
| recover detached               | Create a branch for current detached HEAD                                               |
| recover wrong-branch HASH DEST | Review a manual cherry-pick sequence and whether the tree is blocked                    |
| checkpoint --working           | Capture staged and unstaged tracked changes                                             |
| checkpoint --untracked         | Also capture nonignored untracked files                                                 |
| restore HASH                   | Apply a stash or snapshot in a new sibling worktree                                     |
| config deep true               | Persist deep search in local Git config, with confirmation                              |
| config color false             | Disable color locally. Both settings take true or false                                 |
| tui                            | Open the terminal dashboard                                                             |
| explain                        | Show local guidance. Read [privacy details](integrations.md) before using --ai          |
