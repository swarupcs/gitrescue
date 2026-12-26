#!/usr/bin/env node
import { render } from "./render.js";
import { explain } from "./explain.js";
import { createRequire } from "node:module";
import { Command, CommanderError } from "commander";
import * as prompts from "@clack/prompts";
import pc from "picocolors";
import { createGitRescue, type Kind, type RecoveryPlan } from "@gitrescue/core";
import { inspect } from "node:util";
const args = process.argv.slice(2);
const json = args.includes("--json");
const tty = process.stdin.isTTY && process.stdout.isTTY && !json;
let color = pc.createColors(
  !args.includes("--no-color") && pc.isColorSupported && !json,
);
function print(value: unknown) {
  console.log(
    json
      ? JSON.stringify(value)
      : (render(value, color) ??
          inspect(value, {
            depth: null,
            colors: color.isColorSupported,
            maxArrayLength: null,
            maxStringLength: null,
            compact: false,
          })),
  );
}
const cli = new Command()
  .name("gitrescue")
  .description("Inspect local history and rescue commits on new branches")
  .version(createRequire(import.meta.url)("../package.json").version)
  .option("--cwd <path>", "working directory", process.cwd())
  .option("--json", "machine-readable result")
  .option("--yes", "approve this operation")
  .option("--dry-run", "preview without writes")
  .option("--no-color")
  .option("--verbose", "show diagnostic context")
  .option("--deep", "include git fsck unreachable commits")
  .addHelpText(
    "after",
    "\nExamples:\n  gitrescue lost --deep\n  gitrescue recover commit <full-hash> --branch saved --dry-run",
  )
  .exitOverride()
  .configureOutput(
    json ? { writeOut: (s) => print({ output: s }), writeErr: () => {} } : {},
  );
const opts = () => cli.opts();
const sdk = () => createGitRescue(opts().cwd);
function unwrap<T>(v: T | symbol): T {
  if (typeof v === "symbol") throw new Error("Cancelled");
  return v;
}
async function approve() {
  if (opts().yes) return;
  if (!tty) throw new Error("Review --dry-run then use --yes to confirm");
  if (
    !unwrap(
      await prompts.confirm({
        message: "Proceed with these changes?",
        initialValue: false,
      }),
    )
  )
    throw new Error("Cancelled");
}
cli.hook("preAction", () => {
  const prefs = sdk().preferences();
  if (opts().deep === undefined) cli.setOptionValue("deep", prefs.deep);
  if (!prefs.color) color = pc.createColors(false);
});
for (const name of ["scan", "doctor", "lost", "branches", "stashes"] as const) {
  cli
    .command(name)
    .description(
      {
        scan: "Check repository state",
        doctor: "Check repository and suggest next steps",
        lost: "Find unreachable commits",
        branches: "List possible deleted tips",
        stashes: "Search for stash-like commits (includes fsck)",
      }[name],
    )
    .action(() => {
      const api = sdk();
      print(
        name === "doctor"
          ? { ...api.scan(opts().deep), guidance: api.guide() }
          : name === "scan"
            ? api.scan(opts().deep)
            : api[name](name === "stashes" || opts().deep),
      );
    });
}
cli
  .command("timeline")
  .description("Show reflog movements oldest first")
  .option("--ref <ref>")
  .option("--operation <kind>")
  .option("--commit <prefix>")
  .option("--since <date>")
  .option("--until <date>")
  .action((f) => print(sdk().timeline(f)));
cli
  .command("config [key] [value]")
  .description("Read preferences or set deep/color true/false")
  .action(async (key, value) => {
    const api = sdk();
    if (!key)
      return print({
        ...api.preferences(),
        cwd: opts().cwd,
        timeoutMs: 30000,
        telemetry: false,
      });
    const preview = api.configure(key, value, { dryRun: true });
    if (opts().dryRun) return print(preview);
    if (!json) print(preview);
    await approve();
    print(api.configure(key, value, { yes: true }));
  });
cli
  .command("worktrees")
  .description("List linked worktrees")
  .action(() => print(sdk().worktrees()));
cli
  .command("guide")
  .description("Inspect interrupted operations and pre-reset positions")
  .action(() => print(sdk().guide()));
cli
  .command("explain")
  .description("Local guidance or explicitly opt in to OpenAI")
  .option("--ai", "Share only unique finding types with OpenAI")
  .option("--model <name>", "OpenAI model", "gpt-4.1-mini")
  .action(async (o) => {
    const api = sdk();
    if (!o.ai) return print(api.guide());
    const types = [
      ...new Set(api.scan(opts().deep).findings.map((f) => f.type)),
    ];
    const preview = {
      provider: "OpenAI",
      types,
      model: o.model,
      effects: "Send these finding types to the API. Usage may cost money.",
    };
    if (opts().dryRun) return print(preview);
    if (!json) print(preview);
    await approve();
    print(await explain(types, o.model));
  });
async function restore(hash: string) {
  const api = sdk(),
    preview = api.restore(hash, { dryRun: true });
  if (opts().dryRun) return print(preview);
  if (!json) print(preview);
  await approve();
  print(api.restore(hash, { yes: true }));
}
cli
  .command("restore <hash>")
  .description(
    "Restore stash or working snapshot in an isolated sibling worktree",
  )
  .action(restore);
cli
  .command("checkpoints [id]")
  .description("Inspect one checkpoint or list history")
  .action((id) => print(id ? sdk().inspect(id) : sdk().history()));
