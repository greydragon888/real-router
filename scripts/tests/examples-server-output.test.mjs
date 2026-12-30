// examples-server-output.test.mjs — `scripts/examples-server-output.mjs`, its
// list `scripts/examples-server-output.json`, and the steps of `examples.yml`
// that feed and run it.
//
// Run:  node --test scripts/tests/examples-server-output.test.mjs
//
// The line cells read lines copied from the "Run E2E tests" step of
// `examples.yml`, as the step printed them: runs 41004404586 (2026-10-30),
// 41758192089 (2026-11-04), 49767047285 (2026-12-16), 50115044627
// (2026-12-17) and 50220364194 (2026-12-18). Those runs predate `--stream`, so
// the cells hold an example's own lines; the stream cells hold the form pnpm
// 12.29 gives them under `--stream` in CI, as run 50259536318 printed it: a
// group per example that names its directory, each line prefixed with that
// directory cut to 40 characters.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { readClosedYaml } from "../closed-yaml.mjs";
import {
  assess,
  clean,
  EXAMPLES,
  examplesWithE2e,
  EXPECTED,
  headLine,
  main,
  readExpected,
  render,
  SCRIPT,
  splitByExample,
} from "../examples-server-output.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

/** pnpm's deprecation warning, as the toolchain list holds it. */
const PNPM_WARNING =
  '[WARN] The following settings in pnpm-workspace.yaml are deprecated and pnpm 13 will not read them: "peerDependencyRules" (use "overrides" with ":peer").';

const TOOLCHAIN = new Set([PNPM_WARNING]);

const heads = (lines) =>
  lines
    .map((line) => headLine(line, TOOLCHAIN))
    .filter((line) => line !== null);

test("pnpm's warning glues back from each split a web server's chunks gave it", () => {
  // 50220364194, then the two other forms of 50115044627.
  const split = [
    '[WebServer] [WARN][WebServer]  The following settings in pnpm-workspace.yaml are deprecated and pnpm 13 will not read them: "peerDependencyRules" (use "overrides" with ":peer").',
    '[WebServer] [WARN][WebServer]  [WebServer] The following settings in pnpm-workspace.yaml are deprecated and pnpm 13 will not read them: "peerDependencyRules" (use "overrides" with ":peer").',
    '[WebServer] [WARN] [WebServer] The following settings in pnpm-workspace.yaml are deprecated and pnpm 13 will not read them: "peerDependencyRules" (use "overrides" with ":peer").',
    `[WebServer] ${PNPM_WARNING}`,
    PNPM_WARNING,
  ];
  assert.deepEqual(heads(split), []);
  // Control: a word of the warning changed is a line of its own.
  assert.deepEqual(heads([PNPM_WARNING.replace("pnpm 13", "pnpm 14")]), [
    PNPM_WARNING.replace("pnpm 13", "pnpm 14"),
  ]);
});

test("an electron example's build, Playwright's start, its marks and its tally are no head line", () => {
  // 50220364194: `pnpm build && playwright test` of an electron example.
  const block = [
    PNPM_WARNING,
    "\u001b[36mvite v8.4.1 \u001b[32mbuilding client environment for production...\u001b[36m\u001b[39m",
    "transforming...",
    "✓ 38 modules transformed.",
    "rendering chunks...",
    "computing gzip size...",
    "dist/index.html                   0.42 kB │ gzip:   0.29 kB",
    "dist/assets/index-Ct_e6R37.css    2.53 kB │ gzip:   0.99 kB",
    "dist/assets/index-Vh7SFi_f.js   376.80 kB │ gzip: 118.17 kB",
    "",
    "\u001b[32m✓ built in 115ms\u001b[39m",
    "",
    "Running 6 tests using 1 worker",
    "······",
    "  6 passed (2.8s)",
    "Running 1 test using 1 worker",
    "Running 6 tests using 12 workers",
    "vite v10.12.13 building client environment for production...",
    "✓ built in 1.24s",
  ];
  assert.deepEqual(heads(block), []);
  // Controls: a warning of vite's own, the build lines printed by a web
  // server, and a start line Playwright does not print.
  assert.deepEqual(
    heads([
      "(!) Some chunks are larger than 500 kB after minification.",
      "[WebServer] transforming...",
      "[WebServer] Running 6 tests using 1 worker",
      "Running 6 tests using 1 worker, shard 1 of 2",
      "dist/index.html                   0.42 kB",
    ]),
    [
      "(!) Some chunks are larger than 500 kB after minification.",
      "transforming...",
      "Running 6 tests using 1 worker",
      "Running 6 tests using 1 worker, shard 1 of 2",
      "dist/index.html                   0.42 kB",
    ],
  );
});

