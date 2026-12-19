// `lint:coverage-scope` guards a real hole: `shared/` has no test node of its
// own, so each shared dir is measured by the reports of the packages that link
// it, summed by the `test` task of the `shared` workspace — and a consumer that
// stops reporting its dir drops out of the sum while every gate stays green.
// This file guards the guard.
//
// ⚠ It exists because that check was VACUOUS for two of the three dirs (#1838).
// It asked `configText.includes("**/shared/<dir>/")` over the whole file, and
// every config that measured a dir spelled that exact glob in a COMMENT —
// deliberately, because the comment explained that the literal form was
// grepped by the script. So the guard was reading the sentence that described
// the include.
//
// Measured on `browser-plugin` before the fix: delete the real
// `coverage.include` entry, keep the comment, and `lint:coverage-scope` exits 0
// while the package's own coverage run goes from 16 files measured to 2, with
// zero `shared/*` rows. Positive control from the same run: remove the comments
// too and the script exits 1, so it was never an always-green script — it was
// testing prose.
//
// `scripts/scripts-tests.mjs` runs it in pre-push and Repo Lints.

import { spawnSync } from "node:child_process";
import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  readlinkSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, matchesGlob } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import assert from "node:assert/strict";

import {
  coverageArrayEntries,
  coverageIncludeEntries,
  measuresSharedDir,
  stripComments,
} from "../coverage-owner.mjs";
import { isPhantom } from "../coverage-exclusions.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const read = (p) => readFileSync(join(ROOT, p), "utf8");

/**
 * Each package whose `src/` links a shared dir, with the dir and its config:
 * read from the symlinks, as the script reads them.
 */
const CONSUMERS = readdirSync(join(ROOT, "packages")).flatMap((pkg) => {
  const src = join(ROOT, "packages", pkg, "src");

  return existsSync(src)
    ? readdirSync(src, { withFileTypes: true })
        .filter((entry) => entry.isSymbolicLink())
        .map((entry) => [
          readlinkSync(join(src, entry.name)).split("/").at(-1),
          `packages/${pkg}/vitest.config.mts`,
        ])
    : [];
});

test("every consumer's config is recognised as measuring its dir", () => {
  // Non-vacuity: each of the three dirs has consumers.
  assert.deepEqual([...new Set(CONSUMERS.map(([dir]) => dir))].sort(), [
    "browser-env",
    "dom-utils",
    "ssr",
  ]);
  for (const [dir, cfg] of CONSUMERS) {
    assert.equal(
      measuresSharedDir(read(cfg), dir),
      true,
      `${cfg} should be recognised as measuring shared/${dir}`,
    );
  }
});

test("the premise holds — consumers DO spell the glob in prose", () => {
  // If a config stops mentioning the glob in a comment, the vacuum cell below
  // stops discriminating, and it would stop SILENTLY. So the premise is pinned:
  // stripping comments must remove at least one mention for at least one
  // consumer.
  const withProse = CONSUMERS.filter(([dir, cfg]) => {
    const raw = read(cfg);
    const code = stripComments(raw);
    const count = (t) => t.split(`shared/${dir}`).length - 1;

    return count(raw) > count(code);
  });

  assert.ok(
    withProse.length >= 2,
    `expected at least two consumer configs to mention their glob in prose, got ${withProse.length}`,
  );
});

test("a glob mentioned ONLY in a comment does not measure the dir", () => {
  // The defect, as a fixture: a config whose shared entry survives only
  // in its comment.
  const commentOnly = `
    // react measures the whole shared/dom-utils tree through
    // "../../shared/dom-utils/**/*.ts".
    config.test.coverage.allowExternal = true;
    config.test.coverage.include = ["src/**/*.ts", "src/**/*.tsx"];
  `;

  assert.equal(measuresSharedDir(commentOnly, "dom-utils"), false);
  assert.deepEqual(coverageIncludeEntries(commentOnly), [
    "src/**/*.ts",
    "src/**/*.tsx",
  ]);
});

test("`allowExternal` in a comment alone does not measure the dir either", () => {
  const commentedFlag = `
    // allowExternal is set by the base config
    config.test.coverage.include = ["../../shared/dom-utils/**/*.ts"];
  `;

  assert.equal(measuresSharedDir(commentedFlag, "dom-utils"), false);
});

/**
 * What coverage leaves out by the role of a file, in the base config's order
 * (IMPLEMENTATION_NOTES "Coverage leaves files out by role, and Sonar's
 * coverage exclusions are generated").
 */
const ROLE_EXCLUDE = [
  "**/node_modules/**",
  "**/dist/**",
  "**/coverage/**",
  "**/.stryker-tmp/**",
  "**/tests/**",
  "**/*.config.*",
  "**/*.d.ts",
  "**/*.test.{ts,tsx}",
  "**/*.spec.{ts,tsx}",
  "**/__mocks__/**",
  "**/__fixtures__/**",
];

/**
 * Vitest's reading of each package's config, from the package's directory, as
 * `vitest run` reads it there: the config it finds, and the coverage options
 * that config sets, with what vitest adds. Vitest's coverage provider then
 * names the files the report takes: those it globs from `include` when no test
 * loads them (`getUntestedFiles`), and those of the listed code files it admits
 * when a test loads one (`isIncluded`). The provider gets a reports directory
 * of its own, which it empties, and `cleanAfterRun` releases the lock it takes
 * in the system's temporary directory. The script writes its answers to the
 * file its first argument names, so nothing a plugin prints can garble them.
 */
