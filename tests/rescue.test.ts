import { it, expect } from "vitest";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync, readFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve, join } from "node:path";
import { createGitRescue } from "../packages/core/src/index.js";
import { changes } from "../packages/core/src/scan.js";
import { run, GitError } from "../packages/core/src/git.js";
function fixture(empty = false) {
  const cwd = mkdtempSync(
    join(mkdtempSync(join(tmpdir(), "rescue-")), "git rescue "),
  );
  const git = (...args: string[]) =>
    execFileSync("git", args, { cwd, encoding: "utf8", stdio: "pipe" }).trim();
  git("init", "-b", "main");
  git("config", "user.email", "test@example.org");
  git("config", "user.name", "Tester");
  git("config", "commit.gpgsign", "false");
  const file = (content: string, name = "file") =>
    writeFileSync(join(cwd, name), content);
  function commit(s: string) {
    file(s);
    git("add", ".");
    git("commit", "-m", s);
    return git("rev-parse", "HEAD");
  }
  if (!empty) commit("base");
  const cli = (...args: string[]) =>
    spawnSync(
      process.execPath,
      [resolve("packages/cli/dist/index.js"), ...args],
      { cwd, encoding: "utf8", timeout: 10000 },
    );
  return { cwd, git, file, commit, cli, api: createGitRescue(cwd) };
}
it("parses rename records without treating names as status", () =>
  expect(changes("R  a\0?? b\0")).toEqual(["staged"]));
