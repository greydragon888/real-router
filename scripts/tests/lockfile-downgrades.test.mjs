// lockfile-downgrades.test.mjs — a direct dependency that resolves lower than
// at the merge base, while its manifest asks for the same range, is named.
//
// Run:  node --test scripts/tests/lockfile-downgrades.test.mjs
//
// Each cell runs the script in a repository of its own. `origin/master` is a
// ref the cell sets: the script asks git for the merge base with it, and reads
// the lockfiles of the working tree.
//
// Stdlib node:test/node:assert only — scripts/ is not a vitest workspace.

import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { devNull, tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { CHECKS } from "../checks.mjs";

const SCRIPT = join(
  dirname(dirname(fileURLToPath(import.meta.url))),
  "lockfile-downgrades.mjs",
);

// PATH alone, and no git configuration but the repository's: a variable a hook
// exports or a global `commit.gpgsign` would reach the fixtures.
const ENV = {
  PATH: process.env.PATH,
  GIT_CONFIG_GLOBAL: devNull,
  GIT_CONFIG_NOSYSTEM: "1",
};
const IDENTITY = ["-c", "user.name=t", "-c", "user.email=t@t"];

/** `name: [specifier, version]`, the direct dependencies of one importer. */
/** @typedef {Record<string, [string, string]>} Importer */

/**
 * A pnpm lockfile of `importers`, each with its dependencies.
 *
 * @param {Record<string, Importer>} importers
 */
const lockfile = (importers) =>
  `lockfileVersion: '9.0'\n\nsettings:\n  autoInstallPeers: true\n\nimporters:\n\n${Object.entries(
    importers,
  )
    .map(([importer, dependencies]) =>
      Object.keys(dependencies).length === 0
        ? `  ${importer}: {}\n`
        : `  ${importer}:\n    dependencies:\n${Object.entries(dependencies)
            .map(
              ([name, [specifier, version]]) =>
                `      '${name}':\n        specifier: '${specifier}'\n        version: ${version}\n`,
            )
            .join("")}`,
    )
    .join(
      "\n",
    )}\npackages:\n\n  left-pad@1.0.0:\n    resolution: {}\n\nsnapshots:\n\n  app@1.0.0:\n    dependencies:\n      left-pad: 1.0.0\n`;

/**
 * Runs the script where `base` is the commit the branch leaves `master` at and
 * `now` the working tree: each a map from path to text, `null` for no file.
 * `later` is what `master` commits after that.
 *
 * @param {Record<string, string>} base
 * @param {Record<string, string | null>} now
 * @param {{ args?: string[], later?: Record<string, string>, remote?: boolean }} [options]
 */
function run(base, now, { args = [], later, remote = true } = {}) {
  const repo = mkdtempSync(join(tmpdir(), "lockfile-downgrades-"));
  const git = (/** @type {string[]} */ ...rest) =>
    execFileSync("git", [...IDENTITY, ...rest], {
      cwd: repo,
      env: ENV,
      encoding: "utf8",
      stdio: "pipe",
    });
  const write = (/** @type {Record<string, string | null>} */ files) => {
    for (const [file, text] of Object.entries(files)) {
      if (text === null) {
        rmSync(join(repo, file));
      } else {
        mkdirSync(dirname(join(repo, file)), { recursive: true });
        writeFileSync(join(repo, file), text);
      }
    }
  };
  const commit = (/** @type {string} */ message) => {
    git("add", "-A");
    git("commit", "-q", "--allow-empty", "-m", message);
  };

  try {
    git("init", "-q", "-b", "master");
    write(base);
    commit("base");
    git("switch", "-q", "-c", "branch");
    if (later) {
      git("switch", "-q", "master");
      write(later);
      commit("master moves");
      git("switch", "-q", "branch");
    }
    if (remote) git("update-ref", "refs/remotes/origin/master", "master");
    write(now);
    commit("change");

    const result = spawnSync(process.execPath, [SCRIPT, ...args], {
      cwd: repo,
      env: ENV,
      encoding: "utf8",
    });
    return {
      code: result.status,
      out: result.stdout,
      err: result.stderr,
    };
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
}

const ROOT_LOCK = lockfile({ ".": { turbo: ["2.11.2", "2.11.2"] } });

test("a direct dependency that resolves lower under the same range fails the check, named once with both versions", () => {
  const app = (/** @type {string} */ version) => ({
    "@real-router/react": /** @type {[string, string]} */ (["*", version]),
    svelte: /** @type {[string, string]} */ (["~5.60.0", "5.60.0"]),
  });
  const result = run(
    {
      "pnpm-lock.yaml": ROOT_LOCK,
      "examples/pnpm-lock.yaml": lockfile({
        "web/a": app("0.40.0(react@19.3.1)"),
        "web/b": app("0.40.0"),
      }),
    },
    {
      "examples/pnpm-lock.yaml": lockfile({
        "web/a": app("0.39.3(react@19.3.1)"),
        "web/b": app("0.39.3"),
      }),
    },
  );

  assert.equal(result.code, 1, result.err);
  assert.equal(
    result.err.split("@real-router/react 0.40.0 → 0.39.3").length,
    2,
    result.err,
  );
  assert.match(result.err, /examples\/pnpm-lock\.yaml/u);
  assert.doesNotMatch(result.err, /svelte|turbo/u);
});

test("a version that rose, stayed, came or went is no downgrade", () => {
  const result = run(
    {
      "pnpm-lock.yaml": lockfile({
        ".": {
          rose: ["~1.9.0", "1.9.0"],
          stayed: ["*", "2.0.0(peer@2.0.0)"],
          went: ["*", "3.0.0"],
          moved: ["*", "4.0.0"],
          linked: ["workspace:^", "link:../linked"],
        },
        empty: {},
      }),
    },
    {
      "pnpm-lock.yaml": lockfile({
        ".": {
          rose: ["~1.9.0", "1.10.0"],
          stayed: ["*", "2.0.0(peer@1.0.0)"],
          came: ["*", "0.0.1"],
          linked: ["workspace:^", "link:../linked"],
        },
        other: { moved: ["*", "3.9.0"] },
      }),
    },
  );

  assert.equal(result.code, 0, result.err);
});

test("a version that went down with its specifier is a decision the diff shows, and passes", () => {
  const result = run(
    { "pnpm-lock.yaml": lockfile({ ".": { react: ["*", "0.40.0"] } }) },
    { "pnpm-lock.yaml": lockfile({ ".": { react: ["0.39.3", "0.39.3"] } }) },
  );

  assert.equal(result.code, 0, result.err);
});

test("versions compare as numbers, and a prerelease is below its release", () => {
  const lower = (/** @type {string} */ was, /** @type {string} */ now) =>
    run(
      { "pnpm-lock.yaml": lockfile({ ".": { dep: ["*", was] } }) },
      { "pnpm-lock.yaml": lockfile({ ".": { dep: ["*", now] } }) },
    ).code;

  assert.equal(lower("0.10.0", "0.9.9"), 1);
  assert.equal(lower("0.9.9", "0.10.0"), 0);
  assert.equal(lower("2.0.0", "2.0.0-rc.1"), 1);
  assert.equal(lower("2.0.0-rc.1", "2.0.0"), 0);
});

test("an alias compares with a version of the package it names, and with no other", () => {
  const lower = (/** @type {string} */ was, /** @type {string} */ now) =>
    run(
      { "pnpm-lock.yaml": lockfile({ ".": { alias: ["npm:x@*", was] } }) },
      { "pnpm-lock.yaml": lockfile({ ".": { alias: ["npm:x@*", now] } }) },
    ).code;

  assert.equal(lower("preact@10.29.8", "preact@10.29.7"), 1);
  assert.equal(lower("preact@10.29.8", "other@1.0.0"), 0);
  // pnpm quotes a version that starts with `@`.
  assert.equal(lower("'@scope/x@2.0.0'", "'@scope/x@2.0.0'"), 0);
  assert.equal(lower("'@scope/x@2.0.0'", "'@scope/x@1.9.0'"), 1);
});

test("what master raised after the branch left it is not the branch's downgrade", () => {
  const at = (/** @type {string} */ version) => ({
    "pnpm-lock.yaml": lockfile({ ".": { react: ["*", version] } }),
  });

  assert.equal(run(at("0.39.3"), {}, { later: at("0.40.0") }).code, 0);
  assert.equal(
    run(at("0.39.3"), at("0.39.2"), { later: at("0.40.0") }).code,
    1,
  );
});

test("--restore prints the version at the merge base of what one workspace lost, the highest where importers held two", () => {
  const base = {
    "pnpm-lock.yaml": lockfile({ ".": { turbo: ["*", "2.11.2"] } }),
    "examples/pnpm-lock.yaml": lockfile({
      "web/a": { react: ["*", "0.40.0(p@1.0.0)"], vue: ["*", "0.29.0"] },
      "web/b": { react: ["*", "0.41.0"] },
      "web/c": { react: ["*", "0.38.0"] },
    }),
  };
  const now = {
    "pnpm-lock.yaml": lockfile({ ".": { turbo: ["*", "2.11.1"] } }),
    "examples/pnpm-lock.yaml": lockfile({
      "web/a": { react: ["*", "0.37.0"], vue: ["*", "0.29.0"] },
      "web/b": { react: ["*", "0.37.0"] },
      "web/c": { react: ["*", "0.37.0"] },
    }),
  };

  assert.deepEqual(run(base, now, { args: ["--restore", "examples"] }), {
    code: 0,
    out: "react@0.41.0\n",
    err: "",
  });
  assert.equal(
    run(base, now, { args: ["--restore", "."] }).out,
    "turbo@2.11.2\n",
  );
  assert.deepEqual(run(base, {}, { args: ["--restore", "examples"] }), {
    code: 0,
    out: "",
    err: "",
  });
});

test("a lockfile that is new, or gone, has nothing to compare", () => {
  const other = lockfile({ ".": { react: ["*", "0.39.3"] } });

  assert.equal(
    run({ "pnpm-lock.yaml": ROOT_LOCK }, { "bench/pnpm-lock.yaml": other })
      .code,
    0,
  );
  assert.equal(
    run(
      { "pnpm-lock.yaml": ROOT_LOCK, "bench/pnpm-lock.yaml": other },
      { "bench/pnpm-lock.yaml": null },
    ).code,
    0,
  );
});

test("what the script cannot read or compare against fails it apart from a downgrade", () => {
  const base = { "pnpm-lock.yaml": ROOT_LOCK };
  const unread = {
    "has no importers": "lockfileVersion: '9.0'\n\npackages:\n",
    "a line this does not read:         resolved: elsewhere": ROOT_LOCK.replace(
      "        version: 2.11.2\n",
      "        version: 2.11.2\n        resolved: elsewhere\n",
    ),
    ". turbo has no specifier or no version": ROOT_LOCK.replace(
      "        version: 2.11.2\n",
      "",
    ),
    ". turbo has no specifier": ROOT_LOCK.replace(
      "        specifier: '2.11.2'\n",
      "",
    ),
  };

  assert.equal(run(base, {}, { remote: false }).code, 2, "no origin/master");
  assert.equal(run(base, {}, { args: ["--restore"] }).code, 2, "usage");
  assert.equal(run(base, {}, { args: ["examples"] }).code, 2, "usage");
  assert.equal(run(base, {}, { args: ["--check", "."] }).code, 2, "usage");
  assert.equal(
    run(base, {}, { args: ["--restore", "nowhere"] }).code,
    2,
    "no such workspace",
  );
  for (const [message, text] of Object.entries(unread)) {
    const result = run(base, { "pnpm-lock.yaml": text });

    assert.equal(result.code, 2, message);
    assert.ok(result.err.includes("pnpm-lock.yaml: "), result.err);
    assert.ok(result.err.includes(message), result.err);
  }
});

test("the check runs on pre-push and on every pull request, Dependabot's included", () => {
  const check = CHECKS.find(({ id }) => id === "lint:lockfile-downgrades");

  assert.deepEqual(check?.stages, ["pre-push", "ci"]);
  assert.equal(check.ciSkip, undefined);
});
