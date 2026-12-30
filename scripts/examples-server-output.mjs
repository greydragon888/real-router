#!/usr/bin/env node
// examples-server-output.mjs — what the examples' web servers and test
// processes print in a green e2e run, against each example's expected lines.
//
//   node scripts/examples-server-output.mjs <log>
//
// <log> is the output of `examples.yml`'s e2e step, `pnpm -r --stream run
// test:e2e` kept by `tee`. Under `--stream` in CI pnpm opens a group for each
// example, `::group::<name> : test:e2e <dir>` with the directory relative to
// `examples/`, and prefixes each line the example prints with that directory,
// cut to 40 characters: `.../animation-examples/motion-animations` stands for
// six examples. The group names the example, and the examples run one at a
// time, so a line is the example's whose group holds it. pnpm's own lines are
// the group's, the command it runs, the example's status and the scope of the
// run.
//
// Of an example's lines the check reads the head line of each message. Playwright
// prints a web server's output in chunks, each line of a chunk prefixed with
// `[WebServer] `, so a line the server wrote in two writes carries the prefix
// twice; every prefix is dropped, which joins it again. pnpm joins a line its
// script wrote in two writes before it prefixes it. A line without the
// prefix is a test process's or Playwright's own: the marks of the dot reporter
// before it are dropped. What is not a head line:
//   - an indented line: a stack frame, an object's property, a code frame, or
//     Playwright's report of a failed or flaky test;
//   - `}`, the line that closes an object Node prints;
//   - a line of the toolchain the list names, with its reason;
//   - Playwright's start line, and vite's output of the `pnpm build` the
//     electron examples run before Playwright — both outside the server's
//     prefix only.
//
// `scripts/examples-server-output.json` lists the head lines each example
// prints on purpose, with their count and the scenario that prints them: a line
// that two scenarios print has an entry for each. A head line beyond its
// example's count is a finding, as is an expected line short of its count, a
// head line printed outside every example, and an example with `test:e2e` that
// no line of the log names. The check is exact for a run whose web servers
// Playwright started itself, as CI's are: a server it reuses prints nothing it
// can read.
//
// It prints the report as Markdown, appends it to GITHUB_STEP_SUMMARY when
// that is set, and exits 1 on a finding.

import { appendFileSync, readFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

import { examplePackages } from "./examples-plan.mjs";

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));

/** The examples workspace. */
export const EXAMPLES = join(ROOT, "examples");

/** The head lines each example prints on purpose, and the toolchain's. */
export const EXPECTED = join(ROOT, "scripts", "examples-server-output.json");

/** The script `examples.yml` runs in every example. */
export const SCRIPT = "test:e2e";

/** `<prefix> test:e2e: <line>`, and `<prefix> test:e2e$ <command>`. */
const STREAMED = new RegExp(`^\\S+ ${SCRIPT}([:$]) ?(.*)`, "u");

/** The group pnpm opens for an example, which names its directory. */
const GROUP = new RegExp(`^::group::\\S+ : ${SCRIPT} (\\S+)$`, "u");

/** The end of an example's group. */
const END_GROUP = /^::endgroup::$/u;

/** pnpm's count of the projects the run reaches. */
const SCOPE = /^Scope: \d+ of \d+ workspace projects$/u;

/** The status pnpm gives an example in its last line. */
const STATUS = new Set(["Done", "Failed"]);

/**
 * An ANSI color sequence: ESC, `[`, its parameters and `m`. pnpm's `--stream`
 * drops them in CI; a log written without it keeps them.
 */
