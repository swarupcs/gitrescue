import { randomUUID } from "node:crypto";
import {
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmdirSync,
  writeFileSync,
  realpathSync,
  lstatSync,
} from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { Repo, RescueError, run } from "./git.js";
import { plan, validate, type Plan } from "./plan.js";
const record = z.object({
  id: z.uuid(),
  date: z.string(),
  repository: z.string(),
  branch: z.string(),
  head: z.string(),
  ref: z.string(),
  target: z.string().regex(/^([a-f0-9]{40}|[a-f0-9]{64})$/),
  status: z.enum(["pending", "failed", "complete", "undone"]),
  after: z.string(),
  snapshot: z.string().optional(),
  scope: z.string().optional(),
  restoredTo: z.string().optional(),
  operation: z.string().optional(),
  rollbackStatus: z.enum(["pending", "failed", "verified"]).optional(),
});
export type Entry = z.infer<typeof record>;
function folder(r: Repo) {
  const dir = join(r.common, "gitrescue");
  try {
    if (
      lstatSync(dir).isSymbolicLink() ||
      realpathSync(dir) !== join(realpathSync(r.common), "gitrescue")
    )
      throw new RescueError("Unsafe journal path");
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
  }
  return dir;
}
export function locked<T>(r: Repo, fn: () => T) {
  const dir = folder(r);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const lock = join(dir, "lock");
  mkdirSync(lock);
  try {
    return fn();
  } finally {
    rmdirSync(lock);
  }
}
export function save(r: Repo, e: Entry) {
  const tmp = join(folder(r), randomUUID());
  writeFileSync(tmp, JSON.stringify(e), { flag: "wx", mode: 0o600 });
  renameSync(tmp, join(folder(r), e.id + ".json"));
  return e;
}
export function inspect(r: Repo, id: string) {
  const file = join(folder(r), z.uuid().parse(id) + ".json");
  if (lstatSync(file).isSymbolicLink())
    throw new RescueError("Unsafe journal entry");
  const e = record.parse(JSON.parse(readFileSync(file, "utf8")));
  if (e.id !== id) throw new RescueError("Invalid journal ID");
  return e;
}
export function history(r: Repo) {
  try {
    return readdirSync(folder(r))
      .filter((n) => n.endsWith(".json"))
      .map((n) => inspect(r, n.slice(0, -5)))
      .sort((a, b) => b.date.localeCompare(a.date));
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw e;
  }
}
export interface Approval {
  yes?: boolean;
  dryRun?: boolean;
}
const prefix = (id: string) => "refs/gitrescue/" + id;
export function commands(p: Plan, id: string) {
  const base = prefix(id);
  return Object.freeze({
    id,
    argv: Object.freeze([
      "update-ref",
      "--no-deref",
      "--create-reflog",
      "-m",
      "gitrescue " + id,
      "--stdin",
    ]),
    stdin: [
      ...(p.head ? ["create " + base + "/head " + p.head] : []),
      "create " + base + "/target " + p.target,
      ...(p.branch ? ["create refs/heads/" + p.branch + " " + p.target] : []),
      "",
    ].join("\n"),
  });
}
export type Prepared = Readonly<Plan & ReturnType<typeof commands>>;
export function prepare(p: Plan): Prepared {
  return Object.freeze({ ...p, ...commands(p, randomUUID()) });
}
function check(r: Repo, proposal: Prepared) {
  const p = { ...proposal };
  const fresh = plan(r, p.target, p.branch, p.type);
  const safe = { ...fresh, ...commands(fresh, z.uuid().parse(p.id)) };
  if (JSON.stringify(p) !== JSON.stringify(safe))
    throw new RescueError("Stale or modified plan. Scan again.");
  return safe;
}
export function execute(r: Repo, p: Prepared, a: Approval = {}) {
  const safe = check(r, p);
  if (a.dryRun) return safe;
  if (a.yes !== true) throw new RescueError("Confirmation required");
  return locked(r, () => {
    const { id, repository, branch, head, ref, target, argv, stdin } = check(
      r,
      safe,
    );
    const entry: Entry = {
      id,
      repository,
      branch,
      head,
      ref,
      target,
      status: "pending",
      operation: safe.type,
      scope: "commits",
      after: "",
      date: new Date().toISOString(),
    };
    if (history(r).some((e) => e.id === id))
      throw new RescueError("Duplicate checkpoint");
    save(r, entry);
    try {
      check(r, safe);
      run(r.root, [...argv], stdin);
      for (const line of stdin.trim().split("\n")) {
        const [, name, oid] = line.split(" ");
        if (r.git("rev-parse", "--verify", name) !== oid)
          throw new RescueError("Ref verification failed");
      }
      return save(r, { ...entry, status: "complete", after: r.state() });
    } catch (error) {
      save(r, { ...entry, status: "failed" });
      throw error;
    }
  });
}
export function undo(r: Repo, id: string, a: Approval = {}) {
  const verify = () => {
    const e = inspect(r, id);
    if (
      e.status !== "complete" ||
      !e.branch ||
      e.repository !== r.dir ||
      e.after !== r.state() ||
      r.operations().length
    )
      throw new RescueError("Rollback unavailable or repository changed");
    validate(r, e.branch);
    const dest = "refs/heads/" + e.branch;
    if (
      r
        .worktrees()
        .split("\0")
        .includes("branch " + dest) ||
      r.symbol() === dest ||
      r.optional("symbolic-ref", "-q", dest) ||
      r.git("reflog", "show", "--format=%gs", dest, "--") !==
        "gitrescue " + id ||
      r.git("rev-parse", prefix(id) + "/target") !== e.target ||
      r.git("rev-parse", dest) !== e.target
    )
      throw new RescueError("Unsafe rollback");
    return { e, argv: ["update-ref", "--no-deref", "-d", dest, e.target] };
  };
  if (a.dryRun) return verify();
  if (a.yes !== true) throw new RescueError("Confirmation required");
  return locked(r, () => {
    const { e, argv } = verify();
    save(r, { ...e, rollbackStatus: "pending" });
    try {
      r.git(...argv);
      if (r.git("for-each-ref", "--format=%(refname)", argv[3]))
        throw new RescueError("Deletion not verified");
      return save(r, { ...e, status: "undone", rollbackStatus: "verified" });
    } catch (error) {
      save(r, { ...e, rollbackStatus: "failed" });
      throw error;
    }
  });
}