test("only the exact shapes of Playwright's start, vite's build and the marks are dropped", () => {
  const nearMisses = [
    "note: Running 6 tests using 1 worker",
    "see vite v8.4.1 building client environment for production...",
    "x transforming...",
    "transforming... done",
    "x ✓ 38 modules transformed.",
    "✓ 38 modules transformed. 1 warning",
    "x rendering chunks...",
    "rendering chunks... failed",
    "x computing gzip size...",
    "computing gzip size... skipped",
    "x dist/index.html  0.42 kB │ gzip:  0.29 kB",
    "dist/index.html  0.42 kB │ gzip:  0.29 kB │ map: 1.10 kB",
    "x ✓ built in 115ms",
    "✓ built in 115ms, 2 warnings",
    "Error: 3 · 4",
  ];
  assert.deepEqual(heads(nearMisses), nearMisses);
});

test("a server's error is its head line, and the stack under it is not", () => {
  // 50220364194, Angular `ssr`: Express's final handler for /boom.
  assert.deepEqual(
    heads([
      "[WebServer] Error: Loader exploded for /boom",
      "[WebServer]     at file:///home/runner/work/real-router/real-router/examples/web/angular/ssr-examples/ssr/dist/ssr-angular-example/server/main.server.mjs:45:169164",
      "[WebServer]     at file:///home/runner/work/real-router/real-router/examples/web/angular/ssr-examples/ssr/dist/ssr-angular-example/server/main.server.mjs:45:154676",
      "··················································",
    ]),
    ["Error: Loader exploded for /boom"],
  );
});

test("the acceptance: the lines a green run printed on 2026-12-16 are head lines", () => {
  // 49767047285, Angular `ssr`, before the adapter stopped printing them.
  assert.deepEqual(
    heads([
      "[WebServer] ERROR Te [RouterError]: CANNOT_ACTIVATE",
      "[WebServer]     at pq (file:///home/runner/work/real-router/real-router/examples/web/angular/ssr-examples/ssr/dist/ssr-angular-example/server/main.server.mjs:48:68873)",
      "[WebServer]     at mq (file:///home/runner/work/real-router/real-router/examples/web/angular/ssr-examples/ssr/dist/ssr-angular-example/server/main.server.mjs:48:69141)",
      '[WebServer] [browser-env] Browser API is running in a non-browser environment (context: "browser-plugin"). Method "addPopstateListener" is a no-op. This is expected for SSR, but may indicate misconfiguration if you expected browser behavior.',
    ]),
    [
      "ERROR Te [RouterError]: CANNOT_ACTIVATE",
      '[browser-env] Browser API is running in a non-browser environment (context: "browser-plugin"). Method "addPopstateListener" is a no-op. This is expected for SSR, but may indicate misconfiguration if you expected browser behavior.',
    ],
  );
});

