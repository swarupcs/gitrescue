import * as vscode from "vscode";
import { createGitRescue } from "@gitrescue/core";
export function activate(context: vscode.ExtensionContext) {
  const output = vscode.window.createOutputChannel("GitRescue");
  context.subscriptions.push(output);
  function show(data: unknown) {
    output.clear();
    output.appendLine(JSON.stringify(data, null, 2));
    output.show(true);
  }
  for (const command of ["scan", "timeline", "recover", "undo"]) {
    context.subscriptions.push(
      vscode.commands.registerCommand("gitrescue." + command, async () => {
        try {
          if (!vscode.workspace.isTrusted)
            throw Error("Trust this workspace before running GitRescue");
          const folders = vscode.workspace.workspaceFolders;
          if (!folders?.length) throw Error("Open a local Git repository");
          const folder =
            folders.length === 1
              ? folders[0]
              : await vscode.window.showWorkspaceFolderPick();
          if (!folder) return;
          if (folder.uri.scheme !== "file") throw Error("Use a local folder");
          const api = createGitRescue(folder.uri.fsPath);
          if (command === "scan")
            return show({ ...api.scan(), guidance: api.guide() });
          if (command === "timeline") return show(api.timeline());
          if (command === "undo") {
            const entries = api
              .history()
              .filter((e) => e.branch && e.status === "complete");
            if (!entries.length) throw Error("No branch recoveries available");
            const choice = await vscode.window.showQuickPick(
              entries.map((e) => ({
                label: e.branch,
                description: e.date,
                id: e.id,
              })),
            );
            if (!choice) return;
            const preview = api.undo(choice.id, { dryRun: true });
            show(preview);
            if (
              (await vscode.window.showWarningMessage(
                "Remove " + choice.label + "? The checkpoint remains.",
                { modal: true, detail: JSON.stringify(preview) },
                "Remove",
              )) === "Remove"
            )
              show(api.undo(choice.id, { yes: true }));
            return;
          }
          const s = api.scan();
          const items = s.candidates.map((c) => ({
            label: c.commit.slice(0, 12),
            description: c.subject,
            hash: c.commit,
          }));
          if (!s.ref && s.head)
            items.unshift({
              label: "Detached HEAD",
              description: s.head,
              hash: s.head,
            });
          items.push({
            label: "Enter a full commit hash",
            description: "Use a reviewed commit from the timeline",
            hash: "",
          });
          const item = await vscode.window.showQuickPick(items);
          if (!item) return;
          const hash =
            item.hash ||
            (await vscode.window.showInputBox({ prompt: "Full commit hash" }));
          if (!hash) return;
          const branch = await vscode.window.showInputBox({
            prompt: "New branch name",
            value: "rescue/" + hash.slice(0, 10),
          });
          if (!branch) return;
          const plan = api.plan(hash, branch);
          show(plan);
          if (
            (await vscode.window.showWarningMessage(
              "Create " + branch + " without switching branches?",
              {
                modal: true,
                detail:
                  plan.effects + "\n" + plan.argv.join(" ") + "\n" + plan.stdin,
              },
              "Create",
            )) === "Create"
          )
            show(api.execute(plan, { yes: true }));
        } catch (error) {
          await vscode.window.showErrorMessage("GitRescue · " + String(error));
        }
      }),
    );
  }
}
