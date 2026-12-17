#!/usr/bin/env node
// workarounds.mjs — the workarounds of external defects, read from the tree,
// and which of their removal conditions hold.
//
//   node scripts/workarounds.mjs                   # every marker
//   node scripts/workarounds.mjs --pkg <name>      # the markers a bump of <name> may retire
//   node scripts/workarounds.mjs --fired           # the conditions that hold
//   node scripts/workarounds.mjs --fired --offline # without asking GitHub
//   node scripts/workarounds.mjs --fired --base <ref>
//                                                  # the conditions the tree makes true against <ref>
//   ... --md                                       # a Markdown list, for an issue or a comment
//
// A workaround of a defect in something outside the repository carries one
// comment line at its site: a comment leader (`//`, `#`, `*`, `/*`, `<!--`,
// `--`, `;`), then the word `workaround:` and one condition, and nothing else
// but a closing `*/` or `-->`. The prose reason stays beside it. Conditions:
//
//   pkg:<name>@<version>        every pnpm lockfile resolves <name> at <version> or later
//   pkg:cargo/<name>@<version>  the same, over the Cargo lockfiles
//   tool:pnpm@<version>         the `packageManager` pin reaches <version>
//   tool:node@<version>         the `.nvmrc` pin reaches <version>
//   upstream:<owner>/<repo>#<N> that issue or pull request is closed
//   revisit:<YYYY-MM-DD>        the date has come; for a condition nothing here observes
//
// A package that no lockfile resolves any more satisfies its `pkg:` condition:
// what the workaround stood in for has left the tree.
//
// The list is derived: the markers are found by `git grep` over the tracked
// files, Markdown left out, so a workaround is listed where it lives and
// nowhere else. A fired condition is a report, never a failure — a release,
// an upstream issue or a date turns it true, and the outside world must not
// turn a run red — so the program exits 0 on any finding and 2 on a usage
// error. `scripts/tests/workarounds.test.mjs` holds the form of every marker
// of the repository; `.github/workflows/workarounds.yml` runs the report.

import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { withoutGitEnv } from "./git-env.mjs";

const ROOT = join(fileURLToPath(new URL(".", import.meta.url)), "..");

const LEADER = String.raw`(?:\/\/|#|\*|\/\*|<!--|--|;)`;
const MARKER = new RegExp(String.raw`^\s*${LEADER}\s*workaround:(.*)$`, "u");
const ONE_CONDITION = /^\s+(\S+)\s*(?:\*\/|-->)?\s*$/u;

const VERSION = String.raw`\d+\.\d+\.\d+(?:-[\w.]+)?`;
const NAME = String.raw`(?:@[\w.-]+\/)?[\w.-]+`;
const PKG = new RegExp(String.raw`^(?:(cargo)\/)?(${NAME})@(${VERSION})$`, "u");
const TOOL = new RegExp(String.raw`^(pnpm|node)@(${VERSION})$`, "u");
const UPSTREAM = /^([\w.-]+)\/([\w.-]+)#([1-9]\d*)$/u;
const DATE = /^(\d{4})-(\d{2})-(\d{2})$/u;

/**
 * A condition from its text, or `{ error }`.
 * @returns {{ kind: string, text: string, [key: string]: unknown } | { error: string }}
 */
export function parseCondition(text) {
  const colon = text.indexOf(":");
  const kind = text.slice(0, colon);
  const arg = text.slice(colon + 1);
  if (kind === "pkg") {
    const m = PKG.exec(arg);
    if (!m) return { error: `\`pkg:\` takes <name>@<x.y.z>: ${text}` };
    return {
      kind,
      text,
      ecosystem: m[1] ?? "npm",
      name: m[2],
      version: m[3],
    };
  }
  if (kind === "tool") {
    const m = TOOL.exec(arg);
    if (!m) return { error: `\`tool:\` takes pnpm|node@<x.y.z>: ${text}` };
    return { kind, text, name: m[1], version: m[2] };
  }
  if (kind === "upstream") {
    const m = UPSTREAM.exec(arg);
    if (!m) return { error: `\`upstream:\` takes <owner>/<repo>#<N>: ${text}` };
    return { kind, text, owner: m[1], repo: m[2], number: Number(m[3]) };
  }
  if (kind === "revisit") {
    const m = DATE.exec(arg);
    const date = m && new Date(`${arg}T00:00:00Z`);
    if (!date || date.toISOString().slice(0, 10) !== arg) {
      return { error: `\`revisit:\` takes a date, YYYY-MM-DD: ${text}` };
    }
    return { kind, text, date: arg };
  }
  return {
    error: `a condition is pkg:, tool:, upstream: or revisit: — ${text}`,
  };
}

