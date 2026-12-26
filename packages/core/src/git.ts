import { spawnSync } from "node:child_process";
import { existsSync, lstatSync } from "node:fs";
import { join } from "node:path";
import { createHash } from "node:crypto";
export class RescueError extends Error {}
export class GitError extends RescueError {
  constructor(
    message: string,
    readonly status: number | null,
    readonly stdout: string,
    readonly stderr: string,
  ) {
    super(message);
  }
}
export function run(
  cwd: string,
  args: string[],
  input = "",
  timeout = 30000,
  index?: string,
) {
  const env = { ...process.env };
  delete env.OPENAI_API_KEY;
  for (const key of Object.keys(env)) if (/^GIT_/i.test(key)) delete env[key];
  const r = spawnSync(
    "git",
    [
      "--no-optional-locks",
      "--no-replace-objects",
      "-c",
      "core.fsmonitor=false",
      "-c",
      "core.hooksPath=" + (process.platform === "win32" ? "NUL" : "/dev/null"),
      ...args,
    ],
    {
      cwd,
      input,
      timeout,
      maxBuffer: 16777216,
      encoding: "utf8",
      shell: false,
      env: {
        ...env,
        ...(index ? { GIT_INDEX_FILE: index } : {}),
        GIT_NO_LAZY_FETCH: "1",
        GIT_TERMINAL_PROMPT: "0",
        LC_ALL: "C",
      },
    },
  );
  if (r.error || r.status !== 0)
    throw new GitError(
      r.error?.message || r.stderr.trim() || "Git failed: " + args[0],
      r.status,
      r.stdout,
      r.stderr,
    );
  return r.stdout.replace(/\n$/, "");
}
export const hash = (s: string) => createHash("sha256").update(s).digest("hex");
export class Repo {
  readonly dir: string;
  readonly common: string;
  readonly root: string;
  constructor(cwd: string) {
    if (run(cwd, ["rev-parse", "--is-inside-work-tree"]) !== "true")
      throw new RescueError("Run in a non-bare Git working tree");
    this.root = run(cwd, ["rev-parse", "--show-toplevel"]);
    this.dir = this.git("rev-parse", "--absolute-git-dir");
    this.common = this.git(
      "rev-parse",
      "--path-format=absolute",
      "--git-common-dir",
    );
  }
  git(...args: string[]) {
    return run(this.root, args);
  }
  optional(...args: string[]) {
    try {
      return this.git(...args);
    } catch (e) {
      if (e instanceof GitError && e.status === 1) return "";
      throw e;
    }
  }
  head() {
    return this.optional("rev-parse", "--verify", "-q", "HEAD");
  }
  symbol() {
    return this.optional("symbolic-ref", "-q", "HEAD");
  }
  operations() {
    return [
      "MERGE_HEAD",
      "REBASE_HEAD",
      "rebase-merge",
      "rebase-apply",
      "CHERRY_PICK_HEAD",
      "REVERT_HEAD",
      "sequencer",
    ].filter((n) => existsSync(join(this.dir, n)));
  }
  status() {
    return this.git(
      "status",
      "--porcelain=v1",
      "-z",
      "--untracked-files=all",
      "--ignore-submodules=all",
    );
  }
  modifiedFiles() {
    return this.git("diff", "--no-ext-diff", "--name-only", "-z")
      .split("\0")
      .filter(Boolean)
      .map((f) => {
        try {
          const st = lstatSync(join(this.root, f), { bigint: true });
          return [f, String(st.size), String(st.mtimeNs), String(st.ctimeNs)];
        } catch {
          return [f, "unavailable"];
        }
      });
  }
  state() {
    return hash(
      JSON.stringify([
        this.head(),
        this.symbol(),
        this.operations(),
        this.status(),
        this.git("ls-files", "--stage", "-z"),
        this.modifiedFiles(),
        this.git("for-each-ref", "--format=%(refname) %(objectname) %(symref)"),
        this.worktrees(),
      ]),
    );
  }
  worktrees() {
    return this.git("worktree", "list", "--porcelain", "-z");
  }
}
