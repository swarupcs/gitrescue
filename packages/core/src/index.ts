import { snapshot, restore, type SnapshotOptions } from "./snapshot.js";
import {
  guidance,
  worktrees,
  cherryPick,
  preferences,
  resolveCommit,
} from "./guide.js";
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
    guide: () => guidance(r),
    worktrees: () => worktrees(r),
    preferences: () => preferences(r) as { deep: boolean; color: boolean },
    configure: (key: string, value: string, a: Approval = {}) =>
      preferences(r, key, value, a),
    cherryPick: (hash: string, destination: string) =>
      cherryPick(r, hash, destination),
    snapshot: (a: SnapshotOptions = {}) => snapshot(r, a),
    restore: (target: string, a: Approval = {}) => restore(r, target, a),
    planRecovery: ({
      commit,
      branch,
      type,
    }: {
      commit: string;
      branch?: string;
      type: Kind;
    }) => prepare(plan(r, resolveCommit(r, commit), branch, type)),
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
export interface GitRescue extends ReturnType<typeof createGitRescue> {}
export class GitRescue {
  constructor(options: { cwd?: string } = {}) {
    Object.assign(this, createGitRescue(options.cwd));
  }
}
