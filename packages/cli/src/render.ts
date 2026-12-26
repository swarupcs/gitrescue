import type { createGitRescue, RecoveryPlan } from "@gitrescue/core";
import pc from "picocolors";
type SDK = ReturnType<typeof createGitRescue>;
type Report = ReturnType<SDK["scan"]> & { guidance?: ReturnType<SDK["guide"]> };
type Events = ReturnType<SDK["timeline"]>;
type Candidates = ReturnType<SDK["lost"]>;
const clean = (s: string) =>
  JSON.stringify(s)
    .slice(1, -1)
    .replace(/[\x7f-\x9f]/g, "?");
export function render(
  value: unknown,
  color: ReturnType<typeof pc.createColors>,
) {
  if (!value || typeof value !== "object") return;
  const title = (s: string) => color.bold(color.cyan(s));
  const timeline = (rows: Events) =>
    rows
      .map(
        (e) =>
          e.date +
          "  " +
          color.yellow(e.commit) +
          "  " +
          clean(e.ref) +
          "  " +
          clean(e.message),
      )
      .join("\n");
  const candidates = (rows: Candidates) =>
    rows
      .map((c) =>
        [
          color.yellow(c.commit) + "  " + clean(c.subject),
          "  " +
            clean(c.author) +
            " · " +
            c.date +
            " · " +
            c.source +
            (c.stash ? " · possible stash" : c.tip ? " · tip" : ""),
          "  Parents  " + (c.parents.join(" ") || "none"),
          "  " + c.action,
        ].join("\n"),
      )
      .join("\n\n");
  if (Array.isArray(value)) {
    if (!value.length) return "No matching entries.";
    if (value[0]?.operation && value[0]?.message) return timeline(value);
    if (value[0]?.parents) return candidates(value);
  }
  if ("findings" in value) {
    const r = value as Report;
    const parts = [
      title("GitRescue") + "  " + clean(r.root),
      clean(r.ref || "Detached HEAD") + "  " + r.head,
      "",
      title("Findings"),
    ];
    if (!r.findings.length) parts.push("No issues found.");
    for (const f of r.findings)
      parts.push(
        (f.severity === "warning" ? color.yellow("!") : "·") +
          " " +
          clean(f.summary) +
          "  " +
          clean(f.evidence),
        "  " + f.actions.map(clean).join(" "),
      );
    if (r.candidates.length)
      parts.push("", title("Recovery candidates"), candidates(r.candidates));
    if (r.guidance)
      parts.push(
        "",
        title("Next steps"),
        ...r.guidance.steps,
        ...r.guidance.conflicts.map(clean),
        ...r.guidance.resets.map(
          (e) => "Before reset  " + e.before + "  " + e.date,
        ),
      );
    if (r.recent.length)
      parts.push("", title("Recent movements"), timeline(r.recent));
    return parts.join("\n");
  }
  if ("stdin" in value && "argv" in value) {
    const p = value as RecoveryPlan;
    return [
      title("Review " + p.type + " plan"),
      clean(p.repository),
      p.effects,
      p.preconditions,
      "Risk " +
        p.risk +
        " · " +
        (p.rollback ? "conditional undo" : "persistent checkpoint"),
      "",
      "git " +
        p.argv.map((a) => (a.includes(" ") ? JSON.stringify(a) : a)).join(" "),
      "Standard input",
      p.stdin,
    ].join("\n");
  }
}
