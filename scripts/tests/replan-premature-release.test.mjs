// replan-premature-release.test.mjs — the version step re-plans a release
// that was merged behind a changeset, and refuses what it cannot re-plan.
//
// Run:  node --test scripts/tests/replan-premature-release.test.mjs
//
// Each cell builds a history the way `master` gets one, with a release commit
// titled as a squash-merged release PR is, and runs the script the way the
// root `version` script does. A stub `pnpm` first on PATH answers
// `pnpm view <name>@<version> version` from a map, so no cell touches the
// network, and fails loudly on a name the map does not describe.

import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";

const repoRoot = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
const SCRIPT = join(repoRoot, ".changeset", "replan-premature-release.mjs");

const dirs = [];
after(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});

/** No global or system config, so a user's signing setup cannot leak in. */
const GIT_ENV = {
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_CONFIG_SYSTEM: "/dev/null",
};

function git(cwd, args) {
  return execFileSync(
    "git",
    ["-c", "user.name=t", "-c", "user.email=t@t", ...args],
    {
      cwd,
      encoding: "utf8",
      env: { ...process.env, ...GIT_ENV },
    },
  );
}

const manifest = (name, version, extra = {}) =>
  `${JSON.stringify({ name, version, ...extra }, undefined, 2)}\n`;

const changelog = (name, sections) =>
  `# ${name}\n\n${sections
    .map(
      ([version, entries]) =>
        `## ${version}\n\n${entries.map((e) => `- ${e}`).join("\n")}\n`,
    )
    .join("\n")}`;

const changeset = (name, bump, title) =>
  `---\n"${name}": ${bump}\n---\n\n${title}\n`;

/**
 * A repository with `@fx/alpha` 1.0.0 and `@fx/beta` 2.0.0, both published
 * and tagged, and `@fx/secret`, a private package nothing may ask npm about.
 * `commit` writes files (`null` deletes one) and commits them; `tag` tags HEAD.
 */
function repo() {
  const root = mkdtempSync(join(tmpdir(), "replan-"));
  dirs.push(root);
  const commit = (message, files) => {
    for (const [path, text] of Object.entries(files)) {
      const file = join(root, path);
      if (text === null) {
        rmSync(file);
      } else {
        mkdirSync(dirname(file), { recursive: true });
        writeFileSync(file, text);
      }
    }
    git(root, ["add", "-A"]);
    git(root, ["commit", "-qm", message]);
    return git(root, ["rev-parse", "HEAD"]).trim();
  };
  const tag = (name) => git(root, ["tag", name]);

  git(root, ["init", "-q", "-b", "master", "."]);
  commit("base", {
    "package.json": manifest("fx", "1.0.0", { private: true }),
    ".changeset/README.md": "# Changesets\n",
    ".changeset/config.json": "{}\n",
    "packages/alpha/package.json": manifest("@fx/alpha", "1.0.0"),
    "packages/alpha/CHANGELOG.md": changelog("@fx/alpha", [
      ["1.0.0", ["first"]],
    ]),
    "packages/alpha/src/index.js": "export const a = 1;\n",
    "packages/beta/package.json": manifest("@fx/beta", "2.0.0"),
    "packages/beta/CHANGELOG.md": changelog("@fx/beta", [["2.0.0", ["first"]]]),
    "packages/secret/package.json": manifest("@fx/secret", "9.9.9", {
      private: true,
    }),
  });
  tag("@fx/alpha@1.0.0");
  tag("@fx/beta@2.0.0");

  return { root, commit, tag };
}

const ALPHA_FEATURE = {
  "packages/alpha/src/index.js": "export const a = 2;\n",
  ".changeset/alpha-feature.md": changeset("@fx/alpha", "minor", "A feature"),
};

const BETA_FIX = {
  "packages/beta/src/index.js": "export const b = 2;\n",
  ".changeset/beta-fix.md": changeset("@fx/beta", "patch", "A fix"),
};

/**
 * The release of ALPHA_FEATURE. Like a real release commit it also rewrites a
 * peer floor of a package it does not release and versions the private one.
 */
const RELEASE_ALPHA = {
  ".changeset/alpha-feature.md": null,
  "packages/alpha/package.json": manifest("@fx/alpha", "1.1.0"),
  "packages/alpha/CHANGELOG.md": changelog("@fx/alpha", [
    ["1.1.0", ["A feature"]],
    ["1.0.0", ["first"]],
  ]),
  "packages/beta/package.json": manifest("@fx/beta", "2.0.0", {
    peerDependencies: { "@fx/alpha": ">=1.1.0" },
  }),
  "packages/secret/package.json": manifest("@fx/secret", "9.9.10", {
    private: true,
  }),
};

/**
 * Both lost numbers had this shape: BETA_FIX lands on `master` while the
 * release PR for ALPHA_FEATURE is open, so the release commit carries it.
 */
function premature(r) {
  r.commit("feat(alpha): a feature (#10)", ALPHA_FEATURE);
  r.commit("fix(beta): a fix (#12)", BETA_FIX);
  return r.commit("release: version packages (#10) (#11)", RELEASE_ALPHA);
}

/**
 * A stub `pnpm` answering `pnpm view <name>@<version> version` from
 * `registry`: `{ versions }` lists what npm has, `{ absent: true }` is a
 * package npm has never seen, `{ status }` a registry that does not answer.
 * Every call is appended to `calls.log`.
 */
function stubPnpm(registry) {
  const dir = mkdtempSync(join(tmpdir(), "pnpm-stub-"));
  dirs.push(dir);
  const data = join(dir, "registry.json");
  const log = join(dir, "calls.log");
  writeFileSync(data, JSON.stringify(registry));
  writeFileSync(
    join(dir, "pnpm"),
    [
      `#!${process.execPath}`,
      'const fs = require("node:fs");',
      `fs.appendFileSync(${JSON.stringify(log)}, process.argv.slice(2).join(" ") + "\\n");`,
      `const registry = JSON.parse(fs.readFileSync(${JSON.stringify(data)}, "utf8"));`,
      "const [command, spec = '', field] = process.argv.slice(2);",
      "const at = spec.lastIndexOf('@');",
      "const name = spec.slice(0, at);",
      "const version = spec.slice(at + 1);",
      "const entry = registry[name];",
      "if (command !== 'view' || field !== 'version' || at <= 0 || entry === undefined) {",
      "  process.stderr.write(`stub: unexpected call for ${spec}\\n`);",
      "  process.exit(2);",
      "}",
      "if (entry.absent) {",
      "  process.stderr.write(`ERR_PNPM_FETCH_404  GET https://registry.npmjs.org/${name}: Not Found - 404\\n`);",
      "  process.exit(1);",
      "}",
      "if (entry.status) {",
      "  process.stderr.write(`ERR_PNPM_FETCH_${entry.status}  GET https://registry.npmjs.org/${name}: Service Unavailable - ${entry.status}\\n`);",
      "  process.exit(1);",
      "}",
      "if (entry.versions.includes(version)) {",
      "  process.stdout.write(version + '\\n');",
      "  process.exit(0);",
      "}",
      "process.stderr.write(`ERR_PNPM_PACKAGE_NOT_FOUND  No matching version found for ${spec}\\n`);",
      "process.exit(1);",
      "",
    ].join("\n"),
  );
  chmodSync(join(dir, "pnpm"), 0o755);
  return { dir, log };
}

