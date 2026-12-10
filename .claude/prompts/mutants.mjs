#!/usr/bin/env node
// mutants.mjs — runs a battery of mutants against one test command.
//
//   node .claude/prompts/mutants.mjs <battery.json> [--out DIR] [--timeout S] -- <command…>
//   node .claude/prompts/mutants.mjs --restore DIR
//
// A battery is a JSON array of mutants: `{ "label", "file", "find", "replace" }`,
// or `{ "label", "edits": [{ "file", "find", "replace" }, …] }` for a mutant that
// changes several files. `file` is relative to the repository root, and `find`
// occurs in it exactly once. `"expect": "survived"` marks a mutant that must
// stay green (a comment-only edit, an equivalent form); the default is "killed".
//
// The command runs from the current directory, once without a mutant (the base,
// which must be green with at least one test), once per mutant, and once more at
// the end (the control, which must match the base). A vitest command gets
// `--fsModuleCache=false --coverage.enabled=false` appended. Each mutant is
// written to disk and restored from an in-memory copy, not from git; the tree's
// `git status` and file hashes must be the same after the battery as before it.
//
// Verdicts: KILLED — tests failed (`(suite)` when a file failed to load or
// collect, with its first error); SURVIVED — every test passed; ERROR — a
// timeout, a SyntaxError or a failed transform, or no result line. Only a
// verdict equal to the mutant's `expect` passes. Exit 0: every mutant met its
// expectation; 1: some did not; 2: the harness refused or failed (main checkout,
// an anchor that is not unique, a red base, a tree that changed).
//
// The table goes to stdout; each run's full output to DIR (default: a new
// directory under the OS temp dir). The table's header names HEAD and the blob
// (`git hash-object`) of each file the battery edits or the command names, by
// its real path: the log holds for a commit with the same blobs of those files.
// Run it from a linked worktree: it refuses the main checkout, which other
// sessions share.
import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  closeSync,
  readFileSync,
  realpathSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { isAbsolute, join, relative, resolve } from "node:path";

const restoreList = [];
let activeChild;

function git(...args) {
  const r = spawnSync("git", args, { encoding: "utf8" });
  if (r.status !== 0) fail(`git ${args.join(" ")}: ${r.stderr.trim()}`);
  return r.stdout.trim();
}

function restoreAll() {
  for (const { path, content } of restoreList) writeFileSync(path, content);
}

function killChild() {
  if (activeChild?.pid) {
    try {
      process.kill(-activeChild.pid, "SIGKILL");
    } catch {}
  }
}

function fail(message) {
  killChild();
  restoreAll();
  console.error(`mutants: ${message}`);
  process.exit(2);
}

for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) {
  process.on(signal, () => {
    killChild();
    restoreAll();
    process.exit(130);
  });
}

const argv = process.argv.slice(2);

if (argv[0] === "--restore") {
  const manifest = JSON.parse(
    readFileSync(join(argv[1], "backup", "manifest.json"), "utf8"),
  );
  for (const { file, backup } of manifest) copyFileSync(backup, file);
  console.log(`restored ${manifest.length} file(s) from ${argv[1]}`);
  process.exit(0);
}

const dash = argv.indexOf("--");
if (dash < 1 || dash === argv.length - 1) {
  fail("usage: mutants.mjs <battery.json> [--out DIR] [--timeout S] -- <command…>");
}
const own = argv.slice(0, dash);
let command = argv.slice(dash + 1);
const option = (name, fallback) => {
  const at = own.indexOf(name);
  return at === -1 ? fallback : own[at + 1];
};
const batteryPath = own[0];
const timeoutMs = Number(option("--timeout", "300")) * 1000;
const out = resolve(option("--out", "") || mkdtempSync(join(tmpdir(), "mutants-")));
mkdirSync(join(out, "backup"), { recursive: true });

// The main checkout is shared with other sessions: a mutant written there is
// read by their builds and tests.
const root = git("rev-parse", "--show-toplevel");
const gitDir = git("rev-parse", "--path-format=absolute", "--git-dir");
const commonDir = git("rev-parse", "--path-format=absolute", "--git-common-dir");
if (gitDir === commonDir) {
  fail(`${root} is the main checkout; run the battery from a linked worktree`);
}

if (command.some((a) => /(^|[/\\])vitest(\.m?js)?$/.test(a) || a === "vitest")) {
  for (const flag of ["--fsModuleCache=false", "--coverage.enabled=false"]) {
    if (!command.some((a) => a.startsWith(flag.split("=")[0]))) command.push(flag);
  }
}