test("Playwright's report of a flaky test in a green run adds no line", () => {
  // 41758192089: a test that failed once and passed on its retry.
  const block = [
    "·······×±················",
    "",
    "  1) [chromium] › e2e/scroll-restoration.spec.ts:177:3 › Scenario 5: mode toggle › 5a — top mode scrolls to top on Back ",
    "",
    "    Error: expect(received).toBeLessThan(expected)",
    "",
    "    Expected: < 20",
    "    Received:   3000",
    "",
    "    Call Log:",
    "    - Timeout 5000ms exceeded while waiting on the predicate",
    "",
    "      29 |   await expect",
    "      30 |     .poll(async () => Math.abs((await readScrollY(page)) - target))",
    "    > 31 |     .toBeLessThan(TOL);",
    "         |      ^",
    "      32 | };",
    "      33 |",
    "      34 | const expectContainerNear = async (",
    "        at expectScrollNear (/home/runner/work/real-router/real-router/examples/web/react/hash-examples/scroll-restoration/e2e/scroll-restoration.spec.ts:31:6)",
    "",
    "    Error Context: test-results/scroll-restoration-Scenari-ce927-mode-scrolls-to-top-on-Back-chromium/error-context.md",
    "",
    "  1 flaky",
    "    [chromium] › e2e/scroll-restoration.spec.ts:177:3 › Scenario 5: mode toggle › 5a — top mode scrolls to top on Back ",
    "  23 passed (23.6s)",
  ];
  assert.deepEqual(heads(block), []);
});

test("a test process prints without the server's prefix, and its line counts", () => {
  // 41004404586, Preact `ssg`: a spec renders the server bundle in-process.
  assert.deepEqual(
    heads([
      "Running 21 tests using 1 worker",
      "[router.start] Unexpected start error LoaderNotFound: Resource not found: user:9999",
      "    at Object.loader (file:///home/runner/work/real-router/real-router/examples/web/preact/ssr-examples/ssg/dist/server/entry-server.js:259:22)",
      "  resource: 'user:9999',",
      "  code: 'LOADER_NOT_FOUND'",
      "}",
      "}, a line that only starts like the end of an object",
    ]),
    [
      "[router.start] Unexpected start error LoaderNotFound: Resource not found: user:9999",
      "}, a line that only starts like the end of an object",
    ],
  );
});

test("the marks before a test's line go, and a line's own first letters stay", () => {
  assert.deepEqual(
    heads([
      "·[router.start] printed by a test",
      "°×±·[router.start] after every mark",
      "TypeError: x is not a function",
      "Failed to load the page",
      "\u001b[31mError: colored\u001b[39m",
      "\u001b[1;31mError: bold\u001b[m",
      "·",
      "  ",
    ]),
    [
      "[router.start] printed by a test",
      "[router.start] after every mark",
      "TypeError: x is not a function",
      "Failed to load the page",
      "Error: colored",
      "Error: bold",
    ],
  );
});

/** Lines like pnpm's own, outside every example, that are not. */
const NOT_PNPM = [
  `echo web/a ${SCRIPT}: printed by a script`,
  ` ${SCRIPT}: no directory before the script`,
  `x ::group::a : ${SCRIPT} web/a`,
  `::group::a : ${SCRIPT} web/a and more`,
  `::group:: : ${SCRIPT} web/a`,
  `::group::a : ${SCRIPT} `,
  `::group::a b : ${SCRIPT} web/a`,
  "::endgroup:: x",
  "x ::endgroup::",
  "Scope: 110 of 145 workspace projects, filtered",
  "x Scope: 110 of 145 workspace projects",
  "Scope:  of 145 workspace projects",
  "Scope: 110 of  workspace projects",
];

/**
 * pnpm's prefix of a streamed line: the directory, cut from the start to 40
 * characters at a `/` and led by `...` (`.../animation-examples/motion-animations`).
 */
function pnpmPrefix(dir) {
  if (dir.length <= 40) return dir;
  const tail = dir.slice(-37);
  return `...${tail.slice(Math.max(tail.indexOf("/"), 0))}`;
}