/** Runs the script in `root` the way the root `version` script does. */
function run(root, registry = {}) {
  const stub = stubPnpm(registry);
  const env = {
    ...process.env,
    ...GIT_ENV,
    PATH: `${stub.dir}:${process.env.PATH}`,
  };
  // A CI run of this test must not hand the script the job's own outputs.
  for (const key of Object.keys(env))
    if (/^(GITHUB|RUNNER)_/.test(key)) delete env[key];
  const result = spawnSync(process.execPath, [SCRIPT], {
    cwd: root,
    encoding: "utf8",
    env,
  });
  const calls = existsSync(stub.log)
    ? readFileSync(stub.log, "utf8").split("\n").filter(Boolean)
    : [];
  return { ...result, output: `${result.stdout}${result.stderr}`, calls };
}

const read = (root, path) => readFileSync(join(root, path), "utf8");
const version = (root, dir) =>
  JSON.parse(read(root, `packages/${dir}/package.json`)).version;
const pending = (root, name) =>
  existsSync(join(root, ".changeset", `${name}.md`));
const status = (root) => git(root, ["status", "--porcelain"]);
const reverting = (root) => existsSync(join(root, ".git", "REVERT_HEAD"));

/** A no-op exits 0, says why, and leaves the tree as it found it. */
function assertNothing(result, root, why) {
  assert.equal(result.status, 0, result.output);
  assert.match(result.output, /Release re-plan: nothing to re-plan — /);
  assert.match(result.output, why);
  assert.equal(status(root), "");
}

/** A refusal names what stopped it and leaves the tree as it found it. */
function assertRefused(result, root, pattern) {
  assert.equal(result.status, 1, result.output);
  assert.match(result.output, /::error title=Release re-plan refused::/);
  assert.match(result.output, pattern);
  assert.match(result.output, /Nothing was reverted/);
  assert.equal(status(root), "", "a refusal leaves the tree clean");
  assert.equal(
    reverting(root),
    false,
    "a refusal leaves no revert in progress",
  );
}

