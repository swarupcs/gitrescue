# Command reference

Run `gitrescue --help` or append `--help` to a command. All commands accept `--cwd PATH`, `--json`, `--verbose` (runtime on stderr) and `--no-color`. Use `--version` for the CLI version.

| Command             | Result                                                                                                                  |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| scan, doctor        | Same health report with HEAD, findings, suggested actions, candidates and recent movements                              |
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
| config              | Display effective runtime defaults                                                                                      |

Use `--deep` with scan, doctor, lost, branches or the wizard to include unreachable objects from fsck. This may be slow. Recovery accepts `--branch NAME` and defaults to rescue/ plus ten hash characters. Choose an unused ASCII name. Write commands accept `--dry-run` and require interactive approval or explicit `--yes`. JSON and redirected input disable prompts. JSON output contains one result or error object or a list. Exit codes are 0 for success (including findings), 1 for operational failures, 2 for syntax errors and 130 for cancellation.
