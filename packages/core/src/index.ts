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
export class GitRescue {
  readonly guide;
  readonly worktrees;
  readonly preferences;
  readonly configure;
  readonly cherryPick;
  readonly snapshot;
  readonly restore;
  readonly planRecovery;
  readonly scan;
  readonly timeline;
  readonly lost;
  readonly branches;
  readonly stashes;
  readonly plan;
  readonly checkpoint;
  readonly execute;
  readonly history;
  readonly inspect;
  readonly undo;
  constructor(options: { cwd?: string } = {}) {
    const api = createGitRescue(options.cwd);
    this.guide = api.guide;
    this.worktrees = api.worktrees;
    this.preferences = api.preferences;
    this.configure = api.configure;
    this.cherryPick = api.cherryPick;
    this.snapshot = api.snapshot;
    this.restore = api.restore;
    this.planRecovery = api.planRecovery;
    this.scan = api.scan;
    this.timeline = api.timeline;
    this.lost = api.lost;
    this.branches = api.branches;
    this.stashes = api.stashes;
    this.plan = api.plan;
    this.checkpoint = api.checkpoint;
    this.execute = api.execute;
    this.history = api.history;
    this.inspect = api.inspect;
    this.undo = api.undo;
  }
}