async function apply(p: RecoveryPlan) {
  if (opts().dryRun) return print(p);
  if (!json) print(p);
  await approve();
  const result = sdk().execute(p, { yes: true });
  print({
    ...result,
    ...(p.rollback ? { rollback: "gitrescue undo " + p.id } : {}),
  });
}
cli
  .command("checkpoint")
  .description("Protect HEAD and optionally local files")
  .option("--working", "Capture staged and unstaged tracked files")
  .option("--untracked", "Include nonignored untracked files and tracked edits")
  .action(async (o) => {
    const api = sdk();
    if (!o.working && !o.untracked)
      return apply(api.checkpoint({ dryRun: true }) as RecoveryPlan);
    const preview = api.snapshot({ untracked: o.untracked, dryRun: true });
    if (opts().dryRun) return print(preview);
    if (!json) print(preview);
    await approve();
    if ("expected" in preview)
      print(
        api.snapshot({
          untracked: o.untracked,
          yes: true,
          expected: preview.expected,
        }),
      );
  });
cli
  .command("undo <id>")
  .description("Remove an unchanged rescue branch, keeping checkpoint refs")
  .action(async (id) => {
    const api = sdk(),
      preview = api.undo(id, { dryRun: true });
    if (opts().dryRun) return print(preview);
    if (!json) print(preview);
    await approve();
    print(api.undo(id, { yes: true }));
  });
const recover = cli
  .command("recover")
  .description("Choose a candidate interactively")
  .option("-b, --branch <name>")
  .action(async (options) => {
    if (!tty)
      throw new Error("Use recover commit <full-hash> in noninteractive mode");
    const api = sdk(),
      s = api.scan(opts().deep);
    print(s);
    if (api.guide().operation) return print(api.guide());
    const choices = s.candidates.map((c) => ({
      value: c.commit,
      label:
        c.commit.slice(0, 10) +
        " " +
        JSON.stringify(c.subject).replace(/[\x7f-\x9f]/g, "?"),
    }));
    if (!s.ref && s.head)
      choices.unshift({ value: s.head, label: "Detached HEAD " + s.head });
    if (!choices.length)
      throw new Error("No candidates. Try --deep or inspect timeline.");
    const target = unwrap<string>(
      await prompts.select({
        message: "Create a new branch without switching or applying files",
        options: choices,
      }),
    );
    const candidate = s.candidates.find((c) => c.commit === target);
    if (candidate?.stash) {
      const strategy = unwrap<string>(
        await prompts.select({
          message: "Possible stash. Choose how to protect it",
          options: [
            { value: "branch", label: "New branch at snapshot (no checkout)" },
            {
              value: "restore",
              label: "Restore files into a new sibling worktree",
            },
          ],
        }),
      );
      if (strategy === "restore") return restore(target);
    }
    await apply(
      api.plan(
        target,
        options.branch,
        target === s.head
          ? "detached"
          : candidate?.stash
            ? "stash"
            : candidate?.tip
              ? "branch"
              : "commit",
      ),
    );
  });
for (const type of ["commit", "branch", "stash", "reset"] satisfies Kind[]) {
  recover
    .command(type + " <hash>")
    .description("Protect " + type + " snapshot on a new branch")
    .action(async (hash) =>
      apply(sdk().plan(hash, recover.opts().branch, type as Kind)),
    );
}
recover
  .command("detached")
  .description("Protect detached HEAD")
  .action(async () => {
    const api = sdk(),
      s = api.scan();
    if (s.ref || !s.head) throw Error("HEAD is not detached");
    await apply(api.plan(s.head, recover.opts().branch, "detached"));
  });
recover
  .command("interrupted")
  .description("Diagnose interrupted operations")
  .action(() => print(sdk().guide()));
recover
  .command("wrong-branch <hash> <destination>")
  .description("Review a manual cherry-pick plan")
  .action((hash, dest) => print(sdk().cherryPick(hash, dest)));
cli
  .command("tui")
  .description("Interactive terminal dashboard")
  .action(async () => {
    if (!tty) throw Error("A terminal is required");
    const api = sdk();
    while (true) {
      const s = api.scan(opts().deep);
      const action = await prompts.select({
        message:
          JSON.stringify(s.root) +
          " · " +
          (s.ref || "detached") +
          " · " +
          s.findings.length +
          " findings",
        options: [
          "Diagnosis",
          "Timeline",
          "Recover",
          "Worktrees",
          "Checkpoints",
          "Exit",
        ].map((value) => ({ value, label: value })),
      });
      if (typeof action === "symbol" || action === "Exit") return;
      if (action === "Recover") {
        const choices = s.candidates.map((c) => ({
          value: c.commit,
          label: c.commit.slice(0, 10) + " " + JSON.stringify(c.subject),
        }));
        if (!s.ref && s.head)
          choices.push({ value: s.head, label: "Detached HEAD" });
        if (!choices.length) {
          print("No candidates. Try --deep.");
          continue;
        }
        const selected = await prompts.select({
          message: "Protect on a new branch",
          options: choices,
        });
        if (typeof selected === "string") await apply(api.plan(selected));
      } else
        print(
          action === "Timeline"
            ? api.timeline()
            : action === "Diagnosis"
              ? { ...s, guidance: api.guide() }
              : action === "Worktrees"
                ? api.worktrees()
                : api.history(),
        );
    }
  });
try {
  if (opts().verbose || args.includes("--verbose"))
    console.error("GitRescue · Node " + process.version);
  await cli.parseAsync();
} catch (e) {
  if (e instanceof CommanderError && e.exitCode === 0) process.exitCode = 0;
  else {
    const message = e instanceof Error ? e.message : String(e);
    if (json) print({ error: message });
    else if (!(e instanceof CommanderError))
      console.error(color.red(JSON.stringify(message)));
    process.exitCode =
      e instanceof CommanderError ? 2 : message === "Cancelled" ? 130 : 1;
  }
}