/**
 * The marker a line carries: `null` for a line that is not one, else the
 * condition or `{ error }`.
 */
export function parseMarker(line) {
  const marker = MARKER.exec(line);
  if (!marker) return null;
  const one = ONE_CONDITION.exec(marker[1]);
  if (!one) return { error: "`workaround:` takes one condition and no prose" };
  return parseCondition(one[1]);
}

/** `a` against `b`, two `x.y.z[-pre]` versions: negative, zero or positive. */
export function compareVersions(a, b) {
  const [coreA, preA] = splitVersion(a);
  const [coreB, preB] = splitVersion(b);
  for (let i = 0; i < 3; i++) {
    if (coreA[i] !== coreB[i]) return coreA[i] - coreB[i];
  }
  if (preA === preB) return 0;
  if (preA === undefined) return 1;
  if (preB === undefined) return -1;
  const idsA = preA.split(".");
  const idsB = preB.split(".");
  for (let i = 0; i < Math.min(idsA.length, idsB.length); i++) {
    const order = compareIdentifiers(idsA[i], idsB[i]);
    if (order !== 0) return order;
  }
  return idsA.length - idsB.length;
}

function splitVersion(version) {
  const [core, pre] = version.split("+")[0].split(/-(.*)/su);
  return [core.split(".").map(Number), pre];
}

function compareIdentifiers(a, b) {
  const numericA = /^\d+$/u.test(a);
  const numericB = /^\d+$/u.test(b);
  if (numericA && numericB) return Number(a) - Number(b);
  if (numericA !== numericB) return numericA ? -1 : 1;
  return a < b ? -1 : a > b ? 1 : 0;
}

const SEMVER = new RegExp(String.raw`^${VERSION}$`, "u");
const LOCK_KEY = /^ {2}'?((?:@[^@/'\s]+\/)?[^@/'\s]+)@([^'\s(:]+)/u;

/** The versions a pnpm lockfile resolves, by package: its `packages:` keys. */
export function lockfileVersions(text) {
  const versions = new Map();
  let inPackages = false;
  for (const line of text.split("\n")) {
    if (/^\S/u.test(line)) inPackages = line.startsWith("packages:");
    const key = inPackages && LOCK_KEY.exec(line);
    if (key && SEMVER.test(key[2])) add(versions, key[1], key[2]);
  }
  return versions;
}

/** The versions a Cargo lockfile resolves, by crate. */
export function cargoVersions(text) {
  const versions = new Map();
  for (const block of text.split("[[package]]")) {
    const name = /^name = "([^"]+)"$/mu.exec(block);
    const version = /^version = "([^"]+)"$/mu.exec(block);
    if (name && version && SEMVER.test(version[1])) {
      add(versions, name[1], version[1]);
    }
  }
  return versions;
}

function add(map, name, version) {
  if (!map.has(name)) map.set(name, new Set());
  map.get(name).add(version);
}

function git(args, cwd) {
  return execFileSync("git", args, {
    cwd,
    encoding: "utf8",
    env: withoutGitEnv(process.env),
    maxBuffer: 256 * 1024 * 1024,
    stdio: ["ignore", "pipe", "pipe"],
  });
}

/**
 * The tracked files of a tree — the working tree, or `ref` — as the reader
 * the conditions need: `read(path)`, `list(name)` and `grep()`.
 */