it("handles unborn and healthy trees", () => {
  const { api, commit } = fixture(true);
  expect(api.scan().findings[0].type).toBe("unborn");
  commit("first");
  expect(api.scan().findings).toEqual([]);
  expect(() => createGitRescue(tmpdir())).toThrow(GitError);
});
it("protects reset work, keeps dirty files and verifies undo", () => {
  const { git, api, commit, file, cwd } = fixture();
  const target = commit("valuable");
  git("reset", "--hard", "HEAD~");
  file("staged");
  git("add", ".");
  file("unstaged");
  file("new", "odd (☃) name");
  const snapshot = () => [
    git("show-ref"),
    readFileSync(join(cwd, ".git/index")),
    readFileSync(join(cwd, "file")),
    existsSync(join(cwd, ".git/gitrescue")),
  ];
  const before = snapshot();
  expect(api.scan().findings.map((x) => x.type)).toEqual(
    expect.arrayContaining(["staged", "unstaged", "untracked"]),
  );
  expect(api.timeline({ operation: "reset", ref: "main" })).toHaveLength(1);
  expect(api.lost()[0].commit).toBe(target);
  const p = api.plan(target);
  expect(() => api.execute(p)).toThrow();
  api.execute(p, { dryRun: true });
  expect(snapshot()).toEqual(before);
  api.execute(p, { yes: true });
  expect(git("rev-parse", p.branch)).toBe(target);
  expect(api.inspect(p.id).status).toBe("complete");
  expect(api.history()).toHaveLength(1);
  expect(snapshot().slice(1, 3)).toEqual(before.slice(1, 3));
  api.undo(p.id, { dryRun: true });
  api.undo(p.id, { yes: true });
  expect(git("branch", "--list", p.branch)).toBe("");
  expect(api.inspect(p.id).status).toBe("undone");
}, 30000);
it("finds deleted branch, detached commit and stash", () => {
  const { git, commit, api, file } = fixture();
  git("switch", "-c", "topic");
  const t = commit("topic");
  git("switch", "main");
  git("branch", "-D", "topic");
  expect(api.branches()[0].commit).toBe(t);
  file("stash");
  git("stash");
  git("stash", "drop");
  expect(api.stashes()[0].stash).toBe(true);
  git("switch", "--detach");
  commit("detached");
  expect(api.scan().findings[0].type).toBe("detached");
});
it("rejects forged commands, missing objects, duplicates, stale state and unsafe rollback", () => {
  const { git, api, file, cwd } = fixture();
  const t = git("rev-parse", "HEAD");
  for (const v of ["bad", "a".repeat(40)]) expect(() => api.plan(v)).toThrow();
  for (const v of ["main", "x; touch hacked", "x\ncreate refs/heads/bad " + t])
    expect(() => api.plan(t, v)).toThrow();
  expect(existsSync(join(cwd, "hacked"))).toBe(false);
  const p = api.plan(t);
  expect(() => api.execute({ ...p, stdin: "" }, { yes: true })).toThrow();
  file("dirty");
  expect(() => api.execute(p, { yes: true })).toThrow();
  const q = api.plan(t);
  api.execute(q, { yes: true });
  git("switch", q.branch);
  expect(() => api.undo(q.id, { yes: true })).toThrow();
}, 30000);
it("shares committed checkpoints across worktrees", () => {
  const { git, api, cwd } = fixture();
  git("worktree", "add", join(cwd, "linked tree"), "-b", "linked");
  const other = createGitRescue(join(cwd, "linked tree"));
  const e = other.checkpoint({ yes: true });
  expect(api.inspect(e.id).head).toBe(git("rev-parse", "HEAD"));
});
it("detects merge and rebase conflicts and the old rebased tip", () => {
  const { git, api, commit, file } = fixture();
  git("switch", "-c", "side");
  const old = commit("side");
  git("switch", "main");
  commit("main");
  expect(() => git("merge", "side")).toThrow();
  expect(api.scan().findings.map((f) => f.type)).toContain("unmerged");
  expect(api.guide().operation).toBe("merge");
  expect(api.guide().conflicts).toContain("file");
  expect(() => api.snapshot({ dryRun: true })).toThrow();
  expect(() => api.plan(old)).toThrow();
  git("merge", "--abort");
  git("switch", "side");
  expect(() => git("rebase", "main")).toThrow();
  expect(api.guide().operation).toBe("rebase");
  expect(api.scan().findings.some((f) => f.type.includes("rebase"))).toBe(true);
  file("resolved");
  git("add", ".");
  git("-c", "core.editor=true", "rebase", "--continue");
  expect(api.lost().map((c) => c.commit)).toContain(old);
});
it("reports subprocess failures and timeout", () => {
  const { cwd } = fixture();
  expect(() => run(cwd, ["invalid-command"])).toThrow(GitError);
  expect(() =>
    run(cwd, ["-c", "alias.pause=!sleep 1", "pause"], "", 5),
  ).toThrow(GitError);
});
it("runs packaged entry with JSON and refuses unattended prompts", () => {
  const { cli, git } = fixture();
  expect(JSON.parse(cli("scan", "--json").stdout).findings).toEqual([]);
  expect(cli("recover").status).toBe(1);
  const result = cli(
    "recover",
    "commit",
    git("rev-parse", "HEAD"),
    "--json",
    "--yes",
  );
  expect(JSON.parse(result.stdout).status).toBe("complete");
}, 30000);
it.skipIf(process.platform === "win32")(
  "cancels interactive selection before writes",
  () => {
    const { cwd, git } = fixture();
    git("switch", "--detach");
    execFileSync(
      "python3",
      [
        resolve("tests/terminal.py"),
        process.execPath,
        resolve("packages/cli/dist/index.js"),
      ],
      { cwd, timeout: 15000 },
    );
    expect(existsSync(join(cwd, ".git/gitrescue"))).toBe(false);
  },
);
it("snapshots and restores staged, unstaged and unusual untracked paths in isolation", () => {
  const { api, file, git, cwd } = fixture();
  file("ignore.me\n", ".gitignore");
  file("secret", "ignore.me");
  file("staged");
  git("add", "file");
  file("unstaged");
  file("extra", "-literal [x]");
  const state = () => [
    readFileSync(join(cwd, ".git/index")),
    git("show", ":file"),
    readFileSync(join(cwd, "file"), "utf8"),
  ];
  const before = state();
  const p = api.snapshot({ dryRun: true, untracked: true });
  if (!("expected" in p)) throw Error();
  expect(p.files).not.toContain("ignore.me");
  expect(() =>
    api.snapshot({ yes: true, untracked: true, expected: "bad" }),
  ).toThrow();
  const e = api.snapshot({ yes: true, untracked: true, expected: p.expected });
  if (!("target" in e)) throw Error();
  expect(api.inspect(e.id).snapshot).toBe(e.target);
  const plan = api.restore(e.target, { dryRun: true });
  if (!("location" in plan)) throw Error();
  expect(existsSync(plan.location)).toBe(false);
  expect(() => api.restore(e.target)).toThrow();
  api.restore(e.target, { yes: true });
  expect(state()).toEqual(before);
  expect(git("-C", plan.location, "show", ":file")).toBe("staged");
  expect(readFileSync(join(plan.location, "file"), "utf8")).toBe("unstaged");
  expect(readFileSync(join(plan.location, "-literal [x]"), "utf8")).toBe(
    "extra",
  );
  expect(existsSync(join(plan.location, "ignore.me"))).toBe(false);
  expect(() => api.restore(e.target, { yes: true })).toThrow();
  expect(api.worktrees()).toHaveLength(2);
});
it("supports preferences, typed SDK aliases and wrong branch diagnosis", async () => {
  const { api, git, cwd, commit } = fixture();
  const { GitRescue } = await import("../packages/core/src/index.js");
  git("branch", "release");
  const hash = commit("misplaced");
  expect(api.cherryPick(hash, "release").blocked).toBe(false);
  expect(() => api.cherryPick(hash, "main")).toThrow();
  expect(() => api.cherryPick(hash, "-d")).toThrow();
  expect(
    new GitRescue({ cwd }).planRecovery({
      type: "commit",
      commit: hash.slice(0, 9),
    }).target,
  ).toBe(hash);
  expect(() => api.planRecovery({ type: "commit", commit: "bad" })).toThrow();
  expect(() => api.configure("bad", "true")).toThrow();
  expect(() => api.configure("deep", "true")).toThrow();
  api.configure("deep", "true", { dryRun: true });
  expect(api.preferences().deep).toBe(false);
  api.configure("deep", "true", { yes: true });
  expect(api.preferences().deep).toBe(true);
  git("reset", "--hard", "HEAD~");
  expect(api.guide().resets.at(-1)?.before).toBe(hash);
  expect(() => api.restore(hash, { yes: true })).toThrow();
});
it("detects stale snapshots and same-status tracked edits", () => {
  const { git, api, file } = fixture();
  file("first");
  const p = api.plan(git("rev-parse", "HEAD"));
  const s = api.snapshot({ dryRun: true });
  file("second edit");
  expect(() => api.execute(p, { yes: true })).toThrow();
  if ("expected" in s)
    expect(() => api.snapshot({ yes: true, expected: s.expected })).toThrow();
});
it("handles no reflog and inaccessible pruned objects", () => {
  const { git, api, commit } = fixture();
  const lost = commit("remove");
  git("reset", "--hard", "HEAD~");
  git("reflog", "expire", "--expire=now", "--all");
  expect(api.timeline()).toEqual([]);
  expect(api.lost()).toEqual([]);
  expect(api.lost(true)[0].commit).toBe(lost);
  git("prune", "--expire=now");
  expect(() => api.plan(lost)).toThrow();
  expect(api.lost(true)).toEqual([]);
});
it("refuses missing, forged and duplicate journal operations", () => {
  const { api, git, cwd } = fixture();
  const target = git("rev-parse", "HEAD");
  expect(() => api.undo("invalid")).toThrow();
  expect(() => api.undo("invalid", { yes: true })).toThrow();
  const e = api.checkpoint({ yes: true });
  expect(() => api.undo(e.id, { yes: true })).toThrow();
  const p = api.plan(target);
  expect(() =>
    api.execute({ ...p, id: e.id, argv: p.argv }, { yes: true }),
  ).toThrow();
  writeFileSync(
    join(cwd, ".git", "gitrescue", e.id + ".json"),
    JSON.stringify({ ...e, id: p.id }),
  );
  expect(() => api.inspect(e.id)).toThrow();
  expect(() => api.execute(p, { yes: true })).toThrow();
});
it("restores a real dropped stash into a separate worktree", () => {
  const { api, git, file, cwd } = fixture();
  file("stash staged");
  git("add", ".");
  file("stash work");
  git("stash", "push", "-m", "snapshot");
  const target = git("rev-parse", "refs/stash");
  git("stash", "drop");
  expect(api.stashes().map((c) => c.commit)).toContain(target);
  const result = api.restore(target, { yes: true });
  if (!("restoredTo" in result) || !result.restoredTo) throw Error();
  expect(readFileSync(join(result.restoredTo, "file"), "utf8")).toBe(
    "stash work",
  );
  expect(readFileSync(join(cwd, "file"), "utf8")).toBe("base");
});
it("exercises CLI preferences, detached plans and private AI previews", () => {
  const { git, cli, file } = fixture();
  const output = (...args: string[]) =>
    JSON.parse(cli(...args, "--json").stdout);
  expect(output("config", "color", "false", "--yes").color).toBe(false);
  expect(output("config").color).toBe(false);
  expect(output("worktrees")).toHaveLength(1);
  expect(output("guide").operation).toBeNull();
  expect(output("recover", "detached").error).toBeTruthy();
  git("switch", "--detach");
  expect(output("recover", "detached", "--dry-run").type).toBe("detached");
  file("private", "privatefilename");
  expect(output("explain", "--ai", "--dry-run").types).toContain("untracked");
  expect(output("checkpoint", "--untracked", "--dry-run").files).toContain(
    "privatefilename",
  );
  expect(output("checkpoint", "--working", "--yes").status).toBe("complete");
  expect(output("tui").error).toBeTruthy();
}, 60000);
it("starts the MCP server and negotiates discovery and plan previews", () => {
  const { cwd, git } = fixture();
  const init = {
    protocolVersion: "2025-03-26",
    capabilities: {},
    clientInfo: { name: "test", version: "1" },
  };
  const messages = [
    { id: 1, method: "initialize", params: init },
    { method: "notifications/initialized" },
    { id: 2, method: "tools/list" },
    {
      id: 3,
      method: "tools/call",
      params: {
        name: "plan_recovery",
        arguments: { commit: git("rev-parse", "HEAD"), branch: "saved" },
      },
    },
  ];
  const output = execFileSync(
    process.execPath,
    [resolve("packages/mcp/dist/index.js"), cwd],
    {
      input:
        messages
          .map((m) => JSON.stringify({ jsonrpc: "2.0", ...m }))
          .join("\n") + "\n",
      encoding: "utf8",
      timeout: 15000,
    },
  );
  const replies = output
    .trim()
    .split("\n")
    .map((l) => JSON.parse(l));
  expect(replies.find((r) => r.id === 2).result.tools).toHaveLength(5);
  expect(
    JSON.parse(replies.find((r) => r.id === 3).result.content[0].text).branch,
  ).toBe("saved");
  expect(git("branch", "--list", "saved")).toBe("");
});
it("activates bundled VS Code commands and requires approval for recovery", async () => {
  const { cwd, git } = fixture();
  const { createRequire } = await import("node:module");
  const req = createRequire(import.meta.url);
  const commands = new Map<string, () => Promise<void>>();
  const errors: string[] = [];
  let consent = false;
  const host = {
    workspace: {
      isTrusted: true,
      workspaceFolders: [{ uri: { scheme: "file", fsPath: cwd } }],
    },
    window: {
      createOutputChannel: () => ({ clear() {}, appendLine() {}, show() {} }),
      showWarningMessage: () => (consent ? "Create" : undefined),
      showQuickPick: () => ({ hash: git("rev-parse", "HEAD") }),
      showInputBox: () => "extension-test",
      showErrorMessage: (e: string) => errors.push(e),
    },
    commands: {
      registerCommand: (id: string, fn: () => Promise<void>) =>
        commands.set(id, fn),
    },
  };
  const mod = { exports: {} as { activate: (ctx: unknown) => void } };
  const { runInThisContext } = await import("node:vm");
  runInThisContext(
    "(function(module,require){" +
      readFileSync("packages/vscode/dist/index.js", "utf8") +
      "\n})",
  )(mod, (name: string) => (name === "vscode" ? host : req(name)));
  mod.exports.activate({ subscriptions: [] });
  expect(commands.size).toBe(4);
  await commands.get("gitrescue.scan")!();
  await commands.get("gitrescue.recover")!();
  expect(git("branch", "--list", "extension-test")).toBe("");
  consent = true;
  await commands.get("gitrescue.recover")!();
  expect(errors).toEqual([]);
  expect(git("rev-parse", "extension-test")).toBe(git("rev-parse", "HEAD"));
});
it("handles detached, cherry-pick, revert and malformed inputs", () => {
  const { cwd, git, api } = fixture();
  const head = git("rev-parse", "HEAD");
  expect(() => api.timeline({ since: "invalid" })).toThrow();
  expect(() =>
    api.planRecovery({ type: "commit", commit: "abcdef0123456789" }),
  ).toThrow();
  expect(() => api.restore("-h")).toThrow();
  expect(() => api.plan("a".repeat(40))).toThrow();
  expect(() => api.plan(head, "HEAD")).toThrow();
  expect(() => api.plan(head, "unsafe..name")).toThrow();
  expect(() => api.snapshot()).toThrow();
  git("switch", "--detach");
  expect(api.guide().steps.join(" ")).toContain("detached");
  for (const [marker, op] of [
    ["CHERRY_PICK_HEAD", "cherry-pick"],
    ["REVERT_HEAD", "revert"],
  ]) {
    writeFileSync(join(cwd, ".git", marker), head + "\n");
    expect(api.guide().operation).toBe(op);
  }
});
it("sends only diagnostic labels for opt-in explanations and handles API failures", async () => {
  const { vi } = await import("vitest");
  const { explain } = await import("../packages/cli/src/explain.js");
  const fetchMock = vi
    .fn()
    .mockResolvedValueOnce(
      Response.json({ output: [{ content: [{ text: "Review HEAD" }] }] }),
    )
    .mockResolvedValueOnce(new Response(null, { status: 429 }));
  try {
    vi.stubEnv("OPENAI_API_KEY", "fixture");
    vi.stubGlobal("fetch", fetchMock);
    expect((await explain(["detached"], "test")).advice).toBe("Review HEAD");
    const body = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(body.input).toBe('["detached"]');
    expect(body.store).toBe(false);
    await expect(explain([], "test")).rejects.toThrow("429");
  } finally {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  }
});
