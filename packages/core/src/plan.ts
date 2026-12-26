import { Repo, RescueError } from "./git.js";
import { z } from "zod";
export const kind = z.enum([
  "commit",
  "branch",
  "stash",
  "detached",
  "reset",
  "checkpoint",
]);
export type Kind = z.infer<typeof kind>;
export function validate(r: Repo, branch: string) {
  if (!/^[a-zA-Z0-9_][a-zA-Z0-9_./-]*$/.test(branch) || branch === "HEAD")
    throw new RescueError("Use a simple ASCII branch name");
  r.git("check-ref-format", "refs/heads/" + branch);
}
export function plan(
  r: Repo,
  target: string,
  branch = "rescue/" + target.slice(0, 10),
  type: Kind = "commit",
) {
  kind.parse(type);
  const expected = r.state();
  if (
    !/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(target) ||
    r.git("rev-parse", "--verify", target + "^{commit}") !== target
  )
    throw new RescueError("Supply a full existing commit hash");
  const head = r.head(),
    ref = r.symbol();
  const rollback = type !== "checkpoint";
  if (rollback) {
    validate(r, branch);
    const dest = "refs/heads/" + branch;
    if (
      r.git("for-each-ref", "--format=%(refname)", dest) ||
      r
        .worktrees()
        .split("\0")
        .includes("branch " + dest)
    )
      throw new RescueError("Branch exists or is checked out");
    if (r.operations().length)
      throw new RescueError(
        "Review git status and finish the interrupted operation first",
      );
  } else branch = "";
  if ((type === "checkpoint" || type === "detached") && head !== target)
    throw new RescueError("HEAD changed");
  return Object.freeze({
    type,
    repository: r.dir,
    expected,
    head,
    ref,
    target,
    branch,
    rollback,
    risk: "low",
    confirmation: "explicit",
    preconditions:
      "Existing commit, unchanged repository and unused destination for recovery",
    effects:
      "Writes committed-only checkpoint refs and journal" +
      (rollback ? " and creates a branch without checkout" : "") +
      ". No protection for index, working files or ignored files.",
  });
}
export type Plan = ReturnType<typeof plan>;