const BEFORE = {
  "@fx/alpha": { versions: ["1.0.0"] },
  "@fx/beta": { versions: ["2.0.0"] },
};

test("re-plans a release merged behind a changeset", () => {
  const r = repo();
  const release = premature(r);
  // Commits land after it, one of them naming the prefix mid-subject.
  r.commit("docs: say what a release: version packages commit holds", {
    "RELEASING.md": "Release commits.\n",
  });
  const head = git(r.root, ["rev-parse", "HEAD"]).trim();
  writeFileSync(join(r.root, "untracked.txt"), "not the script's business\n");

  const result = run(r.root, BEFORE);

  assert.equal(result.status, 0, result.output);
  assert.equal(version(r.root, "alpha"), "1.0.0");
  assert.equal(version(r.root, "beta"), "2.0.0");
  assert.doesNotMatch(
    read(r.root, "packages/alpha/CHANGELOG.md"),
    /## 1\.1\.0/,
  );
  assert.ok(
    pending(r.root, "alpha-feature"),
    "the consumed changeset is pending again",
  );
  assert.ok(
    pending(r.root, "beta-fix"),
    "the changeset that landed behind stays",
  );
  assert.ok(existsSync(join(r.root, "untracked.txt")));
  assert.equal(
    git(r.root, ["rev-parse", "HEAD"]).trim(),
    head,
    "nothing is committed",
  );
  assert.equal(reverting(r.root), false, "no revert is left in progress");
  assert.match(status(r.root), /^A {2}\.changeset\/alpha-feature\.md$/m);
  assert.match(result.output, /::warning title=Release re-planned::/);
  assert.ok(
    result.output.includes(
      `↩ ${release.slice(0, 9)} release: version packages`,
    ),
  );
  assert.match(result.output, /@fx\/alpha@1\.1\.0/);
  assert.deepEqual(result.calls, ["view @fx/alpha@1.1.0 version"]);
});

test("re-plans a release of a package npm has never seen", () => {
  const r = repo();
  r.commit("feat(gamma): a new package (#20)", {
    "packages/gamma/package.json": manifest("@fx/gamma", "0.0.0"),
    ".changeset/gamma.md": changeset("@fx/gamma", "minor", "First"),
  });
  r.commit("fix(beta): a fix (#12)", BETA_FIX);
  r.commit("release: version packages (#20) (#21)", {
    ".changeset/gamma.md": null,
    "packages/gamma/package.json": manifest("@fx/gamma", "0.1.0"),
  });

  const result = run(r.root, { ...BEFORE, "@fx/gamma": { absent: true } });

  assert.equal(result.status, 0, result.output);
  assert.equal(version(r.root, "gamma"), "0.0.0");
  assert.ok(pending(r.root, "gamma"));
  assert.deepEqual(result.calls, ["view @fx/gamma@0.1.0 version"]);
});

test("unwinds a re-planned release that was itself merged behind a changeset", () => {
  const r = repo();
  // The release took the patch, while the minor that landed behind it waited.
  r.commit("fix(alpha): a fix (#10)", {
    ".changeset/alpha-fix.md": changeset("@fx/alpha", "patch", "A fix"),
  });
  r.commit("feat(alpha): a feature (#12)", ALPHA_FEATURE);
  r.commit("release: version packages (#10) (#11)", {
    ".changeset/alpha-fix.md": null,
    "packages/alpha/package.json": manifest("@fx/alpha", "1.0.1"),
    "packages/alpha/CHANGELOG.md": changelog("@fx/alpha", [
      ["1.0.1", ["A fix"]],
      ["1.0.0", ["first"]],
    ]),
  });
  // Its re-plan took both, and another changeset landed behind that too.
  r.commit("fix(beta): a fix (#14)", BETA_FIX);
  r.commit("release: version packages (#10 #12) (#13)", {
    ".changeset/alpha-feature.md": null,
    "packages/alpha/package.json": manifest("@fx/alpha", "1.1.0"),
    "packages/alpha/CHANGELOG.md": changelog("@fx/alpha", [
      ["1.1.0", ["A feature", "A fix"]],
      ["1.0.0", ["first"]],
    ]),
  });

  const result = run(r.root, BEFORE);

  assert.equal(result.status, 0, result.output);
  assert.equal(version(r.root, "alpha"), "1.0.0");
  for (const name of ["alpha-fix", "alpha-feature", "beta-fix"]) {
    assert.ok(pending(r.root, name), `${name} is pending`);
  }
  assert.doesNotMatch(
    read(r.root, "packages/alpha/CHANGELOG.md"),
    /## 1\.(0\.1|1\.0)/,
  );
  assert.equal(reverting(r.root), false);
  assert.deepEqual(result.calls, [
    "view @fx/alpha@1.1.0 version",
    "view @fx/alpha@1.0.1 version",
  ]);
});

