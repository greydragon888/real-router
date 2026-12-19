// The coverage gate of `shared/` (`scripts/shared-coverage.mjs`): the reports
// of every package whose `src/` links a shared dir, summed per source location.
//
// Each cell builds a tree in the system's temporary directory — packages with
// a `src/<alias>` symlink into `shared/<dir>`, and a `coverage-final.json` per
// package — copies the script into its `scripts/` and runs it from `shared/`,
// as the `test` task of the `shared` workspace runs it. The script takes the
// repository root from its own location.

import { spawnSync } from "node:child_process";
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import assert from "node:assert/strict";

const SCRIPT = join(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "shared-coverage.mjs",
);

const at = (line, column, endColumn = column + 5) => ({
  start: { line, column },
  end: { line, column: endColumn },
});

/**
 * One file's coverage in the json form Vitest writes: two statements on line
 * 1 and one on line 2, a function on line 1 and an `if` on line 2. `hits`
 * names what this report took.
 */
function fileCoverage(path, hits = {}) {
  const { s = [0, 0, 0], f = [0], b = [0, 0] } = hits;

  return {
    path,
    statementMap: { 0: at(1, 0), 1: at(1, 10), 2: at(2, 2) },
    s: { 0: s[0], 1: s[1], 2: s[2] },
    fnMap: { 0: { name: "go", decl: at(1, 9, 11), loc: at(1, 0, 30) } },
    f: { 0: f[0] },
    branchMap: {
      0: { type: "if", loc: at(2, 2), locations: [at(2, 2), at(2, 2)] },
    },
    b: { 0: [b[0], b[1]] },
  };
}

/** A report of `files`, keyed by absolute path as Vitest keys it. */
const report = (files) =>
  JSON.stringify(Object.fromEntries(files.map((file) => [file.path, file])));

/**
 * Builds a tree with consumers `a` and `b` of `shared/dx` (two files), and
 * `c`, which links nothing; `plant` departs from it. Returns the run.
 */