const RESOLVE = `
  import { readFileSync, writeFileSync } from "node:fs";
  import { join, relative } from "node:path";
  import { createVitest, resolveConfig } from "vitest/node";

  const [out, reports, list, ...names] = process.argv.slice(1);
  const root = process.cwd();
  const code = JSON.parse(readFileSync(list, "utf8")).map((file) =>
    join(root, file),
  );
  const resolved = {};

  for (const name of names) {
    const dir = join(root, "packages", name);

    process.chdir(dir);
    const viteConfig = await resolveConfig({ root: dir, watch: false });
    const coverage = viteConfig.test.coverage;
    const vitest = await createVitest({
      root: dir,
      watch: false,
      coverage: { reportsDirectory: join(reports, name) },
    });
    let untested;
    let admitted;

    try {
      const provider = await vitest.createCoverageProvider();

      try {
        untested = await provider.getUntestedFiles([]);
        admitted = code.filter((file) => provider.isIncluded(file));
      } finally {
        await provider.cleanAfterRun();
      }
    } finally {
      await vitest.close();
    }

    resolved[name] = {
      configFile: viteConfig.configFile,
      allowExternal: coverage.allowExternal === true,
      enabled: coverage.enabled,
      exclude: coverage.exclude,
      include: coverage.include,
      reportsDirectory: coverage.reportsDirectory,
      thresholds: coverage.thresholds,
      untested: untested.map((file) => relative(root, file)).sort(),
      admitted: admitted.map((file) => relative(root, file)).sort(),
    };
  }
  writeFileSync(out, JSON.stringify(resolved));
`;

/**
 * The tracked code files under `dir`, from the repository root: no symlink, and
 * no file whose role leaves it out.
 */
function codeFiles(dir) {
  return spawnSync("git", ["ls-files", "-s", "--", dir], {
    cwd: ROOT,
    encoding: "utf8",
  })
    .stdout.split("\n")
    .filter((line) => line !== "" && !line.startsWith("120000 "))
    .map((line) => line.slice(line.indexOf("\t") + 1))
    .filter(
      (path) =>
        /\.(?:ts|tsx|svelte)$/.test(path) &&
        !ROLE_EXCLUDE.some((glob) => matchesGlob(path, glob)),
    );
}

