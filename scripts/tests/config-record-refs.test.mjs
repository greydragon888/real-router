// config-record-refs.test.mjs — a build config states what holds, and points
// at no record of how it came to be.
//
// Run:  node --test scripts/tests/config-record-refs.test.mjs
//
// The record of a change lives where CLAUDE.md puts history:
// IMPLEMENTATION_NOTES.md, changesets, commit messages and issues. A config
// that cites one in a form FORMS names is refused, unless EXEMPT names the
// file and the form with its reason. A form FORMS does not name passes
// unread: a phase mark (`Phase 2`), which reads as prose, among them.
//
// The configs are the tracked files `isConfig` takes: `.github/` but its
// Markdown, the git hooks, the check registry, and every file named as a
// tool's config outside a `src/` directory, in every workspace. Code under
// `src/` may cite an issue beside what holds (CLAUDE.md, "Docblocks and Code
// Comments"), and an example's `src/app.config.ts` is application code.

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { lstatSync, readFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

/** A tool's config by its name: `eslint.config.mjs`, `vitest.stryker.config.mts`, `tsconfig.spec.aot.json` and the like. */
const CONFIG_NAME = [
  /\.config(?:\.[\w-]+)*\.[cm]?[jt]s$/u,
  /^tsconfig[\w.-]*\.json$/u,
  /^(?:turbo|knip|ng-package)\.json$/u,
  /^pnpm-workspace\.yaml$/u,
  /^\.pnpmfile\.[cm]?js$/u,
  /^\.size-limit\.[cm]?js$/u,
  /^tsdown\.base\.ts$/u,
  /^(?:\.vale\.ini|codecov\.ya?ml|sonar-project\.properties)$/u,
];

/** Whether a tracked path is a build config. */
function isConfig(file) {
  if (file.startsWith(".github/")) return !/\.md$/iu.test(file);
  if (/^\.husky\/[^/]+$/u.test(file)) return true;
  if (
    /^scripts\/(?:checks\.mjs|repo-wide-scans\.json|osv-scanner\.toml)$/u.test(
      file,
    )
  ) {
    return true;
  }
  if (/(?:^|\/)src\//u.test(file)) return false;
  const name = basename(file);
  return CONFIG_NAME.some((pattern) => pattern.test(name));
}

const CLAUDE_DOCUMENT = "a .claude/ document git does not track";

/**
 * The record forms, by name. An issue number has two digits or more: a single
 * one is an ordinal in the configs (`push #1`, `ReDoS #2`).
 */
const FORMS = new Map([
  [
    "an issue or pull request",
    /(?<![\w&/#-])#[1-9]\d{1,4}\b|github\.com\/greydragon888\/real-router\/(?:issues|pull)\/\d+/gu,
  ],
  ["an IMPLEMENTATION_NOTES entry", /IMPLEMENTATION_NOTES/gu],
  ["a CI run", /actions\/runs\/\d+|(?<![\w.-])\d{10,}(?![\w.-])/gu],
  [
    "a commit",
    /(?<![@\w/-])(?=[\da-f]*\d)(?=[\da-f]*[a-f])[\da-f]{7,12}(?![\w-])/gu,
  ],
  ["an RFC revision", /\bR\d+\.\d+\b|\bRFC-\d+\b/gu],
  ["a document section", /§\s?\d/gu],
  [CLAUDE_DOCUMENT, /\.claude\/[\w./-]+\.md\b/gu],
]);

/** A file, a form it may carry, and why. */
const EXEMPT = [
  [
    ".vale.ini",
    "an IMPLEMENTATION_NOTES entry",
    "it configures the linting of that file",
  ],
  [
    "cz.config.js",
    "an issue or pull request",
    "the commit prompt's example of how a footer lists issues",
  ],
  [
    "packages/core/eslint.config.mjs",
    "a document section",
    "core's own §4 and §5 section labels, which packages/core/src/engine/CLAUDE.md points at",
  ],
];

const TRACKED = execFileSync("git", ["ls-files", "-z"], {
  cwd: ROOT,
  encoding: "utf8",
  maxBuffer: 256 * 1024 * 1024,
})
  .split("\0")
  .filter(Boolean);
const TRACKED_SET = new Set(TRACKED);

/** Each build config, by path, with its text. A tracked symlink is not read. */
const CONFIGS = new Map(
  TRACKED.filter(
    (file) => isConfig(file) && lstatSync(join(ROOT, file)).isFile(),
  ).map((file) => [file, readFileSync(join(ROOT, file), "utf8")]),
);

/** Every reference of a text, as `{ line, form, match }`. */
function referencesOf(text) {
  const found = [];
  for (const [index, content] of text.split("\n").entries()) {
    for (const [form, pattern] of FORMS) {
      for (const [match] of content.matchAll(pattern)) {
        if (form === CLAUDE_DOCUMENT && TRACKED_SET.has(match)) continue;
        found.push({ line: index + 1, form, match });
      }
    }
  }
  return found;
}

/** The references of `configs` that EXEMPT does not admit, one line each. */
function offendersOf(configs) {
  const out = [];
  for (const [file, text] of configs) {
    for (const { line, form, match } of referencesOf(text)) {
      const admitted = EXEMPT.some(([f, e]) => f === file && e === form);
      if (!admitted) out.push(`${file}:${line} ${form}: ${match}`);
    }
  }
  return out;
}

test("no build config points at a record", () => {
  assert.deepEqual(
    offendersOf(CONFIGS),
    [],
    "state what holds and drop the reference — the record stays in IMPLEMENTATION_NOTES, a commit or an issue",
  );
});

test("every exemption still admits a reference of its form in its file", () => {
  const stale = EXEMPT.filter(
    ([file, form]) =>
      !referencesOf(CONFIGS.get(file) ?? "").some((ref) => ref.form === form),
  );

  assert.deepEqual(stale, []);
});

test("an exemption admits its form alone", () => {
  assert.deepEqual(
    offendersOf(
      new Map([
        [
          "packages/core/eslint.config.mjs",
          "// §4 — a layer is a leaf\n// no subpath publishes it (#2386)\n",
        ],
      ]),
    ),
    ["packages/core/eslint.config.mjs:2 an issue or pull request: #2386"],
  );
});

test("the scan reads each kind of build config, and no file under src/", () => {
  for (const file of [
    ".github/workflows/ci.yml",
    ".github/actions/setup/stamp.sh",
    ".github/dependabot.yml",
    ".husky/pre-commit",
    "scripts/checks.mjs",
    "pnpm-workspace.yaml",
    "examples/pnpm-workspace.yaml",
    "packages/core/eslint.config.mjs",
    "packages/react/vitest.config.mts",
    "cross-router-bench/prettier.config.mjs",
    "sonar-project.properties",
  ]) {
    assert.ok(CONFIGS.has(file), `control: ${file} is read`);
  }
  const app = "examples/web/angular/ssr-examples/ssr/src/app.config.ts";
  assert.ok(TRACKED_SET.has(app), `control: ${app} is tracked`);
  assert.ok(!CONFIGS.has(app), `${app} is application code`);
  for (const file of [
    "scripts/check-issue-refs.mjs",
    ".github/pull_request_template.md",
  ]) {
    assert.ok(!isConfig(file), `${file} is not a build config`);
  }
});

test("each form is refused, and its near miss passes", () => {
  for (const [line, form] of [
    ["# fixed in #2386", "an issue or pull request"],
    [
      "# https://github.com/greydragon888/real-router/issues/2359",
      "an issue or pull request",
    ],
    [
      '// (IMPLEMENTATION_NOTES "An owner reports")',
      "an IMPLEMENTATION_NOTES entry",
    ],
    ["# measured on run 30711121982", "a CI run"],
    [
      "# https://github.com/greydragon888/real-router/actions/runs/46351248145",
      "a CI run",
    ],
    ["# after the reconcile fix (566e620a8)", "a commit"],
    ["# R2.19 of the plan", "an RFC revision"],
    ["# RFC-3, step 10a", "an RFC revision"],
    ["# §3.2 of the audit", "a document section"],
    [
      "# .claude/ci-cd-architecture-2026-09-29/rfc/rfc-3-derived-config.md",
      CLAUDE_DOCUMENT,
    ],
  ]) {
    assert.deepEqual(
      referencesOf(line).map((ref) => ref.form),
      [form],
      line,
    );
  }

  for (const line of [
    "# a PKCS#12 bundle, RFC 3339 timestamps",
    "# by push #1 would otherwise publish push #2's snapshot",
    "color: #000000; background: #1e1e1e",
    "# fixed upstream in vitejs/vite#1234",
    "uses: actions/checkout@08eba0b27e820071cde6df949e0beb9ba4906955",
    "sha256: 6a3c0b5804d689be9686e4e17092a7dad7f34825d58d7e82b930d20491a3416e",
    "# measured 2026-12-04: 15 runs, timeout-minutes: 300",
    "# the rule in .claude/rules/docs.md",
    "# Phase 2 of the build",
  ]) {
    assert.deepEqual(referencesOf(line), [], line);
  }
});
