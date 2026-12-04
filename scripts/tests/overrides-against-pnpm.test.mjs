// overrides-against-pnpm.test.mjs — the model of `scripts/overrides.mjs`
// against the pnpm on PATH.
//
// Run:  node --test scripts/tests/overrides-against-pnpm.test.mjs
//
// The model repeats how pnpm picks the key that rewrites an edge, and the cells
// under "pnpm's matching" in `check-overrides.test.mjs` hold it to lockfiles
// written by hand. Here pnpm writes them. Each rule is a workspace whose
// packages a registry on 127.0.0.1 serves as packuments alone; `pnpm install
// --lockfile-only` resolves it under the settings of the root
// `pnpm-workspace.yaml`, and `judgeWorkspace` judges the lockfile pnpm wrote,
// beside a virtual store written from the same packuments. Each key of a rule
// carries a version of its own, so the lockfile shows which key pnpm applied,
// and the model refuses a lockfile whose version is not the one its own choice
// of key derives: a pnpm that picks otherwise fails a cell here.
//
// ⚠ Not seen here: which of two keys with equal values applies, since the
// lockfile is the same either way — the verdict cells of
// `check-overrides.test.mjs` hold the model to that; and an empty specifier
// under a key without a range, a form the check refuses whichever way pnpm
// records it.
//
// The cells run pnpm, and `runtime()` of `scripts/scripts-tests.mjs` puts no
// pnpm version in the cache key of the tooling task, so this file stays out of
// `TOOLING` and runs in place with the guards.

import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";

import semver from "semver";
import { parse, stringify } from "yaml";

import { judgeWorkspace, OverridesRefusal } from "../overrides.mjs";

const ROOT = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
);

/**
 * @typedef {Record<string, Record<string, Record<string, Record<string, string>>>>} Registry
 *   name → version → the manifest's dependency fields
 */

/**
 * @typedef {{ overrides: [string, string][], findings: Record<string, string[]> }
 *   | { overrides: [string, string][], resolves: string[], refusal: RegExp }} Case
 *   the keys in the order of the file, and the rules each key breaks; or, for a
 *   workspace the check refuses, the versions of c pnpm resolves and the refusal
 */

/**
 * @typedef {object} Rule
 * @property {string} name
 * @property {Registry} registry
 * @property {Record<string, Record<string, unknown>>} projects directory →
 *   manifest; `.` is the root
 * @property {Case[]} cases
 */

/** The scalar settings of the root workspace, which each rule resolves under. */
const SETTINGS = Object.fromEntries(
  Object.entries(
    parse(readFileSync(path.join(ROOT, "pnpm-workspace.yaml"), "utf8")),
  ).filter(([, value]) => value === null || typeof value !== "object"),
);

/** The registry of each install, by the id its URL starts with. */
const ROUTES = new Map();

/**
 * A packument: each version with its fields, published long ago.
 *
 * @param {string} base the registry's URL, with the install's id
 * @param {string} name
 * @param {Record<string, Record<string, Record<string, string>>>} versions
 */
function packument(base, name, versions) {
  const list = semver.rsort(Object.keys(versions));
  return {
    name,
    "dist-tags": { latest: list[0] },
    versions: Object.fromEntries(
      list.map((version) => [
        version,
        {
          name,
          version,
          ...versions[version],
          dist: {
            tarball: `${base}${name}/-/${name}-${version}.tgz`,
            integrity: `sha512-${createHash("sha512").update(`${name}@${version}`).digest("base64")}`,
          },
        },
      ]),
    ),
    time: Object.fromEntries(
      list.map((version) => [version, "2020-01-01T00:00:00.000Z"]),
    ),
  };
}

const server = createServer((request, response) => {
  const [id, ...rest] = new URL(request.url ?? "/", "http://registry").pathname
    .slice(1)
    .split("/");
  const name = decodeURIComponent(rest.join("/"));
  const registry = ROUTES.get(id);
  const versions =
    registry !== undefined && Object.hasOwn(registry, name)
      ? registry[name]
      : undefined;
  response.writeHead(versions === undefined ? 404 : 200, {
    "content-type": "application/json",
  });
  response.end(
    versions === undefined
      ? "{}"
      : JSON.stringify(packument(`${REGISTRY}${id}/`, name, versions)),
  );
});
await new Promise((resolve) => {
  server.listen(0, "127.0.0.1", () => resolve(undefined));
});
const address = server.address();
assert.ok(address !== null && typeof address === "object");
const REGISTRY = `http://127.0.0.1:${String(address.port)}/`;