/** The shared dirs a package's `include` entries name. */
const sharedDirsOf = (options) =>
  options.include
    .map((entry) => /(?:^|\/)shared\/([a-z-]+)\//.exec(entry)?.[1])
    .filter((dir) => dir !== undefined);

let resolution;

/**
 * Each package's resolution, run once for the cells that read it: the names
 * of the packages with a `vitest.config.mts`, and per name what `RESOLVE`
 * answers, with the code files of every package's `src` and of every shared
 * dir as the files `isIncluded` is asked about.
 */
function resolvePackages() {
  if (resolution !== undefined) return resolution;

  const names = readdirSync(join(ROOT, "packages"))
    .filter((name) =>
      existsSync(join(ROOT, "packages", name, "vitest.config.mts")),
    )
    .sort();
  const code = [
    ...codeFiles("packages").filter((path) =>
      /^packages\/[^/]+\/src\//.test(path),
    ),
    ...codeFiles("shared"),
  ];
  const scratch = mkdtempSync(join(tmpdir(), "coverage-resolve-"));

  try {
    const out = join(scratch, "resolved.json");
    const list = join(scratch, "code.json");

    writeFileSync(list, JSON.stringify(code));
    const run = spawnSync(
      process.execPath,
      [
        "--input-type=module",
        "-e",
        RESOLVE,
        out,
        join(scratch, "reports"),
        list,
        ...names,
      ],
      { cwd: ROOT, encoding: "utf8", timeout: 120_000 },
    );

    assert.equal(run.status, 0, run.error?.message ?? run.stderr);
    resolution = {
      code,
      names,
      resolved: JSON.parse(readFileSync(out, "utf8")),
    };
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }

  return resolution;
}

test("every package's coverage options resolve by role, and isPhantom reads its thresholds as vitest does", () => {
  // A name in `exclude`, or an `include` that narrows by name, leaves out a
  // file with code in that package — a name in the base list does it in all of
  // them at once (#1838). This cell holds the options; the next one, the files
  // they take. A package that links a shared dir measures it — `allowExternal`
  // and an `include` entry naming the dir — and holds its own code by the
  // `src/**` glob alone, with no threshold of the whole report: the gate of
  // `shared/` sums the dir's reports.
  const { names, resolved } = resolvePackages();
  const metrics = ["branches", "functions", "lines", "statements"];

  assert.deepEqual(Object.keys(resolved), names);
  for (const name of names) {
    const options = resolved[name];
    const src = join(ROOT, "packages", name, "src");
    const symlinks = existsSync(src)
      ? readdirSync(src, { withFileTypes: true }).filter((entry) =>
          entry.isSymbolicLink(),
        )
      : [];
    const links = symlinks.map((entry) => `src/${entry.name}/**`);
    const linked = symlinks.map((entry) =>
      readlinkSync(join(src, entry.name)).split("/").at(-1),
    );

    assert.equal(
      options.configFile,
      join(ROOT, "packages", name, "vitest.config.mts"),
      `${name}: the config vitest picks`,
    );
    assert.equal(options.enabled, true, `${name}: coverage.enabled`);
    assert.equal(
      options.reportsDirectory,
      "./coverage",
      `${name}: reportsDirectory`,
    );
    const exclude = [...links, ...ROLE_EXCLUDE];

    // Vitest appends its own entries after these.
    assert.deepEqual(
      options.exclude.slice(0, exclude.length),
      exclude,
      `${name}: exclude`,
    );
    assert.deepEqual(
      sharedDirsOf(options),
      linked,
      `${name}: it measures the shared dirs it links`,
    );
    assert.equal(
      options.allowExternal,
      linked.length > 0,
      `${name}: allowExternal admits a shared dir`,
    );
    if (linked.length > 0) {
      for (const metric of metrics) {
        assert.equal(
          options.thresholds[metric],
          undefined,
          `${name}: no ${metric} threshold over a report that holds shared/`,
        );
        assert.equal(
          typeof options.thresholds["src/**"]?.[metric],
          "number",
          `${name}: the src/** glob holds its own ${metric}`,
        );
      }
    }
    assert.equal(
      isPhantom(ROOT, name),
      metrics.some(
        (metric) =>
          options.thresholds[metric] < 100 ||
          options.thresholds["src/**"]?.[metric] < 100,
      ),
      `${name}: isPhantom's reading of its thresholds`,
    );
  }
  // Each answer and each kind of package occurs, so the cell discriminates.
  for (const holds of [
    (name) => isPhantom(ROOT, name),
    (name) => !isPhantom(ROOT, name),
    (name) => resolved[name].allowExternal,
    (name) => !resolved[name].allowExternal,
  ]) {
    assert.ok(names.some(holds), String(holds));
  }
});

test("every package's report takes its own code files and its shared dir's, whether a test loads them or not (#2694)", () => {
  // Vitest's coverage provider answers, so the `include` forms are held to the
  // matching of the vitest installed. A file no test loads enters the report
  // only through the glob of `include` from the package's directory, and a
  // form that reaches no file from there leaves it out with the run at 100 %.
  // A file a test loads enters through its path, and a consumer's tests load
  // files of core and sources too.
  const { code, names, resolved } = resolvePackages();
  let shared = 0;

  for (const name of names) {
    const options = resolved[name];
    const files = [
      ...codeFiles(`packages/${name}/src`),
      ...sharedDirsOf(options).flatMap((dir) => codeFiles(`shared/${dir}`)),
    ].sort();

    assert.ok(files.length > 0, `${name}: no code file to hold`);
    assert.deepEqual(
      options.untested,
      files,
      `${name}: the files its report takes when no test loads them`,
    );
    assert.deepEqual(
      options.admitted,
      files,
      `${name}: the listed code files its report admits when a test loads them`,
    );
    shared += files.filter((file) => file.startsWith("shared/")).length;
  }
  // Both halves discriminate: consumers hold shared files, and the list asked
  // about holds files that every package's report refuses.
  assert.ok(shared > 0, "no consumer holds a shared file");
  for (const name of names) {
    assert.ok(
      code.length > resolved[name].admitted.length,
      `${name}: no listed file to refuse`,
    );
  }
});

test("the parser reads the ARRAY, not the file", () => {
  // ⚠ The four cells below pin defensive terms that no other assertion reaches.
  // Mutation-checked: removing any of them left the rest of this file green.

  // (1) The glob in CODE but outside the include array. Without the slice bound
  // the scan returns literals from the whole file, which is a weaker rerun of
  // the very defect this module exists to fix — a mention, not an entry.
  const elsewhere = `
    const somewhereElse = ["../../shared/dom-utils/**/*.ts"];
    config.test.coverage.allowExternal = true;
    config.test.coverage.include = ["src/**/*.ts"];
  `;

  assert.equal(measuresSharedDir(elsewhere, "dom-utils"), false);

  // (2) No `coverage.include` at all. Without the `-1` guard the bracket search
  // starts at 0 and picks the first array in the file, whatever it is.
  const noInclude = `
    const unrelated = ["../../shared/dom-utils/**/*.ts"];
    config.test.coverage.allowExternal = true;
  `;

  assert.deepEqual(coverageArrayEntries(noInclude, "include"), []);
  assert.equal(measuresSharedDir(noInclude, "dom-utils"), false);

  // (3) A shape the parser does not understand must yield nothing rather than
  // a partial list — a half-read array is worse than an unread one.
  const malformed = `config.test.coverage.include = buildIncludes();`;

  assert.deepEqual(coverageArrayEntries(malformed, "include"), []);

  // (4) A literal inside a call is not an entry: of `[...base.filter(…), "x"]`
  // the filtered-out pattern stays out.
  const filtered = `config.test.coverage.include = [
    ...config.test.coverage.include.filter((p) => p !== "../../shared/dom-utils/**/*.ts"),
    "src/**/*.ts",
  ];`;

  assert.deepEqual(coverageArrayEntries(filtered, "include"), ["src/**/*.ts"]);
});

test("some consumer of each shared dir passes its symlink alias to lint (#1913)", () => {
  // eslint's globs do not descend into a symlinked dir while walking a parent,
  // so `eslint src/` linted a consumer's own files and none of the shared ones.
  // Measured before the fix: ssr-data-plugin reported 0 problems over 8 files;
  // rooted at the alias, 49 over 9.
  const dirs = [...new Set(CONSUMERS.map(([dir]) => dir))];

  // Non-vacuity: an empty list would satisfy every assertion in the loop.
  assert.ok(dirs.length >= 3, "expected at least three shared dirs");

  for (const dir of dirs) {
    const linting = CONSUMERS.filter(([of]) => of === dir).filter(([, cfg]) => {
      const pkgDir = join(ROOT, dirname(cfg));
      const srcDir = join(pkgDir, "src");
      const alias = readdirSync(srcDir).find(
        (entry) =>
          lstatSync(join(srcDir, entry)).isSymbolicLink() &&
          join(srcDir, readlinkSync(join(srcDir, entry))) ===
            join(ROOT, "shared", dir),
      );
      const { scripts } = JSON.parse(
        readFileSync(join(pkgDir, "package.json"), "utf8"),
      );

      return ["lint", "lint:fix"].every((key) =>
        scripts[key].includes(`src/${alias}/`),
      );
    });

    assert.ok(linting.length > 0, `no consumer of shared/${dir} lints it`);
  }
});

test("the alias is DERIVED from the symlink, not hardcoded", () => {
  // A hardcoded map would pass every cell above and stop being true the moment
  // an alias is renamed — the rename would silently un-lint the dir instead of
  // failing here.
  // ⚠ stripComments, not the raw text. Measured: with the raw file a hardcoded
  // alias map passes both regexes as long as ONE comment line still mentions
  // `readlinkSync(` — i.e. the cell would green-light exactly the thing it
  // exists to refuse. Same defect #1838 found in the coverage-owner predicate.
  const script = stripComments(read("scripts/check-coverage-scope.mjs"));

  assert.match(script, /readlinkSync\(/);
  // The derivation compares against shared/<dir>; a hardcoded map would not.
  assert.match(script, /join\(SHARED_DIR, dir\)/);
});

test("the CLI script delegates to this predicate", () => {
  // Wiring pin: without it the module can be correct while the script keeps its
  // own inline substring match, and every cell above stays green.
  const script = read("scripts/check-coverage-scope.mjs");

  assert.match(script, /from "\.\/coverage-owner\.mjs"/);
  assert.match(script, /measuresSharedDir\(/);
});

// ── The script, run the way its callers run it (#2541) ──────────────────────
//
// The cells above hold the predicate and read the script's text; none of
// them runs it. `pnpm lint:coverage-scope` (both hooks, Repo Lints) and
// `--emit` (the coverage and Sonar steps of CI) run the FILE, so these cells do: the real
// script, with `cwd` at a fixture tree, because it takes its root from the
// working directory and `pnpm` hands it the repository root. Each drift cell
// plants ONE departure from a tree the script accepts and expects the one line
// that names it.
//
// ⚠ The fixture carries a public `svelte` package because the script's
// `SIZE_LIMIT_EXCEPTIONS` names it; renaming that exception reds the control.

const SCRIPT = join(ROOT, "scripts/check-coverage-scope.mjs");

/**
 * A tree the script accepts: `a` produces coverage; `b` (private) and `svelte`
 * have no tests; `b` builds a second
 * entry, `./extra`, from `src/extra/`, as angular builds `./ssr` from
 * `src/ssr/`; `consumer` links `shared/dx` through
 * `src/dx-alias`, measures it and lints it, and the `test` task of the
 * `shared` workspace sums its report.
 */
const acceptedTree = () => ({
  "packages/a/package.json": JSON.stringify({ name: "@fx/a" }),
  "packages/a/src/index.ts": "export const a = 1;\n",
  "packages/a/tests/a.test.ts": "\n",
  "packages/a/vitest.config.mts":
    "thresholds: { statements: 100, branches: 100, functions: 100, lines: 100 }\n",
  "packages/b/package.json": JSON.stringify({
    name: "@fx/b",
    private: true,
    exports: {
      ".": { "@real-router/internal-source": "./src/index.ts" },
      "./extra": { "@real-router/internal-source": "./src/extra/index.ts" },
    },
  }),
  "packages/b/src/index.ts": "export const b = 1;\n",
  "packages/b/src/extra/index.ts": "export const extra = 1;\n",
  "packages/svelte/package.json": JSON.stringify({ name: "@fx/svelte" }),
  "packages/svelte/src/index.ts": "export const svelte = 1;\n",
  "packages/consumer/package.json": JSON.stringify({
    name: "@fx/consumer",
    scripts: {
      lint: "eslint src/ src/dx-alias/",
      "lint:fix": "eslint --fix src/ src/dx-alias/",
    },
  }),
  "packages/consumer/src/index.ts": "export const consumer = 1;\n",
  "packages/consumer/tests/consumer.test.ts": "\n",
  "packages/consumer/vitest.config.mts":
    "config.test.coverage.allowExternal = true;\n" +
    'config.test.coverage.include = ["src/**/*.ts", "../../shared/dx/**/*.ts"];\n',
  "shared/dx/index.ts": "export const dx = 1;\n",
  "shared/package.json": JSON.stringify({
    name: "@fx/shared",
    scripts: { test: "node ../scripts/shared-coverage.mjs" },
  }),
  "shared/turbo.json": JSON.stringify({
    extends: ["//"],
    tasks: { test: { dependsOn: ["@fx/consumer#test"] } },
  }),
  ".size-limit.js":
    'export default [esm("a", "1 kB"), esm("consumer", "1 kB")];\n',
  "turbo.json": JSON.stringify({
    tasks: Object.fromEntries(
      ["bundle", "lint", "test", "type-check"].map((task) => [
        task,
        { inputs: ["src/**/*.ts"] },
      ]),
    ),
  }),
  "packages/consumer/turbo.json": JSON.stringify({
    extends: ["//"],
    tasks: Object.fromEntries(
      ["bundle", "lint", "test", "type-check"].map((task) => [
        task,
        { inputs: ["$TURBO_EXTENDS$", "../../shared/dx/**/*.ts"] },
      ]),
    ),
  }),
});

const ALIAS_PATH = "packages/consumer/src/dx-alias";
const ALIAS_TARGET = "../../../shared/dx";
const LCOV = "TN:\nend_of_record\n";

/**
 * Builds the accepted tree, lets `plant` depart from it, and runs the script
 * there. `alias` is the symlink's target, or `null` for no symlink; `links`
 * plants further symlinks as `[path, target]` pairs.
 */
function runScript({
  plant = () => {},
  alias = ALIAS_TARGET,
  links = [],
  args = [],
} = {}) {
  const root = mkdtempSync(join(tmpdir(), "coverage-scope-"));

  try {
    const tree = acceptedTree();

    plant(tree);

    for (const [file, text] of Object.entries(tree)) {
      mkdirSync(dirname(join(root, file)), { recursive: true });
      writeFileSync(join(root, file), text);
    }

    if (alias !== null) {
      symlinkSync(alias, join(root, ALIAS_PATH));
    }

    for (const [path, target] of links) {
      mkdirSync(dirname(join(root, path)), { recursive: true });
      symlinkSync(target, join(root, path));
    }

    const run = spawnSync(process.execPath, [SCRIPT, ...args], {
      cwd: root,
      encoding: "utf8",
    });

    return { status: run.status, stdout: run.stdout, stderr: run.stderr };
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

/** The report's drift lines: `  - <what drifted>`. */
const driftLines = (stderr) =>
  stderr.split("\n").filter((line) => line.startsWith("  - "));

test("CONTROL — the script accepts the tree every drift cell departs from", () => {
  const run = runScript();

  assert.equal(run.status, 0, run.stderr);
  assert.match(
    run.stderr,
    /✓ Coverage scope in sync: 3 public packages size-tracked \(exceptions: svelte\); shared\/ consumers keyed on their dir: 1; code outside src\/: none \(4 packages, 1 src\/ links into shared\/\)\./,
  );
});

test("CONTROL — a tree without a shared dir needs no gate of shared/", () => {
  // A fork's tree as the trusted Sonar job may meet it: no `shared/` at all.
  const run = runScript({
    alias: null,
    plant: (tree) => {
      for (const file of Object.keys(tree)) {
        if (
          file.startsWith("shared/") ||
          file === "packages/consumer/turbo.json"
        ) {
          delete tree[file];
        }
      }
      tree["packages/consumer/package.json"] = JSON.stringify({
        name: "@fx/consumer",
        scripts: { lint: "eslint src/", "lint:fix": "eslint --fix src/" },
      });
      tree["packages/consumer/vitest.config.mts"] =
        'config.test.coverage.include = ["src/**/*.ts"];\n';
    },
  });

  assert.equal(run.status, 0, run.stderr);
  assert.deepEqual(driftLines(run.stderr), []);
});

test("CONTROL — on the repository, check 6 walks every package and every src/ link", () => {
  // Check 6 passes by finding nothing when its walk stops reaching the tree,
  // and the fixture above cannot tell. The repository can: the counts the
  // script prints must be the ones the manifests and git's index give.
  const packages = readdirSync(join(ROOT, "packages")).filter((name) =>
    existsSync(join(ROOT, "packages", name, "package.json")),
  ).length;
  const links = spawnSync("git", ["ls-files", "-s", "--", "packages"], {
    cwd: ROOT,
    encoding: "utf8",
  })
    .stdout.split("\n")
    .filter(
      (line) => line.startsWith("120000 ") && line.includes("/src/"),
    ).length;
  const run = spawnSync(process.execPath, [SCRIPT], {
    cwd: ROOT,
    encoding: "utf8",
  });

  assert.ok(packages > 0 && links > 0, "nothing to compare the walk against");
  assert.equal(run.status, 0, run.stderr);
  assert.match(
    run.stderr,
    new RegExp(
      `code outside src/: none \\(${packages} packages, ${links} src/ links into shared/\\)\\.$`,
      "m",
    ),
  );
});

test("CONTROL — one consumer that lints a shared dir is enough", () => {
  // Two more consumers of `shared/dx`, measuring it, keyed on it and awaited
  // by the gate, and read before `consumer`: one has no scripts, one no lint
  // script.
  const run = runScript({
    links: [
      ["packages/bare/src/dx", "../../../shared/dx"],
      ["packages/blank/src/dx", "../../../shared/dx"],
    ],
    plant: (tree) => {
      for (const [name, scripts] of [
        ["bare", undefined],
        ["blank", { test: "vitest" }],
      ]) {
        tree[`packages/${name}/package.json`] = JSON.stringify({
          name: `@fx/${name}`,
          private: true,
          scripts,
        });
        tree[`packages/${name}/src/index.ts`] = "export const one = 1;\n";
        tree[`packages/${name}/vitest.config.mts`] =
          tree["packages/consumer/vitest.config.mts"];
        tree[`packages/${name}/turbo.json`] =
          tree["packages/consumer/turbo.json"];
      }
      tree["shared/turbo.json"] = JSON.stringify({
        tasks: {
          test: {
            dependsOn: ["@fx/consumer#test", "@fx/bare#test", "@fx/blank#test"],
          },
        },
      });
    },
  });

  assert.equal(run.status, 0, run.stderr);
});

test("generated and dot-directories and symlinks are not walked", () => {
  const run = runScript({
    links: [
      ["shared/extra", "dx"],
      ["packages/linked", "a/src"],
    ],
    plant: (tree) => {
      tree["packages/a/dist/index.js"] = "\n";
      tree["packages/a/coverage/lcov-report/prettify.js"] = "\n";
      tree["packages/a/node_modules/x/index.js"] = "\n";
      tree["packages/a/.turbo/cache.js"] = "\n";
      // What a removed package leaves on a machine: no manifest, its
      // generated directories, a file that is not code.
      tree["packages/gone/node_modules/x/index.js"] = "\n";
      tree["packages/gone/dist/index.js"] = "\n";
      tree["packages/gone/.turbo/cache.js"] = "\n";
      tree["packages/notes.md"] = "\n";
      tree["shared/node_modules/x/index.js"] = "\n";
      tree["shared/coverage/lcov-report/prettify.js"] = "\n";
      tree["shared/.claude/hook.js"] = "\n";
    },
  });

  assert.equal(run.status, 0, run.stderr);
});

test("a package without src/ is walked without error", () => {
  const run = runScript({
    plant: (tree) => {
      tree["packages/c/package.json"] = JSON.stringify({
        name: "@fx/c",
        private: true,
      });
    },
  });

  assert.equal(run.status, 0, run.stderr);
});

test("package-root config files and scripts/ hold code legitimately", () => {
  const run = runScript({
    plant: (tree) => {
      for (const file of [
        "eslint.config.mjs",
        "rollup.config.mjs",
        "rollup.external.d.mts",
        "stryker.config.mjs",
        "svelte.config.js",
        "tsdown.config.mts",
        "vitest.config.properties.mts",
        "vitest.stryker.config.mts",
        "scripts/build.mjs",
      ]) {
        tree[`packages/a/${file}`] = "\n";
      }
    },
  });

  assert.equal(run.status, 0, run.stderr);
});

/** One planted departure per line the report can print. */
const DRIFTS = [
  {
    // The #1838 shape through the CLI: the include glob survives only in a
    // comment, which is what the text match this script delegates away from
    // would have accepted.
    name: "a consumer that names its shared dir only in a comment",
    plant: (tree) => {
      tree["packages/consumer/vitest.config.mts"] =
        "config.test.coverage.allowExternal = true;\n" +
        '// "../../shared/dx/**/*.ts" is measured here\n' +
        'config.test.coverage.include = ["src/**/*.ts"];\n';
    },
    line: /packages\/consumer: links shared\/dx but its vitest\.config\.mts does not measure it/,
  },
  {
    // Without the symlink the package links no shared dir: its turbo.json and
    // the gate's wait for it go too, and so does its measuring config.
    name: "a shared dir no package links",
    alias: null,
    plant: (tree) => {
      delete tree["packages/consumer/turbo.json"];
      tree["packages/consumer/vitest.config.mts"] = "\n";
      tree["shared/turbo.json"] = JSON.stringify({
        tasks: { test: { dependsOn: [] } },
      });
    },
    line: /shared\/dx: no package's src\/ links it, so no report measures it/,
  },
  {
    name: "a package that measures a shared dir its src/ does not link",
    plant: (tree) => {
      tree["packages/a/vitest.config.mts"] =
        "config.test.coverage.allowExternal = true;\n" +
        'config.test.coverage.include = ["src/**/*.ts", "../../shared/dx/**/*.ts"];\n';
    },
    line: /packages\/a: measures shared\/dx for coverage but its src\/ links no shared\/dx/,
  },
  {
    name: "a shared dir no consumer lints: lint does not pass the alias",
    plant: (tree) => {
      const pkg = JSON.parse(tree["packages/consumer/package.json"]);

      pkg.scripts.lint = "eslint src/";
      tree["packages/consumer/package.json"] = JSON.stringify(pkg);
    },
    line: /shared\/dx: no consumer passes its src\/ link to both "lint" and "lint:fix"/,
  },
  {
    name: "a shared dir no consumer lints: lint:fix does not pass the alias",
    plant: (tree) => {
      const pkg = JSON.parse(tree["packages/consumer/package.json"]);

      pkg.scripts["lint:fix"] = "eslint --fix src/";
      tree["packages/consumer/package.json"] = JSON.stringify(pkg);
    },
    line: /shared\/dx: no consumer passes its src\/ link to both "lint" and "lint:fix"/,
  },
  {
    name: "a gate that does not wait for a consumer's test",
    plant: (tree) => {
      tree["shared/turbo.json"] = JSON.stringify({
        tasks: { test: { dependsOn: [] } },
      });
    },
    line: /shared\/turbo\.json: task "test" does not wait for @fx\/consumer#test/,
  },
  {
    name: "a gate with no turbo.json",
    plant: (tree) => {
      delete tree["shared/turbo.json"];
    },
    line: /shared\/turbo\.json: task "test" does not wait for @fx\/consumer#test/,
  },
  {
    name: "a gate that waits for the test of a package that links nothing",
    plant: (tree) => {
      tree["shared/turbo.json"] = JSON.stringify({
        tasks: { test: { dependsOn: ["@fx/consumer#test", "@fx/a#test"] } },
      });
    },
    line: /shared\/turbo\.json: task "test" waits for @fx\/a#test, which is not the test of a package that links a shared\/ dir/,
  },
  {
    name: "a shared workspace whose test does not run the gate",
    plant: (tree) => {
      tree["shared/package.json"] = JSON.stringify({
        name: "@fx/shared",
        scripts: { test: "vitest" },
      });
    },
    line: /shared\/package\.json: "test" is not "node \.\.\/scripts\/shared-coverage\.mjs"/,
  },
  {
    name: "a gate whose turbo.json has no tasks",
    plant: (tree) => {
      tree["shared/turbo.json"] = JSON.stringify({ extends: ["//"] });
    },
    line: /shared\/turbo\.json: task "test" does not wait for @fx\/consumer#test/,
  },
  {
    name: "a gate whose turbo.json has no test task",
    plant: (tree) => {
      tree["shared/turbo.json"] = JSON.stringify({ tasks: {} });
    },
    line: /shared\/turbo\.json: task "test" does not wait for @fx\/consumer#test/,
  },
  {
    name: "a gate whose test task waits for nothing",
    plant: (tree) => {
      tree["shared/turbo.json"] = JSON.stringify({ tasks: { test: {} } });
    },
    line: /shared\/turbo\.json: task "test" does not wait for @fx\/consumer#test/,
  },
  {
    name: "a shared workspace without a manifest",
    plant: (tree) => {
      delete tree["shared/package.json"];
    },
    line: /shared\/package\.json: "test" is not "node \.\.\/scripts\/shared-coverage\.mjs"/,
  },
  {
    name: "a shared workspace without scripts",
    plant: (tree) => {
      tree["shared/package.json"] = JSON.stringify({ name: "@fx/shared" });
    },
    line: /shared\/package\.json: "test" is not "node \.\.\/scripts\/shared-coverage\.mjs"/,
  },
  {
    // `consumer` lints the link to `shared/ex` and not the one to `shared/dx`.
    name: "a consumer that lints the link to another of its dirs",
    links: [["packages/consumer/src/ex-alias", "../../../shared/ex"]],
    plant: (tree) => {
      tree["shared/ex/index.ts"] = "export const ex = 1;\n";
      const pkg = JSON.parse(tree["packages/consumer/package.json"]);

      pkg.scripts = {
        lint: "eslint src/ src/ex-alias/",
        "lint:fix": "eslint --fix src/ src/ex-alias/",
      };
      tree["packages/consumer/package.json"] = JSON.stringify(pkg);
      tree["packages/consumer/vitest.config.mts"] =
        "config.test.coverage.allowExternal = true;\n" +
        'config.test.coverage.include = ["src/**/*.ts", "../../shared/dx/**/*.ts", "../../shared/ex/**/*.ts"];\n';
      const turbo = JSON.parse(tree["packages/consumer/turbo.json"]);

      for (const task of Object.values(turbo.tasks)) {
        task.inputs.push("../../shared/ex/**/*.ts");
      }
      tree["packages/consumer/turbo.json"] = JSON.stringify(turbo);
    },
    line: /shared\/dx: no consumer passes its src\/ link to both "lint" and "lint:fix"/,
  },
  {
    name: "a package with tests but no vitest.config.mts",
    plant: (tree) => {
      delete tree["packages/a/vitest.config.mts"];
    },
    line: /packages\/a: has tests\/ but no vitest\.config\.mts/,
  },
  {
    name: "a public package with no bundle-size entry",
    plant: (tree) => {
      tree[".size-limit.js"] = 'export default [esm("consumer", "1 kB")];\n';
    },
    line: /\.size-limit\.js: npm-public package "a" has no bundle-size entry/,
  },
  {
    name: "a size-limit exception that also has a size entry",
    plant: (tree) => {
      tree[".size-limit.js"] =
        'export default [esm("a", "1 kB"), esm("consumer", "1 kB"), esm("svelte", "1 kB")];\n';
    },
    line: /\.size-limit\.js: "svelte" has a size entry yet is also in SIZE_LIMIT_EXCEPTIONS/,
  },
  {
    name: "a size-limit exception that is not a package",
    plant: (tree) => {
      delete tree["packages/svelte/package.json"];
      delete tree["packages/svelte/src/index.ts"];
    },
    line: /SIZE_LIMIT_EXCEPTIONS lists "svelte" which is not a package/,
  },
  {
    name: "a shared consumer with no turbo.json",
    plant: (tree) => {
      delete tree["packages/consumer/turbo.json"];
    },
    line: /packages\/consumer: src\/ links shared\/dx but the package has no turbo\.json/,
  },
  {
    name: "a shared consumer whose task does not list the dir",
    plant: (tree) => {
      const turbo = JSON.parse(tree["packages/consumer/turbo.json"]);

      turbo.tasks.lint.inputs = ["$TURBO_EXTENDS$"];
      tree["packages/consumer/turbo.json"] = JSON.stringify(turbo);
    },
    line: /packages\/consumer\/turbo\.json: task "lint" does not list \.\.\/\.\.\/shared\/dx\//,
  },
  {
    // `type-check:tests` is keyed only where the package has the script.
    name: "a shared consumer with a type-check:tests task that does not list the dir",
    plant: (tree) => {
      const pkg = JSON.parse(tree["packages/consumer/package.json"]);

      pkg.scripts["type-check:tests"] = "tsc --noEmit";
      tree["packages/consumer/package.json"] = JSON.stringify(pkg);
    },
    line: /packages\/consumer\/turbo\.json: task "type-check:tests" does not list \.\.\/\.\.\/shared\/dx\//,
  },
  {
    name: "a package that lists a shared dir its src/ does not link",
    plant: (tree) => {
      tree["packages/a/turbo.json"] = JSON.stringify({
        extends: ["//"],
        tasks: {
          test: { inputs: ["$TURBO_EXTENDS$", "../../shared/dx/**/*.ts"] },
        },
      });
    },
    line: /packages\/a\/turbo\.json: task "test" lists \.\.\/\.\.\/shared\/dx\/\*\*\/\*\.ts, but src\/ links no shared\/dx/,
  },
  {
    name: "a root task that lists shared/ for every package",
    plant: (tree) => {
      const turbo = JSON.parse(tree["turbo.json"]);

      turbo.tasks.test.inputs.push("../../shared/**/*.ts");
      tree["turbo.json"] = JSON.stringify(turbo);
    },
    line: /turbo\.json: task "test" lists \.\.\/\.\.\/shared\/\*\*\/\*\.ts for every package/,
  },
  {
    // The #2627 shape: an entry point built from a directory beside `src/`.
    name: "an entry point built from outside src/",
    plant: (tree) => {
      const pkg = JSON.parse(tree["packages/b/package.json"]);

      pkg.exports["./extra"]["@real-router/internal-source"] = "./lib/index.ts";
      tree["packages/b/package.json"] = JSON.stringify(pkg);
    },
    line: /packages\/b\/package\.json: exports "\.\/extra" is built from \.\/lib\/index\.ts, outside src\//,
  },
  {
    // The condition can sit under another one; the walk still finds it.
    name: "an entry point built from outside src/, named by a nested condition",
    plant: (tree) => {
      const pkg = JSON.parse(tree["packages/b/package.json"]);

      pkg.exports["./extra"] = {
        import: {
          "@real-router/internal-source": "./lib/index.ts",
          default: "./dist/extra.js",
        },
      };
      tree["packages/b/package.json"] = JSON.stringify(pkg);
    },
    line: /packages\/b\/package\.json: exports "\.\/extra" is built from \.\/lib\/index\.ts, outside src\//,
  },
  {
    // Nested, as angular's `ssr/components/*` was: the walk must descend.
    name: "code in a directory that is not src/, tests/ or scripts/",
    plant: (tree) => {
      tree["packages/b/lib/deep/helper.ts"] = "export const helper = 1;\n";
    },
    line: /packages\/b\/lib\/deep\/helper\.ts: code outside src\/, tests\/ and scripts\//,
  },
  {
    name: "a Svelte component outside src/",
    plant: (tree) => {
      tree["packages/b/lib/Widget.svelte"] = "<p>widget</p>\n";
    },
    line: /packages\/b\/lib\/Widget\.svelte: code outside src\/, tests\/ and scripts\//,
  },
  {
    name: "a code file at the package root that is not a config file",
    plant: (tree) => {
      tree["packages/b/index.ts"] = "export const b = 1;\n";
    },
    line: /packages\/b\/index\.ts: code outside src\/, tests\/ and scripts\//,
  },
  {
    name: "a symlink under src/ that leads outside shared/",
    links: [["packages/b/src/sibling", "../../a/src"]],
    line: /packages\/b\/src\/sibling: a symlink under src\/ that leads to packages\/a\/src, not into shared\//,
  },
  {
    name: "a symlink under src/ that leads to shared/ itself",
    links: [["packages/b/src/everything", "../../../shared"]],
    line: /packages\/b\/src\/everything: a symlink under src\/ that leads to shared, not into shared\//,
  },
  {
    name: "a symlink at the package root",
    links: [["packages/b/vendor", "../a/src"]],
    line: /packages\/b\/vendor: a symlink outside src\//,
  },
  {
    name: "code directly in packages/",
    plant: (tree) => {
      tree["packages/stray.ts"] = "export const stray = 1;\n";
    },
    line: /packages\/stray\.ts: code in packages\/ outside a package directory \(packages\/<name>\/ with a package\.json\)/,
  },
  {
    // jscpd reads it through `packages/*/src/`; Sonar's scope skips it.
    name: "code in a directory of packages/ without a package.json",
    plant: (tree) => {
      tree["packages/ghost/src/stray.ts"] = "export const stray = 1;\n";
    },
    line: /packages\/ghost\/src\/stray\.ts: code in packages\/ outside a package directory \(packages\/<name>\/ with a package\.json\)/,
  },
  {
    name: "code directly in shared/",
    plant: (tree) => {
      tree["shared/stray.ts"] = "export const stray = 1;\n";
    },
    line: /shared\/stray\.ts: code in shared\/ outside its source directories/,
  },
  {
    // `shared/tests/` is left out of the source directories by name.
    name: "code under shared/tests/",
    plant: (tree) => {
      tree["shared/tests/stray.ts"] = "export const stray = 1;\n";
    },
    line: /shared\/tests\/stray\.ts: code in shared\/ outside its source directories/,
  },
  {
    name: "a size-limit exception that is private",
    plant: (tree) => {
      tree["packages/svelte/package.json"] = JSON.stringify({
        name: "@fx/svelte",
        private: true,
      });
    },
    line: /SIZE_LIMIT_EXCEPTIONS lists "svelte" which is private/,
  },
];

for (const drift of DRIFTS) {
  test(`drift: ${drift.name} — exit 1, and that one line names it`, () => {
    const run = runScript({
      plant: drift.plant,
      alias: drift.alias,
      links: drift.links,
    });

    assert.equal(run.status, 1, run.stderr);
    assert.match(run.stderr, /✖ Coverage-scope drift detected/);
    assert.match(run.stderr, drift.line);
    // ONE departure, ONE line: a second would mean the plant drifted the tree
    // in a way the cell does not name.
    assert.equal(driftLines(run.stderr).length, 1, run.stderr);
    // `process.exitCode = 1` in place of `process.exit(1)` reports AND then
    // prints the success line.
    assert.doesNotMatch(run.stderr, /✓/);
  });
}

test("--emit refuses a run that found no coverage report, and emits nothing", () => {
  const run = runScript({ args: ["--emit"] });

  assert.equal(run.status, 1, run.stderr);
  assert.match(
    run.stderr,
    /✖ --emit: no coverage lcov\.info files found — coverage artifacts missing\?/,
  );
  // The step appends stdout to `$GITHUB_OUTPUT`: a refused run leaves it empty.
  assert.equal(run.stdout, "");
});

test("--emit prints the three lines CI reads into $GITHUB_OUTPUT", () => {
  const run = runScript({
    args: ["--emit"],
    plant: (tree) => {
      tree["packages/a/coverage/lcov.info"] = LCOV;
      tree["packages/consumer/coverage/lcov.info"] = LCOV;
    },
  });

  assert.equal(run.status, 0, run.stderr);
  assert.deepEqual(run.stdout.trimEnd().split("\n"), [
    "sources=packages/a/src,packages/b/src,packages/consumer/src,packages/svelte/src,shared/dx",
    "tests=packages/a/tests,packages/consumer/tests",
    "reports=packages/a/coverage/lcov.info,packages/consumer/coverage/lcov.info",
  ]);
});
