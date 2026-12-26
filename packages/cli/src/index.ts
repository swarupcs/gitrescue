#!/usr/bin/env node
import { createRequire } from "node:module";
import { Command, CommanderError } from "commander";
import * as prompts from "@clack/prompts";
import pc from "picocolors";
import { createGitRescue, type Kind, type RecoveryPlan } from "@gitrescue/core";
import { inspect } from "node:util";
const args = process.argv.slice(2);
const json = args.includes("--json");
const tty = process.stdin.isTTY && process.stdout.isTTY && !json;
const color = pc.createColors(
  !args.includes("--no-color") && pc.isColorSupported && !json,
);
function print(value: unknown) {
  console.log(
    json
      ? JSON.stringify(value)
      : inspect(value, {
          depth: null,
          colors: color.isColorSupported,
          maxArrayLength: null,
          maxStringLength: null,
          compact: false,
        }),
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
        name === "doctor" || name === "scan"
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
  .command("config")
  .description("Show effective settings")
  .action(() =>
    print({
      cwd: opts().cwd,
      deep: !!opts().deep,
      timeoutMs: 30000,
      telemetry: false,
      checkpoint: "commits only",
    }),
  );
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
  .description("Protect current commit only")
  .action(async () =>
    apply(sdk().checkpoint({ dryRun: true }) as RecoveryPlan),
  );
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
    print(s.findings);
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
    await apply(
      api.plan(
        target,
        options.branch,
        target === s.head ? "detached" : "commit",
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