/** A log of the e2e step under `--stream`, an example per group. */
function streamLog(groups, { outside = [], status = "Done" } = {}) {
  const lines = ["Scope: 110 of 145 workspace projects", ...outside];
  for (const [dir, output] of groups) {
    const name = `${dir.replaceAll("/", "-")}-example@0.0.0`;
    const prefix = pnpmPrefix(dir);
    lines.push(
      `::group::${name} : ${SCRIPT} ${dir}`,
      `${prefix} ${SCRIPT}$ playwright test`,
      ...output.map((line) => `${prefix} ${SCRIPT}: ${line}`),
      `${prefix} ${SCRIPT}: ${status}`,
      "::endgroup::",
    );
  }
  return `${lines.join("\n")}\n`;
}

test("a line belongs to the example of its group, whatever pnpm's cut prefix says", () => {
  // 50259536318: two examples whose directories pnpm cuts to one prefix.
  const prefix = ".../animation-examples/motion-animations";
  const log = [
    "::group::angular-motion-animations-example@0.0.0 : test:e2e web/angular/animation-examples/motion-animations",
    `${prefix} test:e2e$ playwright test`,
    `${prefix} test:e2e: [WebServer] ${PNPM_WARNING}`,
    `${prefix} test:e2e: `,
    `${prefix} test:e2e: Running 10 tests using 2 workers`,
    `${prefix} test:e2e: ··········`,
    `${prefix} test:e2e:   10 passed (10.4s)`,
    `${prefix} test:e2e: Done`,
    "::endgroup::",
    "::group::preact-motion-animations-example@0.0.0 : test:e2e web/preact/animation-examples/motion-animations",
    `${prefix} test:e2e$ playwright test`,
    `${prefix} test:e2e: [WebServer] ${PNPM_WARNING}`,
    `${prefix} test:e2e: `,
    `${prefix} test:e2e: Running 10 tests using 2 workers`,
    `${prefix} test:e2e: ··········`,
    `${prefix} test:e2e:   10 passed (12.8s)`,
    `${prefix} test:e2e: Done`,
    "::endgroup::",
    "",
  ].join("\n");
  const tail = ["", "Running 10 tests using 2 workers", "··········"];
  assert.deepEqual(splitByExample(log), {
    examples: new Map([
      [
        "web/angular/animation-examples/motion-animations",
        [`[WebServer] ${PNPM_WARNING}`, ...tail, "  10 passed (10.4s)"],
      ],
      [
        "web/preact/animation-examples/motion-animations",
        [`[WebServer] ${PNPM_WARNING}`, ...tail, "  10 passed (12.8s)"],
      ],
    ]),
    outside: [""],
  });
  assert.equal(
    pnpmPrefix("web/angular/animation-examples/motion-animations"),
    prefix,
  );
});

test("a streamed line outside every group is outside every example", () => {
  const { examples, outside } = splitByExample(
    [
      "web/a test:e2e: Error: before any group",
      "::group::a@0.0.0 : test:e2e web/a",
      "web/a test:e2e: Error: in the group",
      "::endgroup::",
      "web/a test:e2e: Error: after its group",
      "web/a test:e2e$ playwright test",
    ].join("\n"),
  );
  assert.deepEqual([...examples], [["web/a", ["Error: in the group"]]]);
  assert.deepEqual(outside, [
    "web/a test:e2e: Error: before any group",
    "web/a test:e2e: Error: after its group",
    "web/a test:e2e$ playwright test",
  ]);
});

test("in a group, a line without pnpm's prefix at its start is not the example's", () => {
  const { examples, outside } = splitByExample(
    [
      "::group::a@0.0.0 : test:e2e web/a",
      "web/a test:e2e: Error: the example's",
      "[WARN] printed by pnpm between two lines",
      "note: web/a test:e2e: a prefix in the middle",
      " test:e2e: no prefix at all",
      "::endgroup::",
    ].join("\n"),
  );
  assert.deepEqual([...examples], [["web/a", ["Error: the example's"]]]);
  assert.deepEqual(outside, [
    "[WARN] printed by pnpm between two lines",
    "note: web/a test:e2e: a prefix in the middle",
    " test:e2e: no prefix at all",
  ]);
});