const battery = JSON.parse(readFileSync(batteryPath, "utf8"));
if (!Array.isArray(battery) || battery.length === 0) fail("the battery is empty");
const labels = new Set();
const originals = new Map();
for (const mutant of battery) {
  if (!mutant.label || labels.has(mutant.label)) {
    fail(`a mutant needs a unique label: ${JSON.stringify(mutant.label)}`);
  }
  labels.add(mutant.label);
  mutant.expect ??= "killed";
  if (!["killed", "survived"].includes(mutant.expect)) {
    fail(`${mutant.label}: expect is "killed" or "survived"`);
  }
  mutant.edits ??= [{ file: mutant.file, find: mutant.find, replace: mutant.replace }];
  for (const edit of mutant.edits) {
    const path = isAbsolute(edit.file) ? edit.file : join(root, edit.file);
    if (!existsSync(path)) fail(`${mutant.label}: no file ${edit.file}`);
    if (!originals.has(path)) originals.set(path, readFileSync(path));
    const text = originals.get(path).toString("utf8");
    const count = text.split(edit.find).length - 1;
    if (count !== 1) {
      fail(`${mutant.label}: find occurs ${count} times in ${edit.file}, not once`);
    }
    if (edit.replace === edit.find) fail(`${mutant.label}: replace equals find`);
    edit.path = path;
  }
}

const manifest = [...originals.keys()].map((file, i) => {
  const backup = join(out, "backup", `${i}`);
  writeFileSync(backup, originals.get(file));
  return { file, backup };
});
writeFileSync(join(out, "backup", "manifest.json"), JSON.stringify(manifest, null, 2));

function fingerprint() {
  const status = git("status", "--porcelain=v1", "-uall");
  const hash = createHash("sha256").update(status);
  for (const line of status.split("\n").filter(Boolean)) {
    const file = join(root, line.slice(3).replace(/^.* -> /, ""));
    if (file.startsWith(out)) continue;
    if (existsSync(file)) {
      try {
        hash.update(readFileSync(file));
      } catch {}
    }
  }
  return hash.digest("hex");
}

