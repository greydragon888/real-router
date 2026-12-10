#!/usr/bin/env node
// Queue gate for task work: a task does not start while its blocker is open,
// and does not start beside related work in progress unless the owner allows it.
//
//   node .claude/prompts/work-gate.mjs --hook          PreToolUse hook; stdin is the hook JSON
//   node .claude/prompts/work-gate.mjs --issue <N>     a run that opens no task worktree
//   node .claude/prompts/work-gate.mjs --release <wt>  after the fetch, before the rebase of a task branch
//
// The hook gates `git worktree add` of a branch `<N>-<slug>` and `EnterWorktree`
// with a `name` of that form. Work in progress is a worktree of another open
// task with changes against origin/master, and an open pull request that is
// not Dependabot's. Related means a package or shared dir in common, or one of
// the two issues citing the other. `--release` compares files instead.
//
// Exit codes of --issue and --release: 0 clear, 2 open blocker, 3 related work
// or landed commits for the run to look at, 1 the gate could not check.
// The hook always exits 0 and answers with JSON: deny on an open blocker, ask
// (the owner decides in the permission prompt) on related work or on an error.
import { execFileSync } from "node:child_process";
import { existsSync, lstatSync, readdirSync, readFileSync, readlinkSync } from "node:fs";
import { basename, dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const OWNER = "greydragon888";
const NAME = "real-router";

function run(cmd, args) {
  return execFileSync(cmd, args, {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    timeout: 30_000,
    maxBuffer: 64 << 20,
  });
}
const git = (...args) => run("git", args);
const lines = (s) => s.split("\n").filter(Boolean);
const plural = (n, [one, few, many]) =>
  `${n} ${n % 10 === 1 && n % 100 !== 11 ? one : [2, 3, 4].includes(n % 10) && ![12, 13, 14].includes(n % 100) ? few : many}`;
const FILES = ["файл", "файла", "файлов"];
const COMMITS = ["коммит", "коммита", "коммитов"];

// ---------- areas: packages and shared dirs ----------

const PKG_DIRS = readdirSync(join(REPO, "packages")).filter((d) =>
  existsSync(join(REPO, "packages", d, "package.json")),
);
const SHARED_CONSUMERS = {};
for (const d of PKG_DIRS) {
  const src = join(REPO, "packages", d, "src");
  if (!existsSync(src)) continue;
  for (const e of readdirSync(src)) {
    const p = join(src, e);
    if (!lstatSync(p).isSymbolicLink()) continue;
    const rel = relative(join(REPO, "shared"), resolve(dirname(p), readlinkSync(p)));
    if (/^[^./][^/]*$/.test(rel)) (SHARED_CONSUMERS[rel] ??= []).push(d);
  }
}
const ADAPTERS = ["angular", "preact", "react", "solid", "svelte", "vue"].filter((d) => PKG_DIRS.includes(d));
const PLUGINS = PKG_DIRS.filter((d) => d.endsWith("-plugin"));
const sharedArea = (dir) => ["shared/" + dir, ...(SHARED_CONSUMERS[dir] ?? [])];
const TOKEN_AREAS = {
  engine: ["core"],
  ink: ["react"],
  "dom-utils": sharedArea("dom-utils"),
  "browser-env": sharedArea("browser-env"),
  ssr: sharedArea("ssr"),
};
const LABEL_AREAS = {
  "area: core": ["core"],
  "area: react": ["react"],
  "area:solid": ["solid"],
  vue: ["vue"],
  angular: ["angular"],
};
const BROAD = { plugins: PLUGINS, adapters: ADAPTERS, "area: plugins": PLUGINS, "area:adapters": ADAPTERS };

function areasOfFile(f) {
  let m = f.match(/^packages\/([^/]+)\//);
  if (m) return [m[1]];
  m = f.match(/^shared\/([^/]+)\//);
  return m ? sharedArea(m[1]) : [];
}

function areasOfIssue(issue) {
  const areas = new Set();
  const broad = new Set();
  const head = issue.title.match(/^\s*((?:\[[^\]]+\]\s*)+)/)?.[1] ?? "";
  const tokens = [...head.matchAll(/\[([^\]]+)\]/g)].flatMap((m) => [m[1].trim(), ...m[1].split(/[/,]\s*/)]);
  for (const t of tokens) {
    if (PKG_DIRS.includes(t)) areas.add(t);
    for (const a of TOKEN_AREAS[t] ?? []) areas.add(a);
    for (const a of BROAD[t] ?? []) broad.add(a);
  }
  for (const l of issue.labels) {
    for (const a of LABEL_AREAS[l] ?? []) areas.add(a);
    for (const a of BROAD[l] ?? []) broad.add(a);
  }
  const paths = [...new Set([...issue.body.matchAll(/((?:packages|shared)\/[\w.-]+\/[\w./-]*[\w-])/g)].map((m) => m[1]))];
  for (const p of paths) for (const a of areasOfFile(p)) areas.add(a);
  if (!areas.size) for (const a of broad) areas.add(a);
  return { areas, paths };
}

// ---------- GitHub ----------

function issuesByNumber(nums) {
  const uniq = [...new Set(nums)].filter(Number.isInteger);
  if (!uniq.length) return {};
  const fields =
    "number state title body createdAt labels(first:30){nodes{name}} blockedBy(first:30){nodes{number state title}}";
  const q = `query{repository(owner:"${OWNER}",name:"${NAME}"){${uniq.map((n) => `i${n}: issue(number:${n}){${fields}}`).join(" ")}}}`;
  let raw;
  try {
    raw = run("gh", ["api", "graphql", "-f", `query=${q}`]);
  } catch (e) {
    raw = e.stdout; // a number that is a pull request comes back null beside an error
    if (!raw?.includes('"data"')) throw e;
  }
  const repo = JSON.parse(raw).data.repository;
  const out = {};
  for (const n of uniq) {
    const i = repo[`i${n}`];
    if (i) out[n] = { ...i, body: i.body ?? "", labels: i.labels.nodes.map((l) => l.name), blockedBy: i.blockedBy.nodes };
  }
  return out;
}

function openPullRequests() {
  const prs = JSON.parse(
    run("gh", [
      "pr", "list", "--repo", `${OWNER}/${NAME}`, "--state", "open", "--limit", "100",
      "--json", "number,headRefName,author,files,closingIssuesReferences",
    ]),
  );
  return prs
    .filter((p) => p.author?.login !== "app/dependabot" && !p.headRefName.startsWith("dependabot/"))
    .map((p) => ({
      kind: `PR #${p.number}`,
      issues: p.closingIssuesReferences.length
        ? p.closingIssuesReferences.map((r) => r.number)
        : [Number(p.headRefName.match(/^(\d+)-/)?.[1])].filter(Boolean),
      files: p.files.map((f) => f.path),
    }));
}

// ---------- local work ----------

function taskWorktrees() {
  const out = [];
  let cur = null;
  for (const line of lines(git("-C", REPO, "worktree", "list", "--porcelain"))) {
    if (line.startsWith("worktree ")) out.push((cur = { path: line.slice(9) }));
    else if (line.startsWith("branch ")) cur.branch = line.slice(7).replace(/^refs\/heads\//, "");
  }
  return out.slice(1).flatMap((w) => {
    const n = Number((w.branch ?? basename(w.path)).match(/^(\d+)-/)?.[1]);
    if (!n || !existsSync(w.path)) return [];
    return [{ kind: `worktree ${relative(REPO, w.path)}`, path: w.path, issues: [n], files: changedFiles(w.path) }];
  });
}

function changedFiles(wt) {
  const files = new Set(lines(git("-C", wt, "diff", "--name-only", "origin/master...HEAD")));
  for (const l of lines(git("-C", wt, "status", "--porcelain", "--untracked-files=all"))) {
    files.add(l.slice(3).split(" -> ").pop());
  }
  return [...files];
}

const cites = (issue, n) => issue && new RegExp(`#${n}(?!\\d)`).test(`${issue.title}\n${issue.body}`);

function freshness(issue, paths, areas) {
  const named = paths.filter((p) => existsSync(join(REPO, p)));
  const scope = named.length
    ? named
    : [...areas].map((a) => (a.startsWith("shared/") ? a : `packages/${a}/src`)).filter((p) => existsSync(join(REPO, p)));
  if (!scope.length) return [];
  return lines(git("-C", REPO, "log", "--oneline", "--no-merges", `--since=${issue.createdAt}`, "origin/master", "--", ...scope));
}

// ---------- the gate ----------

function gate(n) {
  const work = [...taskWorktrees(), ...openPullRequests()].filter(
    (w) => !w.issues.includes(n) && (w.files.length || w.kind.startsWith("worktree")),
  );
  const info = issuesByNumber([n, ...work.flatMap((w) => w.issues)]);
  const issue = info[n];
  if (!issue) return { n, verdict: "error", error: `задачи #${n} нет в ${OWNER}/${NAME}` };
  const { areas, paths } = areasOfIssue(issue);
  const blockers = issue.blockedBy.filter((b) => b.state === "OPEN");
  const related = [];
  const stale = [];
  for (const w of work) {
    const others = w.issues.map((m) => info[m]);
    if (w.kind.startsWith("worktree") && others.every((o) => o?.state === "CLOSED")) {
      stale.push(w);
      continue;
    }
    // a worktree without changes yet still holds its task: the task's own areas count
    const wAreas = new Set([
      ...w.files.flatMap(areasOfFile),
      ...others.filter(Boolean).flatMap((o) => [...areasOfIssue(o).areas]),
    ]);
    const common = [...areas].filter((a) => wAreas.has(a));
    const cited = w.issues.filter((m) => cites(issue, m) || cites(info[m], n));
    if (common.length || cited.length) related.push({ ...w, common, cited, areas: [...wAreas] });
  }
  const fresh = freshness(issue, paths, areas);
  const verdict = blockers.length ? "blocked" : related.length ? "related" : "clear";
  return { n, issue, areas: [...areas], blockers, related, stale, fresh, verdict };
}

function describeWork(w) {
  const why = [w.common.length && `общее: ${w.common.join(", ")}`, w.cited.length && "ссылка между задачами"]
    .filter(Boolean)
    .join("; ");
  return `#${w.issues.join(", #")} — ${w.kind}, ${plural(w.files.length, FILES)} (${why})`;
}

function report(g) {
  const out = [`work-gate #${g.n} «${g.issue.title}» — области: ${g.areas.join(", ") || "не определены"}`];
  out.push(
    g.blockers.length
      ? `  открытые блокеры: ${g.blockers.map((b) => `#${b.number} «${b.title}»`).join("; ")}`
      : "  открытых блокеров нет",
  );
  out.push(...(g.related.length ? g.related.map((w) => `  в работе: ${describeWork(w)}`) : ["  родственной работы в процессе нет"]));
  for (const w of g.stale) out.push(`  worktree закрытой задачи #${w.issues.join(", #")} (${relative(REPO, w.path)}) в очереди не участвует`);
  if (g.fresh.length) {
    out.push(`  с заведения задачи (${g.issue.createdAt.slice(0, 10)}) в её файлах ${plural(g.fresh.length, COMMITS)} — перепроверь постановку на HEAD:`);
    out.push(...g.fresh.slice(0, 12).map((l) => `    ${l}`));
  }
  return out.join("\n");
}

const WAIT_HOWTO = (n, ms) =>
  `Отказ владельца — ${ms.map((m) => `gh issue edit ${n} --add-blocked-by ${m}`).join("; ")}, и прогон кончается: задача ждёт в очереди (is:blocked). Разрешение — строка в отчёте «параллельно с #${ms.join(", #")} — по слову владельца».`;

// ---------- modes ----------

function tokenize(s) {
  return [...s.matchAll(/"([^"]*)"|'([^']*)'|(\S+)/g)].map((m) => m[1] ?? m[2] ?? m[3]);
}

function worktreeTasks(command, cwd) {
  const found = [];
  for (const seg of command.split(/&&|\|\||[;|\n]/)) {
    const t = tokenize(seg);
    let i = t.findIndex((x) => x === "git" || x.endsWith("/git"));
    if (i < 0) continue;
    let dir = cwd;
    for (i += 1; i < t.length && t[i].startsWith("-"); i += 1) {
      if (t[i] === "-C") dir = resolve(dir, t[++i]);
      else if (t[i] === "-c") i += 1;
    }
    if (t[i] !== "worktree" || t[i + 1] !== "add") continue;
    let branch = null;
    let detach = false;
    const pos = [];
    for (let j = i + 2; j < t.length; j += 1) {
      if (t[j] === "-b" || t[j] === "-B") branch = t[++j];
      else if (t[j] === "-d" || t[j] === "--detach") detach = true;
      else if (t[j] === "--reason") j += 1;
      else if (!t[j].startsWith("-")) pos.push(t[j]);
    }
    if (detach || !pos[0]) continue;
    const name = branch ?? (pos[1] ? (/^\d+-/.test(pos[1]) ? pos[1] : null) : basename(pos[0]));
    const n = Number(name?.match(/^(\d+)-/)?.[1]);
    if (n) found.push({ n, dir });
  }
  return found;
}

function inThisRepo(dir) {
  try {
    const common = (d) => git("-C", d, "rev-parse", "--path-format=absolute", "--git-common-dir").trim();
    return common(dir) === common(REPO);
  } catch {
    return false;
  }
}

function hookAnswer(decision, reason, context) {
  const out = { hookEventName: "PreToolUse" };
  if (decision) Object.assign(out, { permissionDecision: decision, permissionDecisionReason: reason });
  if (context) out.additionalContext = context;
  process.stdout.write(JSON.stringify({ hookSpecificOutput: out }));
}

function hook() {
  let tasks;
  try {
    const input = JSON.parse(readFileSync(0, "utf8"));
    const cwd = input.cwd ?? process.cwd();
    if (input.tool_name === "EnterWorktree") {
      const n = Number(input.tool_input?.name?.match(/^(\d+)-/)?.[1]);
      tasks = n ? [{ n, dir: cwd }] : [];
    } else {
      tasks = worktreeTasks(input.tool_input?.command ?? "", cwd);
    }
    tasks = tasks.filter((t) => inThisRepo(existsSync(t.dir) ? t.dir : cwd));
  } catch {
    return; // not a task worktree we can read: no decision
  }
  if (!tasks.length) return;
  const n = tasks[0].n;
  let g;
  try {
    g = gate(n);
  } catch (e) {
    g = { n, verdict: "error", error: String(e.stderr || e.message).trim().split("\n")[0] };
  }
  if (g.verdict === "error") {
    return hookAnswer(
      "ask",
      `Очередь задач: не смог проверить #${n} (${g.error}). Создать worktree без проверки?`,
      `work-gate не проверил очередь #${n}: ${g.error}. Проверь сам: node ${relative(REPO, fileURLToPath(import.meta.url))} --issue ${n}.`,
    );
  }
  const text = report(g);
  if (g.verdict === "blocked") {
    return hookAnswer(
      "deny",
      `${text}\nЗадачу не начинают, пока блокер открыт; снять связь может только владелец.`,
    );
  }
  if (g.verdict === "related") {
    const ms = [...new Set(g.related.flatMap((w) => w.issues))];
    return hookAnswer(
      "ask",
      `Очередь задач: #${n} пересекается с работой в процессе — ${g.related.map(describeWork).join("; ")}. Разрешить параллельно? «Нет» — #${n} встанет за #${ms.join(", #")}.`,
      `${text}\n${WAIT_HOWTO(n, ms)}`,
    );
  }
  if (g.fresh.length || g.stale.length) hookAnswer(null, null, text);
}

function cli(argv) {
  const mode = argv[0];
  if (mode === "--hook") return hook();
  if (mode === "--issue") {
    const n = Number(String(argv[1] ?? "").replace(/^#/, ""));
    if (!n) throw new Error("usage: --issue <N>");
    const g = gate(n);
    if (g.verdict === "error") {
      console.log(`work-gate: ${g.error}`);
      return 1;
    }
    console.log(report(g));
    if (g.verdict === "related") console.log(WAIT_HOWTO(n, [...new Set(g.related.flatMap((w) => w.issues))]));
    console.log(`verdict: ${g.verdict}`);
    return { clear: 0, blocked: 2, related: 3 }[g.verdict];
  }
  if (mode === "--release") {
    const wt = resolve(argv[1] ?? process.cwd());
    const branch = git("-C", wt, "branch", "--show-current").trim();
    const n = Number(branch.match(/^(\d+)-/)?.[1]);
    const mine = changedFiles(wt);
    const work = [...taskWorktrees(), ...openPullRequests()].filter(
      (w) => resolve(w.path ?? "/") !== wt && !(n && w.issues.includes(n)),
    );
    const states = issuesByNumber(work.flatMap((w) => w.issues));
    const overlap = work
      .filter((w) => !w.kind.startsWith("worktree") || w.issues.some((m) => states[m]?.state !== "CLOSED"))
      .map((w) => ({ ...w, shared: w.files.filter((f) => mine.includes(f)) }))
      .filter((w) => w.shared.length);
    const base = git("-C", wt, "merge-base", "origin/master", "HEAD").trim();
    const landed = mine.length ? lines(git("-C", wt, "log", "--oneline", "--no-merges", `${base}..origin/master`, "--", ...mine)) : [];
    console.log(`work-gate --release ${branch}: ${plural(mine.length, FILES)} в ветке`);
    for (const w of overlap) console.log(`  те же файлы в работе: #${w.issues.join(", #")} — ${w.kind}: ${w.shared.slice(0, 8).join(", ")}${w.shared.length > 8 ? " …" : ""}`);
    if (landed.length) {
      console.log(`  в master после базы ветки — ${plural(landed.length, COMMITS)} в её файлах:`);
      for (const l of landed.slice(0, 12)) console.log(`    ${l}`);
    }
    const verdict = overlap.length || landed.length ? "look" : "clear";
    console.log(`verdict: ${verdict}`);
    return verdict === "clear" ? 0 : 3;
  }
  throw new Error("usage: --hook | --issue <N> | --release <worktree>");
}

try {
  const code = cli(process.argv.slice(2));
  process.exitCode = typeof code === "number" ? code : 0;
} catch (e) {
  if (process.argv[2] === "--hook") process.exitCode = 0;
  else {
    console.error(`work-gate: ${String(e.stderr || e.message).trim()}`);
    process.exitCode = 1;
  }
}