test("the log splits by example; pnpm's group, scope, command and status lines are its own", () => {
  const { examples, outside } = splitByExample(
    streamLog(
      [
        ["web/a", ["[WebServer] Error: one", "Done", "·"]],
        ["desktop/b", []],
      ],
      { outside: ["printed outside", ...NOT_PNPM] },
    ),
  );
  assert.deepEqual(
    [...examples],
    [
      ["web/a", ["[WebServer] Error: one", "Done", "·"]],
      ["desktop/b", []],
    ],
  );
  // The last element is what follows the newline that ends the log.
  assert.deepEqual(outside, ["printed outside", ...NOT_PNPM, ""]);
});

test("the last line of an example is its status only when it is Done or Failed", () => {
  // pnpm prints an empty line as `<dir> test:e2e: `; a log whose trailing
  // spaces were trimmed holds it as `<dir> test:e2e:`.
  const log = [
    "::group::a@0.0.0 : test:e2e web/a",
    "web/a test:e2e$ playwright test",
    "web/a test:e2e: Failed",
    "::endgroup::",
    "::group::b@0.0.0 : test:e2e web/b",
    "web/b test:e2e$ playwright test",
    "web/b test:e2e: still running",
    "::endgroup::",
    "::group::c@0.0.0 : test:e2e web/c",
    "web/c test:e2e$ playwright test",
    "web/c test:e2e: ",
    "web/c test:e2e:",
    "web/c test:e2e: Done",
    "::endgroup::",
  ].join("\n");
  assert.deepEqual(
    [...splitByExample(log).examples],
    [
      ["web/a", []],
      ["web/b", ["still running"]],
      ["web/c", ["", ""]],
    ],
  );
});

/** The list of a test: two examples, the pnpm warning as the toolchain's. */
const LIST = readExpected(
  JSON.stringify({
    toolchain: [{ line: PNPM_WARNING, reason: "until pnpm 13" }],
    examples: {
      "web/a": [
        { line: "Error: one", count: 1, scenario: "e2e/a.spec.ts › one" },
      ],
      "web/b": [
        { line: "Error: two", count: 2, scenario: "e2e/b.spec.ts › two" },
      ],
    },
  }),
);

test("an example that prints its expected lines, and only those, is clean", () => {
  const log = streamLog([
    [
      "web/a",
      [
        `[WebServer] ${PNPM_WARNING}`,
        "[WebServer] Error: one",
        "[WebServer]     at x",
      ],
    ],
    ["web/b", ["[WebServer] Error: two", "Error: two"]],
    ["web/c", ["······", "  6 passed (2.8s)"]],
  ]);
  const result = assess(log, LIST, ["web/a", "web/b", "web/c"]);
  assert.deepEqual(result, {
    unexpected: [],
    missing: [],
    notRead: [],
    seen: { lines: 3, examples: 2 },
  });
  assert.match(
    render(result),
    /Every example printed only its expected lines: 3 in 2 examples/,
  );
});

test("a line outside an example's list, beyond its count or outside every example is a finding", () => {
  const log = streamLog(
    [
      [
        "web/a",
        ["[WebServer] Error: one", "[WebServer] Error: one", "Error: new"],
      ],
      ["web/b", ["Error: two", "Error: two"]],
      ["web/c", ["Error: one"]],
    ],
    { outside: ["xvfb-run: error: Xvfb failed to start", PNPM_WARNING] },
  );
  assert.deepEqual(assess(log, LIST, ["web/a", "web/b", "web/c"]), {
    unexpected: [
      { dir: "web/a", line: "Error: one", count: 1 },
      { dir: "web/a", line: "Error: new", count: 1 },
      { dir: "web/c", line: "Error: one", count: 1 },
      { dir: null, line: "xvfb-run: error: Xvfb failed to start", count: 1 },
    ],
    missing: [],
    notRead: [],
    seen: { lines: 3, examples: 2 },
  });
});