test("unwinds a re-plan that kept every number and was merged behind a changeset", () => {
  const r = repo();
  r.commit("fix(alpha): a fix (#10)", {
    ".changeset/alpha-fix.md": changeset("@fx/alpha", "patch", "A fix"),
  });
  r.commit("fix(alpha): another fix (#12)", {
    ".changeset/alpha-fix-2.md": changeset("@fx/alpha", "patch", "Another fix"),
  });
  r.commit("release: version packages (#10) (#11)", {
    ".changeset/alpha-fix.md": null,
    "packages/alpha/package.json": manifest("@fx/alpha", "1.0.1"),
    "packages/alpha/CHANGELOG.md": changelog("@fx/alpha", [
      ["1.0.1", ["A fix"]],
      ["1.0.0", ["first"]],
    ]),
  });
  // Its re-plan keeps 1.0.1 for both fixes, and another changeset landed behind it.
  r.commit("fix(beta): a fix (#14)", BETA_FIX);
  r.commit("release: version packages (#12) (#13)", {
    ".changeset/alpha-fix-2.md": null,
    "packages/alpha/CHANGELOG.md": changelog("@fx/alpha", [
      ["1.0.1", ["A fix", "Another fix"]],
      ["1.0.0", ["first"]],
    ]),
  });

  const result = run(r.root, BEFORE);

  assert.equal(result.status, 0, result.output);
  assert.equal(version(r.root, "alpha"), "1.0.0");
  for (const name of ["alpha-fix", "alpha-fix-2", "beta-fix"]) {
    assert.ok(pending(r.root, name), `${name} is pending`);
  }
  assert.doesNotMatch(
    read(r.root, "packages/alpha/CHANGELOG.md"),
    /## 1\.0\.1/,
  );
  assert.match(
    result.output,
    /release: version packages \(#12\) \(#13\): no public version/,
  );
  assert.deepEqual(result.calls, ["view @fx/alpha@1.0.1 version"]);
});

test("leaves a release whose own run publishes it", () => {
  const r = repo();
  r.commit("feat(alpha): a feature (#10)", ALPHA_FEATURE);
  r.commit("release: version packages (#10) (#11)", RELEASE_ALPHA);
  // Lands after the release, while its run has not published yet.
  r.commit("fix(beta): a fix (#12)", BETA_FIX);

  const result = run(r.root, BEFORE);

  assertNothing(
    result,
    r.root,
    /carried no changeset, so its own run publishes it/,
  );
  assert.deepEqual(result.calls, []);
});

test("leaves a release whose versions are tagged without asking npm", () => {
  const r = repo();
  premature(r);
  r.tag("@fx/alpha@1.1.0");

  const result = run(r.root, BEFORE);

  assertNothing(result, r.root, /npm has every version/);
  assert.deepEqual(result.calls, []);
});

test("leaves a release whose versions npm has without a tag", () => {
  const r = repo();
  premature(r);

  const result = run(r.root, {
    "@fx/alpha": { versions: ["1.0.0", "1.1.0", "1.2.0"] },
    "@fx/beta": { versions: ["2.0.0"] },
  });

  assertNothing(result, r.root, /npm has every version/);
  assert.deepEqual(result.calls, ["view @fx/alpha@1.1.0 version"]);
});

test("leaves a release that a later commit reverted", () => {
  const r = repo();
  premature(r);
  r.commit('Revert "release: version packages (#10) (#11)"', {
    ".changeset/alpha-feature.md": ALPHA_FEATURE[".changeset/alpha-feature.md"],
    "packages/alpha/package.json": manifest("@fx/alpha", "1.0.0"),
    "packages/alpha/CHANGELOG.md": changelog("@fx/alpha", [
      ["1.0.0", ["first"]],
    ]),
  });

  const result = run(r.root, BEFORE);

  assertNothing(result, r.root, /no version .* allocated is current/);
  assert.deepEqual(result.calls, []);
});

test("does nothing while no changeset is pending", () => {
  const r = repo();
  r.commit("feat(alpha): a feature (#10)", ALPHA_FEATURE);
  r.commit("release: version packages (#10) (#11)", RELEASE_ALPHA);

  const result = run(r.root);

  assertNothing(result, r.root, /no changeset is pending/);
  assert.deepEqual(result.calls, []);
});

test("refuses a release npm has in part", () => {
  const r = repo();
  r.commit("feat: two changes (#10)", { ...ALPHA_FEATURE, ...BETA_FIX });
  r.commit("fix(alpha): another fix (#12)", {
    ".changeset/alpha-fix.md": changeset("@fx/alpha", "patch", "Another fix"),
  });
  const release = r.commit("release: version packages (#10) (#11)", {
    ".changeset/alpha-feature.md": null,
    ".changeset/beta-fix.md": null,
    "packages/alpha/package.json": manifest("@fx/alpha", "1.1.0"),
    "packages/beta/package.json": manifest("@fx/beta", "2.0.1"),
  });

  const result = run(r.root, {
    "@fx/alpha": { versions: ["1.0.0"] },
    "@fx/beta": { versions: ["2.0.0", "2.0.1"] },
  });

  assertRefused(result, r.root, /is on npm in part \(@fx\/beta@2\.0\.1\)/);
  assert.ok(result.output.includes(release.slice(0, 9)), result.output);
});

test("refuses a revert that conflicts with a later commit", () => {
  const r = repo();
  premature(r);
  r.commit("docs(alpha): reword the entry", {
    "packages/alpha/CHANGELOG.md": changelog("@fx/alpha", [
      ["1.1.0", ["A reworded feature"]],
      ["1.0.0", ["first"]],
    ]),
  });

  const result = run(r.root, BEFORE);

  assertRefused(result, r.root, /conflicts with a later commit/);
  assert.match(result.output, /CHANGELOG\.md/);
});

test("refuses a release whose versions a later commit moved in part", () => {
  const r = repo();
  r.commit("feat: two changes (#10)", { ...ALPHA_FEATURE, ...BETA_FIX });
  r.commit("fix(alpha): another fix (#12)", {
    ".changeset/alpha-fix.md": changeset("@fx/alpha", "patch", "Another fix"),
  });
  r.commit("release: version packages (#10) (#11)", {
    ".changeset/alpha-feature.md": null,
    ".changeset/beta-fix.md": null,
    "packages/alpha/package.json": manifest("@fx/alpha", "1.1.0"),
    "packages/beta/package.json": manifest("@fx/beta", "2.0.1"),
  });
  r.commit("chore(beta): bump by hand", {
    "packages/beta/package.json": manifest("@fx/beta", "2.0.2"),
  });

  const result = run(r.root, BEFORE);

  assertRefused(result, r.root, /conflicts with a later commit/);
});

test("fails when the registry does not answer", () => {
  const r = repo();
  premature(r);

  const result = run(r.root, {
    "@fx/alpha": { status: 503 },
    "@fx/beta": { versions: ["2.0.0"] },
  });

  assert.equal(result.status, 1, result.output);
  assert.match(result.output, /::error title=Release re-plan failed::.*503/);
  assert.equal(status(r.root), "");
});

test("refuses to re-plan over uncommitted changes", () => {
  const r = repo();
  premature(r);
  writeFileSync(
    join(r.root, "packages/alpha/src/index.js"),
    "export const a = 3;\n",
  );

  const result = run(r.root, BEFORE);

  assert.equal(result.status, 1, result.output);
  assert.match(
    result.output,
    /::error title=Release re-plan refused::uncommitted changes/,
  );
  assert.equal(
    status(r.root),
    " M packages/alpha/src/index.js\n",
    "the change is left as it was",
  );
  assert.equal(version(r.root, "alpha"), "1.1.0");
});

// The wiring breaks silently: the release PR would be versioned as before.

test("the root version script re-plans before changeset version", () => {
  const { scripts } = JSON.parse(
    readFileSync(join(repoRoot, "package.json"), "utf8"),
  );

  assert.match(
    scripts.version,
    /^node \.changeset\/replan-premature-release\.mjs && changeset version /,
  );
});

test("changesets.yml runs that script and titles the release with the walk's prefix", () => {
  const prefix = /^const RELEASE_PREFIX = "([^"]+)";$/m.exec(
    read(repoRoot, ".changeset/replan-premature-release.mjs"),
  )?.[1];
  const workflow = read(repoRoot, ".github/workflows/changesets.yml");

  assert.ok(prefix, "the script names its prefix as a literal");
  assert.match(workflow, /^ +version-script: pnpm run version$/m);
  for (const input of ["pr-title", "commit-message"]) {
    const value = new RegExp(`^ +${input}: "([^"\\n]*)"$`, "m").exec(
      workflow,
    )?.[1];
    assert.ok(value?.startsWith(prefix), `${input}: ${value}`);
  }
});
