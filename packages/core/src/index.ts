import { Repo } from "./git.js";
import { timeline, discover, scan, type Filter } from "./scan.js";
import { plan, type Kind } from "./plan.js";
import {
  prepare,
  execute,
  history,
  inspect,
  undo,
  type Prepared,
  type Approval,
} from "./history.js";
export { RescueError, GitError } from "./git.js";
export type { Prepared as RecoveryPlan, Approval } from "./history.js";
export type { Kind, Filter };
export function createGitRescue(cwd = process.cwd()) {
  const r = new Repo(cwd);
  return {
    scan: (deep = false) => scan(r, deep),
    timeline: (filter?: Filter) => timeline(r, filter),
    lost: (deep = false) => discover(r, deep),
    branches: (deep = false) =>
      discover(r, deep).filter((c) => c.tip && !c.stash),
    stashes: (deep = true) => discover(r, deep).filter((c) => c.stash),
    plan: (target: string, branch?: string, type?: Kind) =>
      prepare(plan(r, target, branch, type)),
    checkpoint: (a?: Approval) =>
      execute(r, prepare(plan(r, r.head(), undefined, "checkpoint")), a),
    execute: (p: Prepared, a?: Approval) => execute(r, p, a),
    history: () => history(r),
    inspect: (id: string) => inspect(r, id),
    undo: (id: string, a?: Approval) => undo(r, id, a),
  };
}
