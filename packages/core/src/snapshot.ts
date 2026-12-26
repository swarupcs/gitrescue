import { randomUUID } from "node:crypto";
import { copyFileSync, mkdtempSync, rmSync, lstatSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Repo, RescueError, run, hash } from "./git.js";
import { locked, save, type Approval, type Entry } from "./history.js";

function preview(r: Repo, untracked: boolean) {
  const head = r.head();
  if (!head || r.operations().length || r.git("ls-files", "-u"))
    throw new RescueError(
      "A working snapshot requires HEAD and a resolved index",
    );
  if (
    r.optional("config", "--bool", "core.sparseCheckout") === "true" ||
    /^160000 /m.test(r.git("ls-files", "--stage")) ||
    /^[a-zS] /m.test(r.git("ls-files", "-v"))
  )
    throw new RescueError(
      "Sparse, hidden index entries and submodules require a separate backup",
    );
  const others = untracked
    ? r.git("ls-files", "--others", "--exclude-standard", "-z")
    : "";
  if (
    others.includes("\uFFFD") ||
    others.split("\0").some((n) => n.endsWith("/"))
  )
    throw new RescueError(
      "Nested repositories or unsupported paths require a separate backup",
    );
  const files = others.split("\0").filter(Boolean);
  const stamps = files.map((f) => {
    const st = lstatSync(join(r.root, f));
    return [f, st.size, st.mtimeMs, st.ctimeMs];
  });
  const expected = hash(
    JSON.stringify([
      untracked,
      r.state(),
      r.git("ls-files", "--stage", "-z"),
      r.git("diff", "--raw", "--no-ext-diff"),
      stamps,
    ]),
  );
  return {
    head,
    expected,
    scope: untracked
      ? "index, tracked and nonignored untracked files"
      : "index and tracked files",
    files,
    effects:
      "Creates local commit objects and checkpoint refs. Ignored files excluded. No checkout or index replacement.",
    commands: [
      "write-tree",
      "commit-tree INDEX -p HEAD",
      "add -u -- .",
      "write-tree",
      ...(files.length
        ? [
            "read-tree --empty",
            "--literal-pathspecs add --pathspec-from-file=- --pathspec-file-nul",
            "write-tree",
            "commit-tree UNTRACKED",
          ]
        : []),
      "commit-tree WORK -p HEAD -p INDEX" +
        (files.length ? " -p UNTRACKED" : ""),
      "update-ref --no-deref --stdin",
    ],
  };
}
export interface SnapshotOptions extends Approval {
  untracked?: boolean;
  expected?: string;
}
export function snapshot(r: Repo, a: SnapshotOptions = {}) {
  const p = preview(r, !!a.untracked);
  if (a.dryRun) return p;
  if (a.yes !== true || a.expected !== p.expected)
    throw new RescueError(
      "Preview this snapshot and approve its current fingerprint first",
    );
  return locked(r, () => {
    const id = randomUUID(),
      base = "refs/gitrescue/" + id;
    const entry: Entry = {
      id,
      repository: r.dir,
      date: new Date().toISOString(),
      branch: "",
      head: p.head,
      ref: r.symbol(),
      target: p.head,
      scope: p.scope,
      operation: "snapshot",
      status: "pending",
      after: "",
    };
    const dir = mkdtempSync(join(tmpdir(), "gitrescue-index-"));
    try {
      save(r, entry);
      const index = join(dir, "index");
      copyFileSync(
        r.git("rev-parse", "--path-format=absolute", "--git-path", "index"),
        index,
      );
      const git = (args: string[], input = "") =>
        run(
          r.root,
          [
            "-c",
            "user.name=GitRescue",
            "-c",
            "user.email=local@invalid",
            "-c",
            "commit.gpgSign=false",
            ...args,
          ],
          input,
          30000,
          index,
        );
      const tree = () => git(["write-tree"]);
      const commit = (tree: string, subject: string, ...parents: string[]) =>
        git([
          "commit-tree",
          tree,
          ...parents.flatMap((x) => ["-p", x]),
          "-m",
          subject,
        ]);
      const staged = commit(tree(), "index on GitRescue", p.head);
      git(["add", "-u", "--", "."]);
      const work = tree(),
        parents = [p.head, staged];
      if (p.files.length) {
        git(["read-tree", "--empty"]);
        git(
          [
            "--literal-pathspecs",
            "add",
            "--pathspec-from-file=-",
            "--pathspec-file-nul",
          ],
          p.files.join("\0") + "\0",
        );
        if (/^160000 /m.test(git(["ls-files", "--stage"])))
          throw new RescueError("Embedded repository unsupported");
        parents.push(commit(tree(), "untracked files on GitRescue"));
      }
      const oid = commit(work, "On GitRescue: working snapshot", ...parents);
      if (preview(r, !!a.untracked).expected !== p.expected)
        throw new RescueError("Files changed during snapshot");
      run(
        r.root,
        ["update-ref", "--no-deref", "--stdin"],
        [
          "create " + base + "/head " + p.head,
          "create " + base + "/target " + oid,
          "",
        ].join("\n"),
      );
      if (r.git("rev-parse", base + "/target") !== oid)
        throw new RescueError("Snapshot verification failed");
      return save(r, {
        ...entry,
        target: oid,
        snapshot: oid,
        status: "complete",
        after: r.state(),
      });
    } catch (e) {
      save(r, { ...entry, status: "failed" });
      throw e;
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
}

export function restore(r: Repo, target: string, a: Approval = {}) {
  if (
    !/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(target) ||
    r.git("rev-parse", "--verify", target + "^{commit}") !== target
  )
    throw new RescueError("Expected full snapshot or stash hash");
  const parents = r.git("show", "-s", "--format=%P", target, "--").split(" ");
  if (
    ![2, 3].includes(parents.length) ||
    r.git("show", "-s", "--format=%P", parents[1], "--") !== parents[0] ||
    (parents[2] && r.git("show", "-s", "--format=%P", parents[2], "--"))
  )
    throw new RescueError("Commit does not have a stash layout");
  const location = join(r.root, "..", "gitrescue-" + target.slice(0, 12));
  try {
    lstatSync(location);
    throw new RescueError("Destination already exists: " + location);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
  }
  const add = ["worktree", "add", "--detach", location, parents[0]],
    apply = ["stash", "apply", "--index", target];
  const plan = {
    target,
    location,
    add,
    apply,
    effects:
      "Pins the commit and restores into a new sibling worktree. Review conflicts there. Original files stay in place.",
  };
  if (a.dryRun) return plan;
  if (a.yes !== true) throw new RescueError("Confirmation required");
  return locked(r, () => {
    const id = randomUUID(),
      head = r.head(),
      base = "refs/gitrescue/" + id;
    const entry: Entry = {
      id,
      repository: r.dir,
      date: new Date().toISOString(),
      branch: "",
      head,
      ref: r.symbol(),
      target,
      operation: "restore",
      restoredTo: location,
      status: "pending",
      after: "",
    };
    save(r, entry);
    try {
      run(
        r.root,
        ["update-ref", "--no-deref", "--stdin"],
        (head ? "create " + base + "/head " + head + "\n" : "") +
          "create " +
          base +
          "/target " +
          target +
          "\n",
      );
      r.git(...add);
      const other = new Repo(location);
      if (other.head() !== parents[0] || other.status())
        throw new RescueError("Unexpected new worktree state");
      other.git(...apply);
      if (other.git("ls-files", "-u"))
        throw new RescueError("Unresolved paths");
      return save(r, { ...entry, status: "complete", after: r.state() });
    } catch (e) {
      save(r, { ...entry, status: "failed" });
      throw new RescueError(
        "Check " + location + " and journal " + id + ". " + String(e),
      );
    }
  });
}
