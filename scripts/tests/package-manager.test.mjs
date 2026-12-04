// package-manager.test.mjs — every tracked `package.json` that sets
// `packageManager` sets the root's value.
//
// Run:  node --test scripts/tests/package-manager.test.mjs
//
// A pnpm workspace of its own pins pnpm in its own `package.json`, and a pnpm
// bump edits every copy by hand. A `package.json` without the field is not
// judged: a new workspace's field is an item of the New Workspace Checklist in
// the root `CLAUDE.md`. Why the copies must agree, and where this runs:
// IMPLEMENTATION_NOTES "The workspaces' packageManager fields are held equal".

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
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

import { withoutGitEnv } from "../git-env.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

/**
 * The `packageManager` of each tracked `package.json` under `root` that sets
 * one, by path.
 *
 * @param {string} root
 * @returns {Map<string, unknown>}
 */
function packageManagers(root) {
  const fields = new Map();
  for (const file of execFileSync("git", ["ls-files", "-z"], {
    cwd: root,
    encoding: "utf8",
    env: withoutGitEnv(process.env),
    maxBuffer: 64 * 1024 * 1024,
  }).split("\0")) {
    if (file !== "package.json" && !file.endsWith("/package.json")) continue;
    const manifest = JSON.parse(readFileSync(join(root, file), "utf8"));
    if (Object.hasOwn(manifest, "packageManager")) {
      fields.set(file, manifest.packageManager);
    }
  }
  return fields;
}

/**
 * Each path whose `packageManager` is not the root's, with both values.
 *
 * @param {Map<string, unknown>} fields
 * @returns {string[]}
 */
function strays(fields) {
  if (!fields.has("package.json")) {
    throw new Error("package.json sets no packageManager");
  }
  const root = fields.get("package.json");
  return [...fields]
    .filter(([, value]) => value !== root)
    .map(
      ([file, value]) =>
        `${file}: ${JSON.stringify(value)}, the root's ${JSON.stringify(root)}`,
    );
}

const FIELDS = packageManagers(ROOT);

test("every tracked package.json that sets packageManager sets the root's", () => {
  assert.deepEqual(strays(FIELDS), []);
  assert.ok(
    [...FIELDS.keys()].some((file) => file !== "package.json"),
    `control: a package.json beside the root's sets it: ${[...FIELDS.keys()]}`,
  );
});

const PNPM = "pnpm@12.26.0+sha512.0a";
const OLD = "pnpm@12.16.1+sha512.0b";

for (const [name, fields, expected] of [
  ["each the root's", { "package.json": PNPM, "w/package.json": PNPM }, []],
  [
    "a copy left behind",
    { "package.json": PNPM, "w/package.json": OLD, "v/package.json": PNPM },
    [`w/package.json: "${OLD}", the root's "${PNPM}"`],
  ],
  [
    "the root left behind",
    { "package.json": OLD, "w/package.json": PNPM },
    [`w/package.json: "${PNPM}", the root's "${OLD}"`],
  ],
  [
    "a value that is not a string",
    { "package.json": PNPM, "w/package.json": 12 },
    [`w/package.json: 12, the root's "${PNPM}"`],
  ],
]) {
  test(`strays: ${name}`, () => {
    assert.deepEqual(strays(new Map(Object.entries(fields))), expected);
  });
}

test("strays: a root without the field is an error, not a pass", () => {
  assert.throws(
    () => strays(new Map([["w/package.json", PNPM]])),
    /package\.json sets no packageManager/,
  );
});

test("packageManagers reads the tracked package.json files at any depth, and only those that set the field", () => {
  const root = mkdtempSync(join(tmpdir(), "package-manager-"));
  try {
    const write = (file, manifest) => {
      mkdirSync(dirname(join(root, file)), { recursive: true });
      writeFileSync(join(root, file), JSON.stringify(manifest));
    };
    write("package.json", { packageManager: PNPM });
    write("a/b/package.json", { packageManager: OLD });
    write("c/package.json", { name: "c" });
    write("d/package.json.bak", { packageManager: OLD });
    const git = (...args) =>
      execFileSync("git", ["-c", "core.excludesFile=/dev/null", ...args], {
        cwd: root,
        env: withoutGitEnv(process.env),
        stdio: "ignore",
      });
    git("init", "-q", "--template=");
    git("add", "-A");
    write("e/package.json", { packageManager: OLD });

    assert.deepEqual(
      packageManagers(root),
      new Map([
        ["a/b/package.json", OLD],
        ["package.json", PNPM],
      ]),
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