test("an expected line short of its count is missing, and an example absent from the log is not read", () => {
  // web/a ran and printed nothing; web/d did not run.
  const log = streamLog([
    ["web/a", []],
    ["web/b", ["Error: two"]],
  ]);
  const result = assess(log, LIST, ["web/a", "web/b", "web/d"]);
  assert.deepEqual(result, {
    unexpected: [],
    missing: [
      {
        dir: "web/a",
        line: "Error: one",
        count: 1,
        scenario: "e2e/a.spec.ts › one",
      },
      {
        dir: "web/b",
        line: "Error: two",
        count: 1,
        scenario: "e2e/b.spec.ts › two",
      },
    ],
    notRead: ["web/d"],
    seen: { lines: 1, examples: 1 },
  });
  // An example that ran without a single line of its own is read.
  assert.deepEqual(
    assess(
      streamLog([
        ["web/a", ["Error: one"]],
        ["web/d", []],
      ]),
      LIST,
      ["web/a", "web/d"],
    ).notRead,
    [],
  );
});

test("a line two scenarios print has an entry for each, and their counts add up", () => {
  const list = readExpected(
    JSON.stringify({
      toolchain: [],
      examples: {
        "web/a": [
          { line: "Error: one", count: 1, scenario: "e2e/a.spec.ts › first" },
          { line: "Error: two", count: 1, scenario: "e2e/a.spec.ts › other" },
          { line: "Error: one", count: 2, scenario: "e2e/a.spec.ts › second" },
        ],
      },
    }),
  );
  const printed = (times) => {
    const ones = Array.from({ length: times }, () => "[WebServer] Error: one");
    return assess(streamLog([["web/a", ["Error: two", ...ones]]]), list, [
      "web/a",
    ]);
  };

  assert.deepEqual(printed(3), {
    unexpected: [],
    missing: [],
    notRead: [],
    seen: { lines: 4, examples: 1 },
  });
  assert.deepEqual(printed(4).unexpected, [
    { dir: "web/a", line: "Error: one", count: 1 },
  ]);
  // The log does not say whose line is short, so the finding names both.
  assert.deepEqual(printed(2).missing, [
    {
      dir: "web/a",
      line: "Error: one",
      count: 1,
      scenario: "e2e/a.spec.ts › first; e2e/a.spec.ts › second",
    },
  ]);
});

test("the report names each finding with its example, its count and what was not read", () => {
  const markdown = render({
    unexpected: [
      { dir: "web/a", line: "Error: new | piped", count: 2 },
      { dir: null, line: "outside", count: 1 },
    ],
    missing: [
      {
        dir: "web/b",
        line: "Error: two",
        count: 1,
        scenario: "e2e/b.spec.ts › <Errored> two",
      },
    ],
    notRead: ["web/d"],
    seen: { lines: 0, examples: 0 },
  });
  assert.match(markdown, /\| `web\/a` \| \+2 \| `Error: new \\\| piped` \|/);
  assert.match(markdown, /\| outside every example \| \+1 \| `outside` \|/);
  // In code: outside it GitHub drops `<Errored>` from the summary as a tag.
  assert.match(
    markdown,
    /\| `web\/b` \| -1 \| `Error: two` — `e2e\/b\.spec\.ts › <Errored> two` \|/,
  );
  assert.match(markdown, /Not read — no line of the log names them: `web\/d`/);
  assert.doesNotMatch(markdown, /Every example printed/);

  // Each kind of finding alone is a finding, and the report holds only its part.
  const none = {
    unexpected: [],
    missing: [],
    notRead: [],
    seen: { lines: 0, examples: 0 },
  };
  const alone = [
    { ...none, unexpected: [{ dir: "web/a", line: "Error: new", count: 1 }] },
    {
      ...none,
      missing: [{ dir: "web/b", line: "Error: two", count: 1, scenario: "s" }],
    },
    { ...none, notRead: ["web/d"] },
  ];
  for (const result of alone) {
    assert.equal(clean(result), false);
    const report = render(result);
    assert.doesNotMatch(report, /Every example printed/);
    assert.equal(
      /\| example \|/.test(report),
      result.notRead.length === 0,
      report,
    );
    assert.equal(/Not read/.test(report), result.notRead.length > 0, report);
  }
  assert.equal(clean(none), true);
});