const strip = (s) => s.replace(/\u001b\[[0-9;]*m/g, "");

function parse(text, timedOut) {
  const t = strip(text);
  const r = { failed: 0, passed: 0, total: 0, suites: 0, names: [], error: "" };
  const vitest = t.match(/^\s*Tests\s+(.*)$/m);
  const node = t.match(/^[#ℹ] tests (\d+)$/m);
  if (vitest) {
    r.failed = Number(vitest[1].match(/(\d+) failed/)?.[1] ?? 0);
    r.passed = Number(vitest[1].match(/(\d+) passed/)?.[1] ?? 0);
    r.total = Number(vitest[1].match(/\((\d+)\)/)?.[1] ?? 0);
    r.suites = Number(t.match(/Failed Suites (\d+)/)?.[1] ?? 0);
    r.names = [...t.matchAll(/^\s*FAIL\s+(.+)$/gm)].map((m) => m[1].trim());
  } else if (node) {
    r.total = Number(node[1]);
    r.passed = Number(t.match(/^[#ℹ] pass (\d+)$/m)?.[1] ?? 0);
    r.failed = Number(t.match(/^[#ℹ] fail (\d+)$/m)?.[1] ?? 0);
    r.names = [...t.matchAll(/^\s*(?:not ok \d+ - |✖ )(.+)$/gm)].map((m) => m[1].trim());
  }
  r.error =
    t.match(/^\s*((?:SyntaxError|TypeError|ReferenceError|Error|AssertionError)\b[^\n]*)$/m)?.[1] ??
    "";
  // A mutant that does not parse fails the file at load, which reads as a kill.
  const unparsed = /SyntaxError|Transform failed|Parse error|Unexpected token/.test(t);
  if (timedOut) return { ...r, verdict: "ERROR", detail: "timeout" };
  if (!vitest && !node) return { ...r, verdict: "ERROR", detail: "no result line" };
  if (unparsed && r.failed === 0 && r.suites > 0) {
    return { ...r, verdict: "ERROR", detail: `does not parse: ${r.error}` };
  }
  if (unparsed && node && r.passed === 0) {
    return { ...r, verdict: "ERROR", detail: `does not parse: ${r.error}` };
  }
  if (r.failed > 0) return { ...r, verdict: "KILLED", detail: r.names[0] ?? "" };
  if (r.suites > 0) return { ...r, verdict: "KILLED", detail: `(suite) ${r.error}` };
  if (r.passed > 0) return { ...r, verdict: "SURVIVED", detail: "" };
  return { ...r, verdict: "ERROR", detail: "no tests ran" };
}

function run(logName) {
  const logPath = join(out, logName);
  const fd = openSync(logPath, "w");
  return new Promise((done) => {
    const started = Date.now();
    const child = spawn(command[0], command.slice(1), {
      detached: true,
      stdio: ["ignore", fd, fd],
      env: { ...process.env, NO_COLOR: "1", FORCE_COLOR: "0" },
    });
    activeChild = child;
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      killChild();
    }, timeoutMs);
    child.on("exit", () => {
      clearTimeout(timer);
      activeChild = undefined;
      closeSync(fd);
      const seconds = Math.round((Date.now() - started) / 100) / 10;
      done({ ...parse(readFileSync(logPath, "utf8"), timedOut), seconds, logPath });
    });
  });
}

const before = fingerprint();
const top = realpathSync(root);
const named = command
  .filter((a) => !a.startsWith("-") && existsSync(a) && statSync(a).isFile())
  .map((a) => resolve(a));
const files = [...new Set([...originals.keys(), ...named].map((f) => realpathSync(f)))].filter(
  (f) => !relative(top, f).startsWith(".."),
);
const blobs = git("hash-object", "--", ...files).split("\n");
console.log(
  [
    `root ${root}`,
    `head ${git("rev-parse", "HEAD")}`,
    `command ${command.join(" ")}`,
    `logs ${out}`,
    ...files.map((f, i) => `blob ${blobs[i]} ${relative(top, f)}`),
  ].join("\n"),
);

const base = await run("00-base.log");
if (base.verdict !== "SURVIVED" || base.total === 0) {
  fail(`the base run is not green (${base.verdict} ${base.detail}); see ${base.logPath}`);
}

const rows = [];
for (const [i, mutant] of battery.entries()) {
  restoreList.length = 0;
  for (const edit of mutant.edits) {
    const current = readFileSync(edit.path);
    restoreList.push({ path: edit.path, content: originals.get(edit.path) });
    const text = current.toString("utf8");
    writeFileSync(edit.path, text.replace(edit.find, () => edit.replace));
  }
  for (const edit of mutant.edits) {
    if (readFileSync(edit.path).equals(originals.get(edit.path))) {
      fail(`${mutant.label}: the edit did not change ${edit.file}`);
    }
  }
  const slug = mutant.label.replace(/[^\w.-]+/g, "-").slice(0, 40);
  const result = await run(`${String(i + 1).padStart(2, "0")}-${slug}.log`);
  restoreAll();
  for (const edit of mutant.edits) {
    if (!readFileSync(edit.path).equals(originals.get(edit.path))) {
      fail(`${mutant.label}: ${edit.file} differs after the restore`);
    }
  }
  restoreList.length = 0;
  const ok =
    (mutant.expect === "killed" && result.verdict === "KILLED") ||
    (mutant.expect === "survived" && result.verdict === "SURVIVED");
  rows.push({ mutant, result, ok });
}

const control = await run("99-control.log");
if (fingerprint() !== before) fail("the tree differs after the battery");

const cell = (s, n) => String(s).slice(0, n).padEnd(n);
console.log(`\nbase: ${base.total} tests, ${base.seconds}s`);
for (const { mutant, result, ok } of rows) {
  console.log(
    `${ok ? "ok  " : "FAIL"} ${cell(mutant.label, 34)} expect ${cell(mutant.expect, 8)} ${cell(result.verdict, 8)} ${cell(`${result.failed}/${result.total}`, 7)} ${cell(result.seconds + "s", 6)} ${result.detail.slice(0, 110)}`,
  );
}
const controlOk = control.verdict === "SURVIVED" && control.total === base.total;
console.log(
  `control: ${controlOk ? "ok" : "FAIL"} (${control.verdict}, ${control.total} tests)`,
);
const bad = rows.filter((r) => !r.ok).length;
console.log(`${rows.length - bad}/${rows.length} mutants met their expectation`);
if (!controlOk) process.exit(2);
process.exit(bad === 0 ? 0 : 1);