export function treeAt(root, ref) {
  return {
    read(path) {
      try {
        return ref === undefined
          ? readFileSync(join(root, path), "utf8")
          : git(["show", `${ref}:${path}`], root);
      } catch {
        return null;
      }
    },
    list(name) {
      const files =
        ref === undefined
          ? git(["ls-files", "-z"], root)
          : git(["ls-tree", "-r", "-z", "--name-only", ref], root);
      return files
        .split("\0")
        .filter((file) => file === name || file.endsWith(`/${name}`));
    },
    grep() {
      const args = ["grep", "-n", "-z", "-I", "-F", "workaround:"];
      if (ref !== undefined) args.push(ref);
      args.push("--", ".", ":!*.md");
      let out;
      try {
        out = git(args, root);
      } catch (error) {
        if (error.status === 1) return [];
        throw error;
      }
      const prefix = ref === undefined ? "" : `${ref}:`;
      return out
        .split("\n")
        .filter(Boolean)
        .map((record) => {
          const [file, line, text] = record.split("\0");
          return { file: file.slice(prefix.length), line: Number(line), text };
        });
    },
  };
}

/** Every marker of a tree, in file order: `{ file, line, condition }` or `{ file, line, error }`. */
export function collectMarkers(tree) {
  const markers = [];
  for (const { file, line, text } of tree.grep()) {
    const parsed = parseMarker(text);
    if (parsed === null) continue;
    markers.push(
      "error" in parsed
        ? { file, line, error: parsed.error }
        : { file, line, condition: parsed },
    );
  }
  return markers;
}

/** What a tree decides: the versions its lockfiles resolve and its pins. */
export function treeFacts(tree) {
  const npm = new Map();
  for (const file of tree.list("pnpm-lock.yaml")) {
    merge(npm, lockfileVersions(tree.read(file) ?? ""));
  }
  const cargo = new Map();
  for (const file of tree.list("Cargo.lock")) {
    merge(cargo, cargoVersions(tree.read(file) ?? ""));
  }
  const manager = /^pnpm@([^+]+)/u.exec(
    JSON.parse(tree.read("package.json") ?? "{}").packageManager ?? "",
  );
  const nvmrc = (tree.read(".nvmrc") ?? "").trim().replace(/^v/u, "");
  return {
    versions: { npm, cargo },
    pins: { pnpm: manager?.[1], node: nvmrc || undefined },
  };
}

function merge(into, from) {
  for (const [name, versions] of from) {
    for (const version of versions) add(into, name, version);
  }
}

/**
 * Whether a condition holds: `{ fired: true | false | null, reason }`, where
 * `null` is a condition this run could not ask about.
 */
export async function evaluate(condition, context) {
  if (condition.kind === "pkg") {
    const versions = [
      ...(context.facts.versions[condition.ecosystem].get(condition.name) ??
        []),
    ];
    if (versions.length === 0) {
      return { fired: true, reason: "no lockfile resolves it any more" };
    }
    const lowest = versions.sort(compareVersions)[0];
    return compareVersions(lowest, condition.version) >= 0
      ? { fired: true, reason: `every lockfile resolves ${lowest} or later` }
      : { fired: false, reason: `a lockfile resolves ${lowest}` };
  }
  if (condition.kind === "tool") {
    const pin = context.facts.pins[condition.name];
    if (pin === undefined) return { fired: null, reason: "no pin found" };
    return compareVersions(pin, condition.version) >= 0
      ? { fired: true, reason: `pinned at ${pin}` }
      : { fired: false, reason: `pinned at ${pin}` };
  }
  if (condition.kind === "upstream") {
    if (context.offline) return { fired: null, reason: "not asked, offline" };
    try {
      const { state, stateReason } = await context.upstream(condition);
      if (state !== "closed") return { fired: false, reason: state };
      return {
        fired: true,
        reason: stateReason ? `closed (${stateReason})` : "closed",
      };
    } catch (error) {
      return { fired: null, reason: `not answered: ${error.message}` };
    }
  }
  if (context.today === undefined) return { fired: null, reason: "no date" };
  return context.today >= condition.date
    ? { fired: true, reason: `${condition.date} has come` }
    : { fired: false, reason: `not before ${condition.date}` };
}