/** Every example with e2e, printing the lines the list holds for it. */
function listedGroups() {
  const list = readExpected(readFileSync(EXPECTED, "utf8"));
  return examplesWithE2e(EXAMPLES).map((example) => [
    example,
    [...(list.examples.get(example) ?? new Map())].flatMap(
      ([line, { count }]) =>
        Array.from({ length: count }, () => `[WebServer] ${line}`),
    ),
  ]);
}

test("the program exits 0 on the list's own lines, 1 on another, and 2 without one log", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "server-output-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const groups = listedGroups();
  const quiet = join(dir, "clean.log");
  writeFileSync(quiet, streamLog(groups, { outside: [PNPM_WARNING] }));
  const summary = join(dir, "summary.md");
  let printed = "";
  const io = {
    env: { GITHUB_STEP_SUMMARY: summary },
    out: (text) => (printed += text),
  };

  assert.equal(main([quiet], io), 0);
  assert.match(printed, /Every example printed only its expected lines/);
  assert.equal(readFileSync(summary, "utf8"), printed);

  const noisy = join(dir, "noisy.log");
  groups[0][1].push("[WebServer] Error: a line no scenario prints");
  writeFileSync(noisy, streamLog(groups));
  assert.equal(main([noisy], { env: {}, out: () => {} }), 1);

  const unread = join(dir, "unread.log");
  writeFileSync(unread, streamLog(groups.slice(2)));
  assert.equal(main([unread], { env: {}, out: () => {} }), 1);

  assert.equal(main([], { env: {}, out: () => {} }), 2);
  assert.equal(main([quiet, noisy], { env: {}, out: () => {} }), 2);
});

test("the command the workflow runs exits by its findings", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "server-output-cli-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const groups = listedGroups();
  const run = (log) =>
    spawnSync(process.execPath, ["scripts/examples-server-output.mjs", log], {
      cwd: ROOT,
      encoding: "utf8",
      env: { ...process.env, GITHUB_STEP_SUMMARY: "" },
    });

  const quiet = join(dir, "clean.log");
  writeFileSync(quiet, streamLog(groups));
  const passed = run(quiet);
  assert.equal(passed.status, 0, passed.stderr);
  assert.match(passed.stdout, /Every example printed only its expected lines/);

  const noisy = join(dir, "noisy.log");
  groups.at(-1)[1].push("Error: printed by a test");
  writeFileSync(noisy, streamLog(groups));
  const failed = run(noisy);
  assert.equal(failed.status, 1, failed.stderr);
  assert.match(failed.stdout, /\| \+1 \| `Error: printed by a test` \|/);
});

test("the examples with e2e are the workspace's packages with the script, by their directory", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "server-output-workspace-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(
    join(dir, "pnpm-workspace.yaml"),
    'packages:\n  - "web/**"\n  - "desktop/*"\n',
  );
  const packages = {
    "web/react/ssr": { [SCRIPT]: "playwright test" },
    "web/react/basic": { dev: "vite" },
    "desktop/app": { [SCRIPT]: "pnpm build && playwright test" },
  };
  for (const [example, scripts] of Object.entries(packages)) {
    mkdirSync(join(dir, example), { recursive: true });
    writeFileSync(
      join(dir, example, "package.json"),
      JSON.stringify({ name: example.replaceAll("/", "-"), scripts }),
    );
  }
  assert.deepEqual(examplesWithE2e(dir), ["desktop/app", "web/react/ssr"]);
});

