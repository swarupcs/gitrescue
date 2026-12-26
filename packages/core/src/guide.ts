import { Repo, RescueError } from "./git.js";
import { timeline } from "./scan.js";
import type { Approval } from "./history.js";
export function worktrees(r: Repo) {
  return r
    .worktrees()
    .split("\0\0")
    .filter(Boolean)
    .map((item) => {
      const fields = item.split("\0");
      const value = (key: string) =>
        fields.find((v) => v.startsWith(key + " "))?.slice(key.length + 1);
      return {
        path: value("worktree"),
        commit: value("HEAD"),
        branch: value("branch"),
        detached: fields.includes("detached"),
        locked: fields.some((f) => f.startsWith("locked")),
        prunable: fields.some((f) => f.startsWith("prunable")),
      };
    });
}
export function resolveCommit(r: Repo, s: string) {
  if (!/^[0-9a-f]{7,64}$/.test(s))
    throw new RescueError("Supply at least seven hexadecimal digits");
  const ids = r.git("rev-parse", "--disambiguate=" + s).split("\n");
  if (
    ids.length !== 1 ||
    !ids[0] ||
    r.git("cat-file", "-t", ids[0]) !== "commit"
  )
    throw new RescueError("Missing or ambiguous commit");
  return ids[0];
}
export function guidance(r: Repo) {
  const markers = r.operations();
  const op =
    markers.includes("rebase-merge") || markers.includes("REBASE_HEAD")
      ? "rebase"
      : markers.includes("rebase-apply")
        ? "am or rebase"
        : markers.includes("MERGE_HEAD")
          ? "merge"
          : markers.includes("REVERT_HEAD")
            ? "revert"
            : markers.includes("CHERRY_PICK_HEAD")
              ? "cherry-pick"
              : markers.length
                ? "sequencer"
                : null;
  const conflicts = r
    .git("diff", "--name-only", "--diff-filter=U", "-z")
    .split("\0")
    .filter(Boolean);
  const events = timeline(r, { ref: "HEAD" });
  const resets = events.flatMap((e, i) =>
    i && e.operation === "reset"
      ? [{ date: e.date, before: events[i - 1].commit, after: e.commit }]
      : [],
  );
  const steps = [
    "Review git status and make a full backup before changing files.",
  ];
  if (op) {
    steps.push(
      "Review conflict markers, resolve each path and stage reviewed resolutions.",
    );
    if (op === "sequencer" || op === "am or rebase")
      steps.push(
        "Use git status to identify the active operation before continuing.",
      );
    else
      steps.push(
        "After resolving, review git " + op + " --continue.",
        "To abandon, first back up all work and review git " +
          op +
          " --abort. Aborting can discard edits.",
      );
  } else if (!r.symbol())
    steps.push("Protect detached HEAD with gitrescue recover detached.");
  if (resets.length)
    steps.push(
      "Compare each pre-reset commit with git show, then run gitrescue recover reset HASH.",
    );
  return { operation: op, conflicts, resets, steps, worktrees: worktrees(r) };
}
export function cherryPick(r: Repo, hash: string, destination: string) {
  const target = resolveCommit(r, hash);
  if (!/^[a-zA-Z0-9_][a-zA-Z0-9_./-]*$/.test(destination))
    throw new RescueError("Use an existing local branch name");
  const dest = r.git("rev-parse", "--verify", "refs/heads/" + destination);
  if (r.git("show", "-s", "--format=%P", target, "--").includes(" "))
    throw new RescueError("Merge commits require manual mainline selection");
  if (
    r
      .git("branch", "--contains", target, "--format=%(refname)")
      .split("\n")
      .includes("refs/heads/" + destination)
  )
    throw new RescueError("Destination already contains this commit");
  return {
    target,
    destination,
    dest,
    blocked: !!r.status() || !!r.operations().length,
    steps: [
      "Review git show and back up all work. Start in a clean tree.",
      "Run gitrescue checkpoint before switching.",
      "Resolve conflicts manually and verify history. The original branch remains unchanged.",
    ],
    commands: [
      ["switch", destination],
      ["cherry-pick", target],
    ],
    mode: "manual guidance only",
  };
}
export function preferences(
  r: Repo,
  key?: string,
  value?: string,
  a: Approval = {},
) {
  const read = () => ({
    deep:
      r.optional("config", "--local", "--bool", "--get", "gitrescue.deep") ===
      "true",
    color:
      r.optional("config", "--local", "--bool", "--get", "gitrescue.color") !==
      "false",
  });
  if (!key) return read();
  if (
    !["deep", "color"].includes(key) ||
    !["true", "false"].includes(value || "")
  )
    throw new RescueError("Choose deep or color and true or false");
  const argv = [
    "config",
    "--local",
    "--replace-all",
    "gitrescue." + key,
    value!,
  ];
  if (a.dryRun) return { argv };
  if (a.yes !== true) throw new RescueError("Confirmation required");
  r.git(...argv);
  return read();
}