/** The state of an upstream issue or pull request, from GitHub's API. */
async function githubState({ owner, repo, number }) {
  const token = process.env.GITHUB_TOKEN ?? process.env.GH_TOKEN;
  const response = await fetch(
    `https://api.github.com/repos/${owner}/${repo}/issues/${number}`,
    {
      headers: {
        accept: "application/vnd.github+json",
        "user-agent": "workarounds-report",
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      signal: AbortSignal.timeout(15_000),
    },
  );
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const body = await response.json();
  return { state: body.state, stateReason: body.state_reason };
}

/** The markers whose condition holds, each with its `verdict`. */
export async function firedMarkers(markers, context) {
  const out = [];
  for (const marker of markers) {
    if (!marker.condition) continue;
    const verdict = await evaluate(marker.condition, context);
    if (verdict.fired !== false) out.push({ ...marker, verdict });
  }
  return out;
}

/**
 * The markers of `head` whose condition holds there and not in `base`: what a
 * change of the tree makes true. Neither side asks GitHub or is given a date,
 * so an `upstream:` or `revisit:` condition, which no change moves, stays
 * unanswered on both and is never reported.
 */
export async function firedByChange(head, base) {
  const key = (m) => `${m.file}\0${m.condition.text}`;
  const holds = async ({ markers, facts }) =>
    (await firedMarkers(markers, { facts, offline: true })).filter(
      (m) => m.verdict.fired,
    );
  const before = new Set((await holds(base)).map(key));
  return (await holds(head)).filter((m) => !before.has(key(m)));
}

/**
 * The markers a bump of `name` may retire: a `pkg:` or `tool:` condition on
 * that name, and an `upstream:` issue of a repository of that name.
 */
export function markersFor(markers, name) {
  const bare = name.replace(/^@[^/]+\//u, "");
  return markers.filter(({ condition }) => {
    if (!condition) return false;
    if (condition.kind === "upstream") return condition.repo === bare;
    return condition.name === name;
  });
}

function where(marker) {
  return `${marker.file}:${marker.line}`;
}

/** One line per marker; a verdict, if the marker carries one, after a dash. */
export function renderText(markers) {
  return markers
    .map((marker) => {
      if (marker.error) return `${where(marker)}  malformed: ${marker.error}`;
      const verdict = marker.verdict ? ` — ${marker.verdict.reason}` : "";
      return `${where(marker)}  ${marker.condition.text}${verdict}`;
    })
    .join("\n");
}

/** A Markdown list of fired markers; an unanswered one says so. */
export function renderMarkdown(markers) {
  return markers
    .map((marker) => {
      const unknown = marker.verdict.fired === null ? " (not checked)" : "";
      return `- \`${where(marker)}\` — \`${marker.condition.text}\`: ${marker.verdict.reason}${unknown}`;
    })
    .join("\n");
}

const USAGE =
  "usage: workarounds.mjs [--pkg <name>] [--fired [--offline] [--base <ref>]] [--md]";

/** The program; returns its exit code. */
export async function main(
  argv,
  { root = ROOT, out = console.log, err = console.error } = {},
) {
  const options = { fired: false, offline: false, md: false };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--fired") options.fired = true;
    else if (arg === "--offline") options.offline = true;
    else if (arg === "--md") options.md = true;
    else if ((arg === "--pkg" || arg === "--base") && argv[i + 1]) {
      options[arg.slice(2)] = argv[++i];
    } else {
      err(USAGE);
      return 2;
    }
  }
  if (options.pkg && options.fired) {
    err(USAGE);
    return 2;
  }

  const tree = treeAt(root);
  const markers = collectMarkers(tree);
  const malformed = markers.filter((m) => m.error);
  if (malformed.length > 0) err(renderText(malformed));

  let shown;
  if (options.pkg) {
    shown = markersFor(markers, options.pkg);
  } else if (options.fired && options.base) {
    const base = treeAt(root, options.base);
    shown = await firedByChange(
      { markers, facts: treeFacts(tree) },
      { markers: collectMarkers(base), facts: treeFacts(base) },
    );
  } else if (options.fired) {
    shown = await firedMarkers(markers, {
      facts: treeFacts(tree),
      offline: options.offline,
      today: new Date().toISOString().slice(0, 10),
      upstream: githubState,
    });
  } else {
    shown = markers.filter((m) => m.condition);
  }

  if (shown.length > 0) {
    out(
      options.md && options.fired ? renderMarkdown(shown) : renderText(shown),
    );
  }
  return 0;
}

if (import.meta.main) {
  process.exitCode = await main(process.argv.slice(2));
}
