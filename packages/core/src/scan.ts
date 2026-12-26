import { run, Repo, RescueError } from "./git.js";
export interface Filter {
  ref?: string;
  since?: string;
  until?: string;
  commit?: string;
  operation?: string;
}
export function timeline(r: Repo, f: Filter = {}) {
  const date = (s: string | undefined, d: number) => {
    if (!s) return d;
    const n = Date.parse(s);
    if (!Number.isFinite(n)) throw new RescueError("Use ISO dates");
    return n;
  };
  const start = date(f.since, -Infinity),
    end = date(f.until, Infinity);
  if (!r.head() && !r.git("for-each-ref", "--count=1")) return [];
  return r
    .git("log", "-g", "--all", "--date=raw", "--format=%H%x00%gD%x00%gs", "--")
    .split("\n")
    .flatMap((line) => {
      const [commit, selector, message] = line.split("\0");
      const m = selector?.match(/^(.+)@\{(\d+) [+-]\d{4}\}$/);
      if (!m || message === undefined) return [];
      const ref = m[1],
        time = Number(m[2]) * 1000;
      if (!Number.isFinite(new Date(time).valueOf())) return [];
      const operation =
        ref === "refs/stash"
          ? "stash"
          : message.split(/[: (]/)[0].toLowerCase();
      return time >= start &&
        time <= end &&
        (!f.ref || [ref, ref.replace(/^refs\/heads\//, "")].includes(f.ref)) &&
        commit.startsWith(f.commit || "") &&
        (!f.operation || operation === f.operation)
        ? [
            {
              commit,
              ref,
              operation,
              message,
              date: new Date(time).toISOString(),
            },
          ]
        : [];
    })
    .reverse()
    .sort((a, b) => a.date.localeCompare(b.date));
}
export function discover(r: Repo, deep = false) {
  const events = timeline(r);
  const logged = new Set(events.map((e) => e.commit));
  const candidates = new Set(
    r.git("rev-list", "--reflog", "--not", "--all").split("\n").filter(Boolean),
  );
  if (deep)
    for (const line of r
      .git("fsck", "--no-reflogs", "--unreachable", "--no-progress")
      .split("\n")) {
      const m = line.match(/^unreachable commit ([a-f0-9]+)$/);
      if (m) candidates.add(m[1]);
    }
  // Both traversals exclude all live refs, so no branch contains these commits.
  const ids = [...candidates];
  if (ids.some((id) => !/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(id)))
    throw new RescueError("Unexpected commit list");
  if (!ids.length) return [];
  const rows = run(
    r.root,
    [
      "log",
      "--no-walk=unsorted",
      "--stdin",
      "--format=%H%x00%s%x00%an%x00%aI%x00%P",
    ],
    ids.join("\n") + "\n",
  ).split("\n");
  const commits = rows.map((line) => {
    const [commit, subject, author, date, p] = line.split("\0");
    const parents = p ? p.split(" ") : [];
    return {
      commit,
      subject,
      author,
      date,
      parents,
      source: logged.has(commit)
        ? "reflog"
        : deep
          ? "fsck or reflog ancestry"
          : "reflog ancestry",
      branches: [] as string[],
      stash: parents.length >= 2 && /^(WIP on |On )/.test(subject),
      action: "Create a new branch after review",
    };
  });
  const ancestors = new Set(commits.flatMap((c) => c.parents));
  const byId = new Map(commits.map((c) => [c.commit, c]));
  return commits.map((c) => {
    const index = byId.get(c.parents[1]);
    const stash =
      c.stash ||
      !!(
        index &&
        index.parents.length === 1 &&
        index.parents[0] === c.parents[0] &&
        index.subject.startsWith("index on ")
      );
    return { ...c, stash, tip: !ancestors.has(c.commit) };
  });
}
export function changes(status: string) {
  const paths = status.split("\0"),
    types = new Set<string>();
  for (let i = 0; i < paths.length; i++) {
    const xy = paths[i].slice(0, 2);
    if (!xy) continue;
    if (/[RC]/.test(xy)) i++;
    if (xy === "??") types.add("untracked");
    else if (/U|AA|DD/.test(xy)) types.add("unmerged");
    else {
      if (xy[0] !== " ") types.add("staged");
      if (xy[1] !== " ") types.add("unstaged");
    }
  }
  return [...types];
}
export function scan(r: Repo, deep = false) {
  const head = r.head(),
    ref = r.symbol();
  const finding = (
    type: string,
    summary: string,
    evidence: string,
    actions: string[],
    severity = "info",
    confidence = "high",
    commit = head,
  ) => ({
    id: type + "-" + commit,
    type,
    summary,
    evidence,
    actions,
    severity,
    confidence,
    commit,
    ref,
  });
  const findings = [];
  if (!head)
    findings.push(
      finding("unborn", "No commits on current branch", ref, [
        "Make an initial commit",
      ]),
    );
  else if (!ref)
    findings.push(
      finding(
        "detached",
        "Detached HEAD",
        head,
        ["Create a branch at HEAD"],
        "warning",
      ),
    );
  for (const type of changes(r.status()))
    findings.push(
      finding(
        type,
        type + " paths present",
        "Git porcelain status",
        ["Inspect git status"],
        type === "unmerged" ? "warning" : "info",
      ),
    );
  for (const marker of r.operations())
    findings.push(
      finding(
        marker,
        "Possible interrupted operation",
        marker,
        [
          "Inspect git status and back up files before continuing or aborting manually",
        ],
        "warning",
      ),
    );
  const candidates = discover(r, deep);
  for (const c of candidates)
    findings.push(
      finding(
        c.stash ? "stash" : c.tip ? "branch" : "lost",
        c.stash
          ? "Possible dropped stash"
          : c.tip
            ? "Unreachable tip, possibly a deleted branch"
            : "Unreachable commit",
        c.source,
        [c.action],
        "warning",
        "medium",
        c.commit,
      ),
    );
  return {
    root: r.root,
    head,
    ref,
    findings,
    candidates,
    recent: timeline(r).slice(-10),
  };
}