const roots = [];
after(() => {
  server.close();
  for (const root of roots) rmSync(root, { recursive: true, force: true });
});

/** None of the caller's pnpm or npm configuration reaches the installs. */
const config = mkdtempSync(path.join(tmpdir(), "overrides-pnpm-config-"));
roots.push(config);
writeFileSync(path.join(config, "npmrc"), "");
const PNPM_ENV = {
  ...Object.fromEntries(
    Object.entries(process.env).filter(
      ([key]) => !/^(?:npm|pnpm)_config_/i.test(key),
    ),
  ),
  XDG_CONFIG_HOME: config,
  npm_config_userconfig: path.join(config, "npmrc"),
};

/**
 * Runs a command to its end without blocking the registry above.
 *
 * @param {string} command
 * @param {string[]} args
 * @param {string} cwd
 * @returns {Promise<{ status: number | null, output: string }>}
 */
function run(command, args, cwd) {
  return new Promise((resolve) => {
    const child = spawn(command, args, {
      cwd,
      env: PNPM_ENV,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let output = "";
    child.stdout.on("data", (chunk) => (output += chunk));
    child.stderr.on("data", (chunk) => (output += chunk));
    child.on("error", (error) =>
      resolve({ status: null, output: String(error) }),
    );
    child.on("close", (status) => resolve({ status, output }));
  });
}

let installs = 0;

/**
 * The workspace of a rule's case, as pnpm resolves it: its lockfile, and a
 * virtual store with the manifest of each package the lockfile names.
 *
 * @param {Rule} rule
 * @param {[string, string][]} overrides
 */
async function resolved(rule, overrides) {
  const root = mkdtempSync(path.join(tmpdir(), "overrides-pnpm-"));
  roots.push(root);
  const id = String(installs++);
  ROUTES.set(id, rule.registry);
  const workspace = path.join(root, "workspace");
  mkdirSync(workspace);
  writeFileSync(
    path.join(workspace, "pnpm-workspace.yaml"),
    stringify({
      ...SETTINGS,
      packages: Object.keys(rule.projects).filter((dir) => dir !== "."),
      overrides: new Map(overrides),
    }),
  );
  for (const [dir, manifest] of Object.entries(rule.projects)) {
    mkdirSync(path.join(workspace, dir), { recursive: true });
    writeFileSync(
      path.join(workspace, dir, "package.json"),
      JSON.stringify({ version: "1.0.0", ...manifest }),
    );
  }

  const { status, output } = await run(
    "pnpm",
    [
      "install",
      "--lockfile-only",
      `--registry=${REGISTRY}${id}/`,
      `--store-dir=${path.join(root, "store")}`,
      `--cache-dir=${path.join(root, "cache")}`,
      "--config.fetch-retries=0",
    ],
    workspace,
  );
  assert.equal(status, 0, `pnpm install --lockfile-only:\n${output}`);

  const lockfile = parse(
    readFileSync(path.join(workspace, "pnpm-lock.yaml"), "utf8"),
  );
  for (const key of Object.keys(lockfile.packages ?? {})) {
    const at = key.indexOf("@", 1);
    const [name, version] = [key.slice(0, at), key.slice(at + 1)];
    const dir = path.join(workspace, "node_modules", ".pnpm", key);
    mkdirSync(path.join(dir, "node_modules", name), { recursive: true });
    writeFileSync(
      path.join(dir, "node_modules", name, "package.json"),
      JSON.stringify({ name, version, ...rule.registry[name][version] }),
    );
  }
  return { workspace, lockfile };
}

/**
 * Each version the lockfile resolves for `name`, in snapshots and importers.
 *
 * @param {Record<string, any>} lockfile
 * @param {string} name
 */
function versionsOf(lockfile, name) {
  const found = [];
  for (const snapshot of Object.values(lockfile.snapshots ?? {})) {
    const version =
      snapshot?.dependencies?.[name] ?? snapshot?.optionalDependencies?.[name];
    if (version !== undefined) found.push(String(version).split("(")[0]);
  }
  for (const importer of Object.values(lockfile.importers ?? {})) {
    for (const group of [
      "dependencies",
      "devDependencies",
      "optionalDependencies",
    ]) {
      const entry = importer?.[group]?.[name];
      if (entry !== undefined) found.push(String(entry.version).split("(")[0]);
    }
  }
  return found;
}

/** @param {...string} versions */
const releases = (...versions) =>
  Object.fromEntries(versions.map((version) => [version, {}]));

/** @param {...string} names the root's dependencies, each at 1.0.0 */
const rootOn = (...names) => ({
  ".": {
    name: "fx-root",
    dependencies: Object.fromEntries(names.map((name) => [name, "1.0.0"])),
  },
});

/** `a` 1.0.0 declares `range` for `c`, which has `versions`. */
const parentOfC = (range, ...versions) => ({
  a: { "1.0.0": { dependencies: { c: range } } },
  c: releases(...versions),
});

const DEAD = "dead: it rewrites no edge";

/** @type {Rule[]} */
const RULES = [
  {
    name: "a key's range matches a declared range it intersects",
    registry: {
      ...parentOfC(">=1.3.0", "1.2.5", "1.3.0", "2.0.0", "2.1.0"),
      b: { "1.0.0": { dependencies: { c: "^2.0.0" } } },
    },
    projects: rootOn("a", "b"),
    cases: [
      {
        overrides: [["c@1", "1.2.5"]],
        findings: {
          "c@1": [
            "below: the lowest version it admits, 1.2.5, is under >=1.3.0, the range a@1.0.0 declares for c",
          ],
        },
      },
    ],
  },
  {
    name: "a key with a parent wins over one without, in either order",
    registry: parentOfC("^1.2.0", "1.2.5", "1.2.6", "1.3.0"),
    projects: rootOn("a"),
    cases: [
      [
        ["c", "1.2.6"],
        ["a>c", "1.2.5"],
      ],
      [
        ["a>c", "1.2.5"],
        ["c", "1.2.6"],
      ],
    ].map((overrides) => ({
      overrides: /** @type {[string, string][]} */ (overrides),
      findings: { c: [DEAD] },
    })),
  },
  {
    name: "a key with a range wins over one without, in either order",
    registry: parentOfC("^1.0.0", "1.0.0", "1.2.5", "1.3.0"),
    projects: rootOn("a"),
    cases: [
      [
        ["c", "1.0.0"],
        ["c@1", "1.2.5"],
      ],
      [
        ["c@1", "1.2.5"],
        ["c", "1.0.0"],
      ],
    ].map((overrides) => ({
      overrides: /** @type {[string, string][]} */ (overrides),
      findings: { c: [DEAD] },
    })),
  },
  {
    name: "of two keys with one range, written two ways, the first in the file wins",
    registry: parentOfC("^1.0.0", "1.2.5", "1.2.6", "1.3.0"),
    projects: rootOn("a"),
    cases: [
      ["c@1", "c@^1.0.0"],
      ["c@^1.0.0", "c@1"],
    ].map(([first, second]) => ({
      overrides: [
        [first, "1.2.5"],
        [second, "1.2.6"],
      ],
      findings: { [second]: [DEAD] },
    })),
  },
  {
    name: "of two keys whose ranges nest, the narrower wins, in either order",
    registry: parentOfC("^1.0.0", "1.2.5", "1.2.6", "1.3.0"),
    projects: rootOn("a"),
    cases: [
      [
        ["c@1", "1.2.6"],
        ["c@~1.2.0", "1.2.5"],
      ],
      [
        ["c@~1.2.0", "1.2.5"],
        ["c@1", "1.2.6"],
      ],
    ].map((overrides) => ({
      overrides: /** @type {[string, string][]} */ (overrides),
      findings: { "c@1": [DEAD] },
    })),
  },
  {
    name: "of two keys whose parents' ranges nest, the narrower wins, in either order",
    registry: parentOfC("^1.2.0", "1.2.5", "1.2.6", "1.3.0"),
    projects: rootOn("a"),
    cases: [
      [
        ["a>c", "1.2.6"],
        ["a@1>c", "1.2.5"],
      ],
      [
        ["a@1>c", "1.2.5"],
        ["a>c", "1.2.6"],
      ],
    ].map((overrides) => ({
      overrides: /** @type {[string, string][]} */ (overrides),
      findings: { "a>c": [DEAD] },
    })),
  },
  {
    name: "of two keys whose ranges do not intersect, each intersecting the declared range, the first in the file wins",
    registry: parentOfC("^1.0.0 || ^2.0.0", "1.2.5", "2.0.0", "2.1.0"),
    projects: rootOn("a"),
    cases: [
      {
        overrides: [
          ["c@1", "1.2.5"],
          ["c@2", "2.0.0"],
        ],
        findings: { "c@2": [DEAD] },
      },
      {
        overrides: [
          ["c@2", "2.0.0"],
          ["c@1", "1.2.5"],
        ],
        findings: { "c@1": [DEAD] },
      },
    ],
  },
  {
    name: "a key's parent range holds the parent's version, and may begin with `>`",
    registry: parentOfC("^1.2.0", "1.2.5", "1.3.0"),
    projects: rootOn("a"),
    cases: [
      { overrides: [["a@1>c", "1.2.5"]], findings: {} },
      { overrides: [["c@>=1.0.0", "1.2.5"]], findings: {} },
      { overrides: [["a@>=1.0.0>c", "1.2.5"]], findings: {} },
      {
        overrides: [["a@2>c", "1.2.5"]],
        findings: {
          "a@2>c": [DEAD, "edge: no a@2 in the tree depends on c"],
        },
      },
      {
        overrides: [["a@>=2.0.0>c", "1.2.5"]],
        findings: {
          "a@>=2.0.0>c": [DEAD, "edge: no a@>=2.0.0 in the tree depends on c"],
        },
      },
    ],
  },
  {
    name: "a key with a range matches an empty declared specifier, which the check refuses",
    registry: { c: releases("1.2.5", "2.0.0") },
    projects: {
      ".": { name: "fx-root" },
      p: { name: "p", dependencies: { c: "" } },
    },
    cases: [
      {
        overrides: [["c@1", "1.2.5"]],
        resolves: ["1.2.5"],
        refusal:
          /c@1 rewrites "", a specifier of c in .+ that is not a semver range/,
      },
    ],
  },
  {
    name: "a peer pnpm installs for a project is rewritten, by a key with and without the project as its parent",
    registry: { c: releases("1.0.0", "1.2.5", "1.3.0") },
    projects: {
      ".": { name: "fx-root" },
      p: { name: "p", peerDependencies: { c: "^1.0.0" } },
    },
    cases: [
      ...["c", "p>c"].map((key) => ({
        overrides: /** @type {[string, string][]} */ ([[key, "1.2.5"]]),
        findings: {
          [key]: [
            "edge: it rewrites the specifier of c in the project p: the manifest declares ^1.0.0, the lockfile records 1.2.5",
          ],
        },
      })),
      // The control: no key names c, and the peer keeps its range.
      { overrides: [["unrelated", "1.0.0"]], findings: { unrelated: [DEAD] } },
    ],
  },
];

for (const rule of RULES) {
  test(
    `pnpm and the model agree: ${rule.name}`,
    { timeout: 120_000 },
    async () => {
      for (const entry of rule.cases) {
        const { overrides } = entry;
        const { workspace, lockfile } = await resolved(rule, overrides);
        const shown = JSON.stringify(overrides);

        // What the model compares is a version: a link or a URL would pass it.
        const versions = versionsOf(lockfile, "c");
        assert.ok(versions.length > 0, `${shown}: the lockfile resolves no c`);
        for (const version of versions) {
          assert.notEqual(
            semver.valid(version),
            null,
            `${shown}: c ${version}`,
          );
        }

        if ("refusal" in entry) {
          assert.deepEqual(versions, entry.resolves, shown);
          assert.throws(
            () => judgeWorkspace(workspace, "."),
            (error) =>
              error instanceof OverridesRefusal &&
              entry.refusal.test(error.message),
            shown,
          );
          continue;
        }

        const judged = judgeWorkspace(workspace, ".");
        assert.deepEqual(
          Object.fromEntries(
            [...judged.findings].map(([override, found]) => [
              override.key,
              found.map(({ rule: name, detail }) => `${name}: ${detail}`),
            ]),
          ),
          entry.findings,
          shown,
        );
      }
    },
  );
}