test("the list names examples that run e2e, and each entry its scenario and a reason", () => {
  const raw = JSON.parse(readFileSync(EXPECTED, "utf8"));
  assert.deepEqual(Object.keys(raw).toSorted(), ["examples", "toolchain"]);
  for (const entry of raw.toolchain) {
    assert.deepEqual(Object.keys(entry).toSorted(), ["line", "reason"]);
    assert.ok(entry.line.trim() && entry.reason.trim(), JSON.stringify(entry));
  }
  const withE2e = new Set(examplesWithE2e(EXAMPLES));
  for (const [example, entries] of Object.entries(raw.examples)) {
    assert.ok(withE2e.has(example), `${example} runs no ${SCRIPT}`);
    assert.ok(entries.length > 0, example);
    // Scenarios that print one line have an entry each.
    assert.equal(
      new Set(
        entries.map(({ line, scenario }) => JSON.stringify([line, scenario])),
      ).size,
      entries.length,
      example,
    );
    for (const entry of entries) {
      assert.deepEqual(Object.keys(entry).toSorted(), [
        "count",
        "line",
        "scenario",
      ]);
      assert.ok(
        Number.isInteger(entry.count) && entry.count > 0,
        JSON.stringify(entry),
      );
      assert.equal(entry.line, entry.line.trim(), JSON.stringify(entry));
      assert.equal(
        headLine(entry.line, new Set()),
        entry.line,
        JSON.stringify(entry),
      );
      // `e2e/<spec> › … › <title>`: the spec of the example holds the title.
      const [spec, ...path] = entry.scenario.split(" › ");
      const source = readFileSync(join(EXAMPLES, example, spec), "utf8");
      assert.ok(source.includes(JSON.stringify(path.at(-1))), entry.scenario);
    }
  }
});

test("examples.yml streams the e2e step into a file through pipefail, and a later step reads that file", () => {
  const workflow = readClosedYaml(
    readFileSync(join(ROOT, ".github", "workflows", "examples.yml"), "utf8"),
  ).toJS();
  const steps = workflow.jobs.examples.steps;
  const e2e = steps.findIndex((step) => step.name === "Run E2E tests");
  assert.ok(e2e >= 0);
  const { run, shell } = steps[e2e];
  assert.equal(
    shell,
    "bash",
    "without pipefail the tee would pass a failed e2e",
  );
  assert.match(
    run,
    /pnpm --dir examples -r .*--stream run --if-present test:e2e\b/,
  );
  // One example at a time: the check reads a line as the example's whose group
  // holds it.
  assert.match(
    run,
    /pnpm --dir examples -r --workspace-concurrency=1 /,
    "examples run in parallel would mix their groups",
  );
  // `examples/pnpm-workspace.yaml` sets `loglevel: error`, and under
  // `--stream` that level drops each example's output: run 50253739500 logged
  // none of it, and the check found every example unread.
  assert.match(
    run,
    /pnpm --dir examples -r .*--loglevel=info .*run --if-present test:e2e\b/,
    "without info, --stream prints no example's output",
  );
  assert.match(
    run,
    new RegExp(
      `run --if-present ${SCRIPT} 2>&1 \\| tee "\\$RUNNER_TEMP/[^"]+"$`,
    ),
  );
  const log = /tee ("\$RUNNER_TEMP\/[^"]+")$/.exec(run)[1];
  const check = steps.findIndex(
    (step) => step.run === `node scripts/examples-server-output.mjs ${log}`,
  );
  assert.ok(check > e2e, "the check reads the e2e step's file, after it");
  assert.equal(steps[check].if, undefined, "it runs after a green e2e only");
});
