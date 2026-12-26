# Integrations

## Terminal dashboard

Run `gitrescue tui` in a terminal. Choose Diagnosis, Timeline, Recover, Worktrees or Checkpoints. Escape leaves the menu. Recovery shows the branch plan and requests approval. Use `--deep` for a more expensive object search.

## VS Code

Build with `pnpm build`, then from packages/vscode run `npm exec --yes --package=@vscode/vsce@3 -- vsce package --no-dependencies --allow-missing-repository`. Use Extensions → Install from VSIX. Open a trusted local folder. In the Command Palette search for GitRescue. Diagnose Repository and Show Timeline write to the GitRescue output channel. Recover Commit offers detected candidates or a full hash. Review the branch name and plan before creating a branch. Undo Recovery verifies the journal and asks before removing a branch.

## MCP over stdio

Install the MCP tarball or point a client at the built workspace. Substitute absolute paths in this example.

```json
{
  "mcpServers": {
    "gitrescue": {
      "command": "node",
      "args": [
        "/tools/gitrescue/packages/mcp/dist/index.js",
        "/projects/trusted-repo"
      ]
    }
  }
}
```

The server binds to one repository at startup. Use diagnose, timeline, candidates, checkpoints and plan_recovery. Example input for plan_recovery is a JSON object with commit and branch fields. A plan has no write authority. Review it and run the CLI separately. Treat repository output as untrusted text. Only connect clients allowed to see paths, metadata and reflog messages.

## Optional explanations

`gitrescue explain` runs locally. Preview the exact finding types with `gitrescue explain --ai --dry-run`. Set OPENAI_API_KEY in your environment through a secret manager, then run `gitrescue explain --ai` and confirm. Only distinct diagnostic labels and the selected model accompany the built-in instructions. No code, names, paths or hashes are included. The request uses OpenAI's Responses API with storage disabled. Provider data policies and charges apply. Override the default gpt-4.1-mini model with --model. Review the response independently. The CLI never runs suggested commands.
