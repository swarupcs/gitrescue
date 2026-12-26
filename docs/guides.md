# Recovery walkthroughs

Install from source first. Use a separate copy for practice. Run `sh examples/lab.sh` from the project to simulate deletion in a fresh temporary repository. Replace HASH with the full reviewed object ID. Back up files and Git metadata before acting.

## Accidental hard reset

Run `gitrescue timeline --ref HEAD` and locate the entry before the reset. The reset entry usually shows the destination. Compare `git show HASH` with current HEAD. Preview `gitrescue recover reset HASH --branch before-reset --dry-run`. Repeat without the final flag and verify `git log before-reset`.

## Deleted branch

Enter the directory printed by the lab. Run `gitrescue branches` and inspect the experiment tip with `git show HASH`. Run `gitrescue recover branch HASH --branch saved` and confirm. Compare `git rev-parse saved` with HASH. If already merged, look through regular history instead.

## Detached HEAD

In the lab run `git switch --detach` then `git commit --allow-empty -m detached`. Run `gitrescue recover --branch attached`, select Detached HEAD and confirm. Check `git log attached`. Switch manually only when ready. The wizard leaves HEAD detached.

## Dropped stash

In a fresh lab create a file with `echo note > note.txt`, run `git add note.txt`, then `git stash push` and `git stash drop` for this disposable stash. Inspect `gitrescue stashes` and `git show --stat HASH`. Run `gitrescue recover stash HASH --branch stash-copy`. Read the file with `git show stash-copy:note.txt`. Inspect second and optional third parents for index and untracked snapshots. Nothing is applied automatically.

## Failed rebase

Run `gitrescue doctor`, `git status` and `gitrescue timeline --operation rebase`. Locate the old tip in the full timeline and inspect it with git show. Back up the entire repository including conflict files. A checkpoint can protect current HEAD only. Resolve conflicts and stage reviewed resolutions before manually running `git rebase --continue`, or review Git's abort instructions if abandoning the operation. Once clear, use `gitrescue recover commit HASH --branch pre-rebase` to compare the old history.
