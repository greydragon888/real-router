// resolve-dep-conflicts.test.mjs — the `package.json` conflicts of a rebased
// Dependabot PR, merged key by key against the base git keeps in the index.
//
// Run:  node --test scripts/tests/resolve-dep-conflicts.test.mjs
//       (run by `scripts/scripts-tests.mjs`, in Repo Lints and in pre-push)
//
// Each cell rebases a PR onto a `master` that moved, in a repository of its own,
// and runs the resolver there as `resolve-dependabot.sh` does. A cell whose
// rebase is clean would test nothing, so the fixture fails on one.
//
// Stdlib node:test/node:assert only — scripts/ is not a vitest
// workspace.

import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import {
  existsSync,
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

import { withoutGitEnv } from "../git-env.mjs";

const SCRIPT = join(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "resolve-dep-conflicts.mjs",
);

/** @typedef {Record<string, unknown> | null} Manifest a manifest, or `null` for none */
/** @typedef {{ base: Manifest, master: Manifest, pr: Manifest }} Sides */

const textOf = (/** @type {unknown} */ manifest) =>
  `${JSON.stringify(manifest, null, 2)}\n`;

/**
 * Commits the bases, rebases a commit of the PR's sides onto a commit of
 * master's, and runs the resolver on the conflict.
 *
 * @param {Record<string, Sides>} files the three sides of each manifest, by path
 */
function resolveFiles(files) {
  const dir = mkdtempSync(join(tmpdir(), "resolve-dep-conflicts-"));

  try {
    const repo = join(dir, "repo");
    const gitconfig = join(dir, "gitconfig");
    const env = {
      ...withoutGitEnv({ ...process.env }),
      GIT_CONFIG_GLOBAL: gitconfig,
      GIT_CONFIG_NOSYSTEM: "1",
    };
    const git = (/** @type {string[]} */ ...args) =>
      execFileSync("git", args, { cwd: repo, env, encoding: "utf8" });
    const commit = (/** @type {keyof Sides} */ side) => {
      for (const [file, sides] of Object.entries(files)) {
        const manifest = sides[side];

        if (manifest === null) {
          rmSync(join(repo, file), { force: true });
        } else {
          mkdirSync(dirname(join(repo, file)), { recursive: true });
          writeFileSync(join(repo, file), textOf(manifest));
        }
      }
      git("add", "-A");
      git("commit", "-q", "-m", side);
    };

    writeFileSync(
      gitconfig,
      "[user]\n\tname = test\n\temail = test@example.com\n[commit]\n\tgpgsign = false\n[init]\n\tdefaultBranch = master\n",
    );
    mkdirSync(repo);
    git("init", "-q");
    commit("base");
    git("switch", "-q", "-c", "pr");
    commit("pr");
    git("switch", "-q", "master");
    commit("master");
    git("switch", "-q", "pr");
    spawnSync("git", ["rebase", "-q", "master"], { cwd: repo, env });
    assert.deepEqual(
      git("diff", "--name-only", "--diff-filter=U").split("\n").filter(Boolean),
      Object.keys(files).toSorted(),
      "the rebase conflicts on every manifest of the cell",
    );

    const { status, stdout, stderr } = spawnSync(process.execPath, [SCRIPT], {
      cwd: repo,
      env,
      encoding: "utf8",
    });

    return {
      code: status,
      stdout,
      stderr,
      left: Object.fromEntries(
        Object.keys(files).map((file) => [
          file,
          existsSync(join(repo, file))
            ? readFileSync(join(repo, file), "utf8")
            : null,
        ]),
      ),
    };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** The one-manifest case: `package.json` at the root. */
function resolve(/** @type {Sides} */ sides) {
  const { left, ...result } = resolveFiles({ "package.json": sides });

  return { ...result, text: left["package.json"] };
}

/** The three sides of a manifest that differ in `devDependencies` alone. */
const dev = (
  /** @type {Record<string, string>} */ base,
  /** @type {Record<string, string>} */ master,
  /** @type {Record<string, string>} */ pr,
) => ({
  base: { name: "x", devDependencies: base },
  master: { name: "x", devDependencies: master },
  pr: { name: "x", devDependencies: pr },
});

const merged = (/** @type {Record<string, string>} */ devDependencies) =>
  textOf({ name: "x", devDependencies });

/** A refusal: exit 1, the reason on stderr, and the conflict left for a person. */
function assertRefused(
  /** @type {{ code: number | null, stderr: string, text: string | null }} */ {
    code,
    stderr,
    text,
  },
  /** @type {RegExp} */ reason,
) {
  assert.equal(code, 1, stderr);
  assert.match(stderr, reason);
  assert.match(text ?? "", /^<<<<<<< /m, "the markers stay");
}

test("a key master added next to the bumped ones is kept, and so are the bumps", () => {
  const result = resolve(
    dev(
      { a: "1.0.0", c: "1.0.0" },
      { a: "1.0.0", b: "*", c: "1.0.0" },
      { a: "1.1.0", c: "1.1.0" },
    ),
  );

  assert.equal(result.code, 0, result.stderr);
  assert.equal(result.text, merged({ a: "1.1.0", b: "*", c: "1.1.0" }));
});

test("a key both sides bumped takes the newer version, whichever side has it", () => {
  const result = resolve(
    dev(
      { a: "1.0.0", b: "1.9.0", c: "*" },
      { a: "1.0.5", b: "1.10.0", c: "1.0.0" },
      { a: "1.1.0", b: "1.9.1", c: "1.1.0" },
    ),
  );

  assert.equal(result.code, 0, result.stderr);
  assert.equal(result.text, merged({ a: "1.1.0", b: "1.10.0", c: "1.1.0" }));
});

test("a change both sides made alike is no conflict, whatever the value", () => {
  const result = resolve(
    dev(
      { a: "1.0.0", b: ">=1.0.0" },
      { a: "1.0.5", b: ">=2.0.0" },
      { a: "1.1.0", b: ">=2.0.0" },
    ),
  );

  assert.equal(result.code, 0, result.stderr);
  assert.equal(result.text, merged({ a: "1.1.0", b: ">=2.0.0" }));
});

test("each of the four dependency maps merges key by key", () => {
  const maps = (/** @type {string} */ a) => ({
    dependencies: { a },
    devDependencies: { a },
    peerDependencies: { a },
    optionalDependencies: { a },
  });
  const result = resolve({
    base: maps("1.0.0"),
    master: maps("1.0.5"),
    pr: maps("1.1.0"),
  });

  assert.equal(result.code, 0, result.stderr);
  assert.equal(result.text, textOf(maps("1.1.0")));
});

test("a key master removed and the PR left alone stays removed", () => {
  const result = resolve(
    dev(
      { a: "1.0.0", b: "1.0.0", c: "1.0.0" },
      { a: "1.0.0", c: "1.0.0" },
      { a: "1.1.0", b: "1.0.0", c: "1.0.0" },
    ),
  );

  assert.equal(result.code, 0, result.stderr);
  assert.equal(result.text, merged({ a: "1.1.0", c: "1.0.0" }));
  assert.doesNotMatch(result.stdout, /removed/, "no bump was dropped");
});

test("a key the PR added goes where the PR has it, and one it removed goes", () => {
  const result = resolve(
    dev(
      { a: "1.0.0", b: "1.0.0", z: "1.0.0" },
      { a: "1.0.5", b: "1.0.0", z: "1.0.0" },
      { "0a": "1.0.0", a: "1.1.0", aa: "1.0.0", z: "1.0.0" },
    ),
  );

  assert.equal(result.code, 0, result.stderr);
  assert.equal(
    result.text,
    merged({ "0a": "1.0.0", a: "1.1.0", aa: "1.0.0", z: "1.0.0" }),
  );
});

// The PR moves a version. Whether the dependency is there is master's to say.
test("a key master removed and the PR bumped stays removed, and the run says so", () => {
  const result = resolve(
    dev(
      { a: "1.0.0", b: "1.0.0", c: "1.0.0" },
      { a: "1.0.0", c: "1.0.0" },
      { a: "1.1.0", b: "1.1.0", c: "1.0.0" },
    ),
  );

  assert.equal(result.code, 0, result.stderr);
  assert.equal(result.text, merged({ a: "1.1.0", c: "1.0.0" }));
  assert.match(
    result.stdout,
    /devDependencies\.b stays removed, as on master \(the PR had 1\.1\.0\)/,
  );
});

test("a dependency map master removed stays removed with the keys the PR bumped in it", () => {
  const result = resolve({
    base: { name: "x", dependencies: { a: "1.0.0", b: "1.0.0" } },
    master: { name: "x" },
    pr: { name: "x", dependencies: { a: "1.1.0", b: "1.0.0" } },
  });

  assert.equal(result.code, 0, result.stderr);
  assert.equal(result.text, textOf({ name: "x" }));
  assert.match(result.stdout, /dependencies\.a stays removed/);
});

test("a dependency map master emptied stays, and one it removed comes back with a key the PR added", () => {
  const result = resolve({
    base: { dependencies: { a: "1.0.0" }, devDependencies: { b: "1.0.0" } },
    master: { dependencies: {} },
    pr: {
      dependencies: { a: "1.1.0" },
      devDependencies: { b: "1.0.0", c: "1.0.0" },
    },
  });

  assert.equal(result.code, 0, result.stderr);
  assert.equal(
    result.text,
    textOf({ dependencies: {}, devDependencies: { c: "1.0.0" } }),
  );
});

// The bump belongs to the key's new place, which the PR has never seen.
test("a key master moved to another map and the PR bumped is refused", () => {
  const result = resolve({
    base: { dependencies: { a: "1.0.0", b: "1.0.0" }, devDependencies: {} },
    master: { dependencies: { b: "1.0.0" }, devDependencies: { a: "1.0.0" } },
    pr: { dependencies: { a: "1.1.0", b: "1.0.0" }, devDependencies: {} },
  });

  assertRefused(
    result,
    /dependencies\.a moved to devDependencies on master, and the PR bumped it/,
  );
});

// `@real-router/core` sits in two maps of a plugin: the peer and its dev twin.
test("a key master removed from one of the two maps that held it has not moved", () => {
  const result = resolve({
    base: {
      devDependencies: { a: "1.0.0", b: "1.0.0" },
      peerDependencies: { a: ">=1" },
    },
    master: {
      devDependencies: { b: "1.0.0" },
      peerDependencies: { a: ">=1" },
    },
    pr: {
      devDependencies: { a: "1.1.0", b: "1.0.0" },
      peerDependencies: { a: ">=1" },
    },
  });

  assert.equal(result.code, 0, result.stderr);
  assert.equal(
    result.text,
    textOf({
      devDependencies: { b: "1.0.0" },
      peerDependencies: { a: ">=1" },
    }),
  );
});

test("a `~` range both sides moved takes the newer floor, spelled as on master", () => {
  const result = resolve(
    dev(
      { a: "~1.0.0", b: "2.0.0", c: "~3.0.0", d: "4.0.0" },
      { a: "~1.2.0", b: "~2.0.0", c: "3.0.0", d: "~4.0.1" },
      { a: "~1.1.0", b: "2.1.0", c: "~3.1.0", d: "4.0.1" },
    ),
  );

  assert.equal(result.code, 0, result.stderr);
  assert.equal(
    result.text,
    merged({ a: "~1.2.0", b: "~2.1.0", c: "3.1.0", d: "~4.0.1" }),
  );
});

test("any other value both sides changed is refused, and each is named", () => {
  const result = resolve(
    dev(
      { a: ">=1.0.0", b: "workspace:^", c: "1.0.0" },
      { a: ">=1.1.0", b: "*", c: "1.0.1-rc.1" },
      { a: ">=1.2.0", b: "1.0.0", c: "1.0.1" },
    ),
  );

  assertRefused(
    result,
    /devDependencies\.a: both sides changed it \(master >=1\.1\.0, the PR >=1\.2\.0\)/,
  );
  assert.match(result.stderr, /devDependencies\.b: both sides changed it/);
  assert.match(result.stderr, /devDependencies\.c: both sides changed it/);
});

test("a key the PR removed and master bumped is refused", () => {
  assertRefused(
    resolve(
      dev(
        { a: "1.0.0", b: "1.0.0" },
        { a: "1.0.1", b: "1.0.0" },
        { b: "1.0.0" },
      ),
    ),
    /devDependencies\.a: both sides changed it \(master 1\.0\.1, the PR nothing\)/,
  );
});

test("a version master lowered stays lowered when the PR left the key alone", () => {
  const result = resolve(
    dev(
      { a: "1.0.0", "@types/node": "25.9.3" },
      { a: "1.0.0", "@types/node": "24.13.2" },
      { a: "1.1.0", "@types/node": "25.9.3" },
    ),
  );

  assert.equal(result.code, 0, result.stderr);
  assert.equal(result.text, merged({ a: "1.1.0", "@types/node": "24.13.2" }));
});

test("a version master lowered and the PR raised is refused", () => {
  assertRefused(
    resolve(
      dev(
        { "@types/node": "25.9.3" },
        { "@types/node": "24.13.2" },
        { "@types/node": "26.0.1" },
      ),
    ),
    /devDependencies\.@types\/node: master lowered it to 24\.13\.2, and the PR raised it to 26\.0\.1/,
  );
});

test("a manifest master deleted stays deleted, and the run says so", () => {
  const result = resolveFiles({
    "app/package.json": {
      base: { dependencies: { a: "1.0.0" } },
      master: null,
      pr: { dependencies: { a: "1.1.0" } },
    },
    "package.json": dev({ a: "1.0.0" }, { a: "1.0.1" }, { a: "1.1.0" }),
  });

  assert.equal(result.code, 0, result.stderr);
  assert.deepEqual(result.left, {
    "app/package.json": null,
    "package.json": merged({ a: "1.1.0" }),
  });
  assert.match(
    result.stdout,
    /✓ app\/package\.json stays deleted, as on master/,
  );
});

test("a manifest the PR deleted and master changed is refused", () => {
  const { code, stderr, left } = resolveFiles({
    "package.json": {
      base: { dependencies: { a: "1.0.0" } },
      master: { dependencies: { a: "1.0.1" } },
      pr: null,
    },
  });

  assert.equal(code, 1, stderr);
  assert.match(stderr, /the PR deleted it, and master changed it/);
  assert.equal(
    left["package.json"],
    textOf({ dependencies: { a: "1.0.1" } }),
    "master's file is left as it is",
  );
});

test("a manifest both sides added is refused: the index holds no base for it", () => {
  const { code, stderr } = resolveFiles({
    "a/package.json": {
      base: null,
      master: { dependencies: { a: "1.0.0" } },
      pr: { dependencies: { a: "1.1.0" } },
    },
    "b/package.json": dev({ a: "1.0.0" }, { a: "1.0.1" }, { a: "1.1.0" }),
  });

  assert.equal(code, 1);
  assert.match(
    stderr,
    /✗ a\/package\.json — needs manual resolution:\n {4}- the index holds no base for it/,
  );
});

// The bumped key is the last of its map, and master's new map starts by adding
// a comma to the line after it, so git puts both in one conflict.
test("a map master added after the bumped key resolves with it", () => {
  const result = resolve({
    base: { name: "x", dependencies: { a: "1.0.0" } },
    master: {
      name: "x",
      dependencies: { a: "1.0.0" },
      devDependencies: { b: "*" },
    },
    pr: { name: "x", dependencies: { a: "1.1.0" } },
  });

  assert.equal(result.code, 0, result.stderr);
  assert.equal(
    result.text,
    textOf({
      name: "x",
      dependencies: { a: "1.1.0" },
      devDependencies: { b: "*" },
    }),
  );
});

test("outside the dependency maps a field only one side changed takes that side's value, and one both changed is refused", () => {
  const fields = (
    /** @type {string} */ version,
    /** @type {string} */ engines,
    /** @type {string} */ a,
  ) => ({ version, engines: { node: engines }, dependencies: { a } });

  const result = resolve({
    base: fields("1.0.0", "24", "1.0.0"),
    master: fields("1.1.0", "24", "1.0.1"),
    pr: fields("1.0.0", "26", "1.1.0"),
  });

  assert.equal(result.code, 0, result.stderr);
  assert.equal(result.text, textOf(fields("1.1.0", "26", "1.1.0")));

  assertRefused(
    resolve({
      base: fields("1.0.0", "24", "1.0.0"),
      master: fields("1.1.0", "24", "1.0.0"),
      pr: fields("1.2.0", "24", "1.0.0"),
    }),
    /- version: both sides changed it/,
  );
});

test("an argument is a usage error", () => {
  const { status, stderr } = spawnSync(
    process.execPath,
    [SCRIPT, "package.json"],
    { encoding: "utf8" },
  );

  assert.equal(status, 2);
  assert.match(stderr, /usage: resolve-dep-conflicts\.mjs/);
});

// The script rebuilds a conflicted lockfile itself, after the manifests.
test("a conflict in any other file is left as git left it", () => {
  const sides = dev({ a: "1.0.0" }, { a: "1.0.1" }, { a: "1.1.0" });
  const { code, stdout, stderr, left } = resolveFiles({
    "app/package.json": sides,
    "not-package.json": sides,
    "pnpm-lock.yaml": sides,
  });

  assert.equal(code, 0, stderr);
  assert.equal(stdout, "✓ resolved app/package.json\n");
  assert.match(left["not-package.json"] ?? "", /^<<<<<<< /m);
  assert.match(left["pnpm-lock.yaml"] ?? "", /^<<<<<<< /m);
});

test("a refused manifest fails the run and keeps no other from resolving", () => {
  const { code, stdout, stderr, left } = resolveFiles({
    "a/package.json": dev({ a: ">=1" }, { a: ">=2" }, { a: ">=3" }),
    "b/package.json": dev({ a: "1.0.0" }, { a: "1.0.1" }, { a: "1.1.0" }),
  });

  assert.equal(code, 1);
  assert.match(stderr, /✗ a\/package\.json — needs manual resolution:/);
  assert.match(stdout, /✓ resolved b\/package\.json/);
  assert.equal(left["b/package.json"], merged({ a: "1.1.0" }));
});
