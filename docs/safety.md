# Architecture and safety

The Commander CLI in packages/cli bundles the public SDK. In packages/core/src, git.ts invokes Git with argument arrays, a 30 second per-process timeout, a 16 MiB buffer and optional locks disabled. scan.ts parses NUL-separated status and reflog fields and compares graph reachability. plan.ts validates commits and destinations. history.ts owns mutations. index.ts exposes scoped methods.

Planning fingerprints HEAD, symbolic ref, operation markers, porcelain status, worktrees and refs. It does not hash working file contents. Before execution the SDK rebuilds the plan under a shared GitRescue directory lock and compares the commands. Git update-ref creates the new branch and refs/gitrescue/UUID/{head,target} together with create-only semantics, skipping head when unborn. No switch or file restoration occurs.

The common Git directory contains gitrescue/UUID.json journals written by rename. Pending and failed records require manual inspection. A crash can leave refs written before a journal update. Inspect git show-ref and the journal together. A lock protects cooperating clients only. Stop other Git writers including IDE background operations before recovery or undo.

Undo checks repository, post-operation fingerprint, worktree use, branch reflog and target pin. It requests deletion with the expected old object and verifies absence. Checkpoints persist after undo and keep objects reachable. There is no automatic retention cleanup. Avoid mirroring private checkpoint refs to a remote. Journals contain local paths and ref names. Output may include author names and private reflog messages.

Use trusted repositories only. Git configuration, filters and helper programs are part of the trust boundary. Local journal files are not authenticated. Use an independent backup for the index and all working files including ignored data.