const ANSI = /\u001B\[[\d;]*m/gu;

/** Playwright's prefix on each line of a chunk a web server printed. */
const WEB_SERVER = /\[WebServer\] /gu;

/** The dot reporter's marks of passed, skipped, retried and flaky tests. */
const MARKS = /^[·°×±]+/u;

/** Playwright's start line. */
const START = /^Running \d+ tests? using \d+ workers?$/u;

/** vite's output of an electron example's build. */
const BUILD = [
  /^vite v\d+\.\d+\.\d+ building /u,
  /^transforming\.\.\.$/u,
  /^✓ \d+ modules transformed\.$/u,
  /^rendering chunks\.\.\.$/u,
  /^computing gzip size\.\.\.$/u,
  /^dist\/\S+ +[\d.]+ kB │ gzip: +[\d.]+ kB$/u,
  /^✓ built in [\d.]+m?s$/u,
];

/**
 * The head line a line of an example is, or null.
 *
 * @param {string} line
 * @param {Set<string>} toolchain
 * @returns {string | null}
 */
export function headLine(line, toolchain) {
  const plain = line.replaceAll(ANSI, "");
  const server = plain.includes("[WebServer]");
  const text = server
    ? plain.replaceAll(WEB_SERVER, "")
    : plain.replace(MARKS, "");
  if (text === "" || /^\s/u.test(text) || text === "}") return null;
  if (toolchain.has(text)) return null;
  if (!server && (START.test(text) || BUILD.some((re) => re.test(text)))) {
    return null;
  }
  return text;
}

/**
 * The lines of each example, and those outside every example.
 *
 * @param {string} output the e2e step's output
 * @returns {{ examples: Map<string, string[]>, outside: string[] }}
 */
export function splitByExample(output) {
  const examples = new Map();
  const outside = [];
  let current = null;
  for (const line of output.split("\n")) {
    const group = GROUP.exec(line);
    const streamed = STREAMED.exec(line);
    if (group) {
      current = [];
      examples.set(group[1], current);
    } else if (END_GROUP.test(line)) {
      current = null;
    } else if (current && streamed) {
      if (streamed[1] === ":") current.push(streamed[2]);
    } else if (!SCOPE.test(line)) {
      outside.push(line);
    }
  }
  for (const lines of examples.values()) {
    if (STATUS.has(lines.at(-1))) lines.pop();
  }
  return { examples, outside };
}

/**
 * The list, as `{ toolchain, examples }`: the toolchain's lines, and each
 * example's expected lines with their count and scenario. The entries of one
 * line add up: the log does not say which scenario printed it.
 *
 * @param {string} text the list's JSON
 * @returns {{ toolchain: Set<string>, examples: Map<string, Map<string, { count: number, scenario: string }>> }}
 */
export function readExpected(text) {
  const { toolchain, examples } = JSON.parse(text);
  return {
    toolchain: new Set(toolchain.map(({ line }) => line)),
    examples: new Map(
      Object.entries(examples).map(([dir, entries]) => [
        dir,
        new Map(
          [...Map.groupBy(entries, ({ line }) => line)].map(([line, same]) => [
            line,
            {
              count: same.reduce((sum, { count }) => sum + count, 0),
              scenario: same.map(({ scenario }) => scenario).join("; "),
            },
          ]),
        ),
      ]),
    ),
  };
}

/**
 * Counts of head lines, in the order they first appear.
 *
 * @param {string[]} lines
 * @param {Set<string>} toolchain
 */
function headCounts(lines, toolchain) {
  const counts = new Map();
  for (const line of lines) {
    const head = headLine(line, toolchain);
    if (head !== null) counts.set(head, (counts.get(head) ?? 0) + 1);
  }
  return counts;
}

/**
 * The findings of a log against the list.
 *
 * @param {string} output the e2e step's output
 * @param {ReturnType<typeof readExpected>} expected
 * @param {string[]} dirs the examples with `test:e2e`
 */
export function assess(output, expected, dirs) {
  const { examples, outside } = splitByExample(output);
  const unexpected = [];
  const missing = [];
  const seen = { lines: 0, examples: 0 };
  for (const [dir, lines] of examples) {
    const want = expected.examples.get(dir) ?? new Map();
    const counts = headCounts(lines, expected.toolchain);
    let found = 0;
    for (const [line, count] of counts) {
      const allowed = want.get(line)?.count ?? 0;
      found += Math.min(count, allowed);
      if (count > allowed)
        unexpected.push({ dir, line, count: count - allowed });
    }
    for (const [line, { count, scenario }] of want) {
      const short = count - (counts.get(line) ?? 0);
      if (short > 0) missing.push({ dir, line, count: short, scenario });
    }
    seen.lines += found;
    if (found > 0) seen.examples += 1;
  }
  for (const [line, count] of headCounts(outside, expected.toolchain)) {
    unexpected.push({ dir: null, line, count });
  }
  const notRead = dirs.filter((dir) => !examples.has(dir));
  return { unexpected, missing, notRead, seen };
}

/**
 * Whether a result holds no finding.
 *
 * @param {ReturnType<typeof assess>} result
 */
export function clean({ unexpected, missing, notRead }) {
  return unexpected.length + missing.length + notRead.length === 0;
}

/** A table cell: code, with the pipe a table would split on escaped. */
const cell = (text) => `\`${text.replaceAll("|", String.raw`\|`)}\``;

/**
 * @param {ReturnType<typeof assess>} result
 * @returns {string} the report, as Markdown
 */
export function render(result) {
  const { unexpected, missing, notRead, seen } = result;
  const lines = ["### Server output of the examples' e2e", ""];
  if (clean(result)) {
    lines.push(
      `Every example printed only its expected lines: ${seen.lines} in ${seen.examples} examples.`,
    );
    return `${lines.join("\n")}\n`;
  }
  lines.push(
    "A head line beyond its example's list is `+`, an expected line short of its count is `-`; the list is `scripts/examples-server-output.json`.",
    "",
  );
  if (unexpected.length + missing.length > 0) {
    lines.push("| example | count | line |", "| --- | --- | --- |");
    for (const { dir, line, count } of unexpected) {
      const where = dir === null ? "outside every example" : cell(dir);
      lines.push(`| ${where} | +${count} | ${cell(line)} |`);
    }
    for (const { dir, line, count, scenario } of missing) {
      lines.push(
        `| ${cell(dir)} | -${count} | ${cell(line)} — ${cell(scenario)} |`,
      );
    }
    lines.push("");
  }
  if (notRead.length > 0) {
    lines.push(
      `Not read — no line of the log names them: ${notRead.map((dir) => cell(dir)).join(", ")}.`,
    );
  }
  return `${lines.join("\n")}\n`;
}

/**
 * The examples with `test:e2e`, by their directory under `examples/`.
 *
 * @param {string} examplesDir
 * @returns {string[]}
 */
export function examplesWithE2e(examplesDir) {
  const scripts = (dir) =>
    JSON.parse(readFileSync(join(dir, "package.json"), "utf8")).scripts;
  return examplePackages(examplesDir)
    .map(({ dir }) => join(ROOT, dir))
    .filter((dir) => SCRIPT in scripts(dir))
    .map((dir) => relative(examplesDir, dir));
}

const USAGE = "usage: examples-server-output.mjs <log>\n";

/**
 * @param {string[]} argv
 * @param {{ env?: Record<string, string | undefined>, out?: (text: string) => void }} [io]
 * @returns {number} the exit code
 */
export function main(argv, io = {}) {
  const { env = process.env, out = (text) => process.stdout.write(text) } = io;
  if (argv.length !== 1) {
    process.stderr.write(USAGE);
    return 2;
  }
  const result = assess(
    readFileSync(argv[0], "utf8"),
    readExpected(readFileSync(EXPECTED, "utf8")),
    examplesWithE2e(EXAMPLES),
  );
  const markdown = render(result);
  out(markdown);
  if (env.GITHUB_STEP_SUMMARY)
    appendFileSync(env.GITHUB_STEP_SUMMARY, markdown);
  return clean(result) ? 0 : 1;
}

if (import.meta.main) {
  process.exitCode = main(process.argv.slice(2));
}