function runGate({ reports, plant = () => {}, args = [] }) {
  const root = mkdtempSync(join(tmpdir(), "shared-coverage-"));

  try {
    const tree = {
      "shared/dx/x.ts": "export const x = 1;\nif (x) go();\n",
      "shared/dx/y.ts": "export const y = 1;\nif (y) go();\n",
      "packages/a/package.json": "{}\n",
      "packages/b/package.json": "{}\n",
      "packages/c/package.json": "{}\n",
      "packages/c/src/index.ts": "export const c = 1;\n",
    };

    for (const [pkg, files] of Object.entries(reports(root))) {
      tree[`packages/${pkg}/coverage/coverage-final.json`] = report(files);
    }
    const links = [
      ["packages/a/src/dx-alias", "../../../shared/dx"],
      ["packages/b/src/dx", "../../../shared/dx"],
    ];

    plant(tree, links);

    for (const [file, text] of Object.entries(tree)) {
      mkdirSync(dirname(join(root, file)), { recursive: true });
      writeFileSync(join(root, file), text);
    }
    for (const [path, target] of links) {
      mkdirSync(dirname(join(root, path)), { recursive: true });
      symlinkSync(target, join(root, path));
    }
    mkdirSync(join(root, "scripts"));
    copyFileSync(SCRIPT, join(root, "scripts", "shared-coverage.mjs"));

    const run = spawnSync(
      process.execPath,
      [join(root, "scripts", "shared-coverage.mjs"), ...args],
      { cwd: join(root, "shared"), encoding: "utf8" },
    );

    return { status: run.status, stdout: run.stdout, stderr: run.stderr };
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

const X = (root) => join(root, "shared/dx/x.ts");
const Y = (root) => join(root, "shared/dx/y.ts");
const ALL = { s: [1, 1, 1], f: [1], b: [1, 1] };

/** `a` takes the first half of each file, `b` the rest. */
const halves = (root) => ({
  a: [
    fileCoverage(X(root), { s: [1, 1, 0], f: [1], b: [1, 0] }),
    fileCoverage(Y(root), { s: [1, 1, 0], f: [1], b: [1, 0] }),
  ],
  b: [
    fileCoverage(X(root), { s: [0, 0, 1], b: [0, 1] }),
    fileCoverage(Y(root), { s: [0, 0, 1], b: [0, 1] }),
  ],
});

test("CONTROL — two consumers that each take half of a file sum to 100 %", () => {
  const run = runGate({ reports: halves });

  assert.equal(run.status, 0, run.stderr);
  assert.equal(
    run.stdout,
    "✓ shared/ coverage: shared/dx 2 files over a, b — each of 6 statements, 4 branch arms and 2 functions taken\n",
  );
});

test("the arguments turbo passes after `--` are ignored", () => {
  // `pnpm test -- --run` passes `--run` to every `test` task, this one too.
  const run = runGate({ reports: halves, args: ["--run", "--coverage"] });

  assert.equal(run.status, 0, run.stderr);
});

/** One departure each from the summed tree, and the line that names it. */
const GAPS = [
  {
    name: "a statement no consumer takes",
    reports: (root) => ({
      ...halves(root),
      b: [
        fileCoverage(X(root), { s: [0, 0, 0], b: [0, 1] }),
        fileCoverage(Y(root), { s: [0, 0, 1], b: [0, 1] }),
      ],
    }),
    line: /^ {2}shared\/dx\/x\.ts:2 statement$/m,
  },
  {
    // Line 1 holds two statements: a column tells them apart.
    name: "the second statement of a line no consumer takes",
    reports: (root) => ({
      ...halves(root),
      a: [
        fileCoverage(X(root), { s: [1, 0, 0], f: [1], b: [1, 0] }),
        fileCoverage(Y(root), { s: [1, 1, 0], f: [1], b: [1, 0] }),
      ],
    }),
    line: /^ {2}shared\/dx\/x\.ts:1 statement$/m,
  },
  {
    name: "a branch arm no consumer takes",
    reports: (root) => ({
      ...halves(root),
      b: [
        fileCoverage(X(root), { s: [0, 0, 1], b: [0, 1] }),
        fileCoverage(Y(root), { s: [0, 0, 1], b: [0, 0] }),
      ],
    }),
    line: /^ {2}shared\/dx\/y\.ts:2 branch if, arm 2 of 2$/m,
  },
  {
    name: "a function no consumer calls",
    reports: (root) => ({
      ...halves(root),
      a: [
        fileCoverage(X(root), { s: [1, 1, 0], f: [0], b: [1, 0] }),
        fileCoverage(Y(root), { s: [1, 1, 0], f: [1], b: [1, 0] }),
      ],
    }),
    line: /^ {2}shared\/dx\/x\.ts:1 function go$/m,
  },
];

for (const gap of GAPS) {
  test(`${gap.name}: exit 1, and the line names it`, () => {
    const run = runGate({ reports: gap.reports });

    assert.equal(run.status, 1, run.stdout);
    assert.match(
      run.stderr,
      /^✖ shared\/ coverage: what no consumer's tests reach$/m,
    );
    assert.match(run.stderr, gap.line);
    assert.equal(
      run.stderr.split("\n").filter((line) => line.startsWith("  ")).length,
      1,
      run.stderr,
    );
    assert.equal(run.stdout, "");
  });
}

/** Departures in what the reports are: missing, or not holding the dir. */
const REPORT_FAULTS = [
  {
    name: "a consumer without a report",
    reports: (root) => ({ a: halves(root).a }),
    line: /^ {2}packages\/b\/coverage\/coverage-final\.json: no report/m,
  },
  {
    name: "a consumer whose report holds no file of its dir",
    reports: (root) => ({
      a: [fileCoverage(X(root), ALL), fileCoverage(Y(root), ALL)],
      b: [fileCoverage(join(root, "packages/b/src/index.ts"), ALL)],
    }),
    line: /^ {2}packages\/b: its report holds no file of shared\/dx/m,
  },
  {
    // The other consumer covers it, so only the comparison can tell.
    name: "a consumer whose report lacks a file of its dir",
    reports: (root) => ({
      a: [fileCoverage(X(root), ALL), fileCoverage(Y(root), ALL)],
      b: [fileCoverage(X(root), ALL)],
    }),
    line: /^ {2}packages\/b: its report lacks shared\/dx\/y\.ts, which packages\/a reports$/m,
  },
  {
    name: "a report that is not json",
    reports: (root) => ({
      a: [fileCoverage(X(root), ALL), fileCoverage(Y(root), ALL)],
      b: [],
    }),
    plant: (tree) => {
      tree["packages/b/coverage/coverage-final.json"] = "{";
    },
    line: /^ {2}packages\/b\/coverage\/coverage-final\.json: not json/m,
  },
];

for (const fault of REPORT_FAULTS) {
  test(`${fault.name}: exit 1, and the line names it`, () => {
    const run = runGate({ reports: fault.reports, plant: fault.plant });

    assert.equal(run.status, 1, run.stdout);
    assert.match(
      run.stderr,
      /^✖ shared\/ coverage: the consumers' reports cannot be summed$/m,
    );
    assert.match(run.stderr, fault.line);
    assert.equal(
      run.stderr.split("\n").filter((line) => line.startsWith("  ")).length,
      1,
      run.stderr,
    );
    assert.equal(run.stdout, "");
  });
}

test("no package links a shared dir: exit 1, not a vacuous pass", () => {
  const run = runGate({
    reports: () => ({}),
    plant: (_tree, links) => {
      links.length = 0;
    },
  });

  assert.equal(run.status, 1, run.stdout);
  assert.match(run.stderr, /no package's src\/ links a shared\/ dir/);
});

test("a report written in another checkout is read by its path under shared/", () => {
  // Turbo restores a cached report with the absolute paths of the machine and
  // the checkout that wrote it.
  const elsewhere = (path) =>
    path.replace(/^.*?(\/shared\/)/, "/home/runner/work/repo/repo$1");
  const run = runGate({
    reports: (root) => {
      const { a, b } = halves(root);

      return {
        a,
        b: b.map((file) => ({ ...file, path: elsewhere(file.path) })),
      };
    },
  });

  assert.equal(run.status, 0, run.stderr);
});

test("a consumer's own files in its report do not count", () => {
  // Its thresholds hold them; an uncovered one is not the gate's to report.
  const run = runGate({
    reports: (root) => {
      const { a, b } = halves(root);

      return {
        a: [...a, fileCoverage(join(root, "packages/a/src/own.ts"))],
        b,
      };
    },
  });

  assert.equal(run.status, 0, run.stderr);
});

test("a dir is summed over the reports of its own consumers alone", () => {
  // `a` links `dx`, not `ex`: its hits on `ex` are not the sum of `ex`.
  const run = runGate({
    reports: (root) => {
      const z = join(root, "shared/ex/z.ts");
      const { a, b } = halves(root);

      return {
        a: [...a, fileCoverage(z, ALL)],
        b,
        c: [fileCoverage(z, { s: [1, 1, 0], f: [1], b: [1, 1] })],
      };
    },
    plant: (tree, links) => {
      tree["shared/ex/z.ts"] = "export const z = 1;\nif (z) go();\n";
      links.push(["packages/c/src/ex", "../../../shared/ex"]);
    },
  });

  assert.equal(run.status, 1, run.stdout);
  assert.match(run.stderr, /^ {2}shared\/ex\/z\.ts:2 statement$/m);
});

test("a src/ symlink that leads anywhere but a dir of shared/ makes no consumer", () => {
  // Check 6 of `lint:coverage-scope` refuses such a link; the gate reads
  // neither it nor a report for it.
  const run = runGate({
    reports: halves,
    plant: (tree, links) => {
      links.push(["packages/c/src/sibling", "../../a"]);
    },
  });

  assert.equal(run.status, 0, run.stderr);
});

test("the summary names each dir in name order, whatever links it first", () => {
  // `a` links `zz` as well, through a link it lists before its `dx-alias`.
  const run = runGate({
    reports: (root) => {
      const z = join(root, "shared/zz/z.ts");
      const { a, b } = halves(root);

      return { a: [...a, fileCoverage(z, ALL)], b };
    },
    plant: (tree, links) => {
      tree["shared/zz/z.ts"] = "export const z = 1;\nif (z) go();\n";
      links.push(["packages/a/src/a-zz", "../../../shared/zz"]);
    },
  });

  assert.equal(run.status, 0, run.stderr);
  assert.equal(
    run.stdout,
    "✓ shared/ coverage: shared/dx 2 files over a, b; shared/zz 1 files over a — each of 9 statements, 6 branch arms and 3 functions taken\n",
  );
});
