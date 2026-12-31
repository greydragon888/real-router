// examples-versions.test.mjs — `lint:deps` holds the manifests of the examples
// workspace to one version of each package, as it holds the root's.
//
// Run:  node --test scripts/tests/examples-versions.test.mjs
//
// An example that pins another version than its siblings passes its build and
// its unit tests. The e2e of the scheduled `examples.yml` is where it fails: the
// job installs the browser of one example's Playwright, and an example on
// another release looks for a browser nobody installed. A Dependabot branch cut
// before an example was added leaves that example behind when it merges.
//
// The cells run the text of the `lint:deps` script on fixtures that carry the
// repository's own configs and both of its pnpm-workspace.yaml files.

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
import { delimiter, dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const read = (file) => readFileSync(join(ROOT, file), "utf8");
const LINT_DEPS = JSON.parse(read("package.json")).scripts["lint:deps"];

/** What the script reads of the repository, as it is. */
const COPIED = Object.fromEntries(
  [
    "pnpm-workspace.yaml",
    "syncpack.config.mjs",
    "syncpack.examples.config.mjs",
    "examples/pnpm-workspace.yaml",
  ].map((file) => [file, read(file)]),
);

/** A member of each glob of `examples/pnpm-workspace.yaml`. */
const MEMBERS = [
  "shared",
  "web/react",
  "web/react/rx",
  "web/react/ssr-examples/ssr",
  "desktop/tauri/react",
  "console/react-ink",
];

/** The dependencies every example of the fixture declares. */
const DEPENDENCIES = {
  "@real-router/core": "*",
  "@angular-devkit/architect": "~0.2203.0",
  "@playwright/test": "1.66.0",
  svelte: "~5.40.0",
};

/**
 * Runs `lint:deps` on a fixture whose examples declare `DEPENDENCIES`, with
 * `changed` over them in the manifests it names.
 *
 * @param {Record<string, Record<string, string>>} [changed] by member; "" is
 *   the root manifest of the repository
 */
function lintDeps(changed = {}) {
  const root = mkdtempSync(join(tmpdir(), "examples-versions-"));
  const write = (file, content) => {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    writeFileSync(join(root, file), content);
  };
  const manifest = (name, devDependencies) =>
    `${JSON.stringify({ name, private: true, devDependencies })}\n`;

  try {
    for (const [file, content] of Object.entries(COPIED)) write(file, content);
    write("package.json", manifest("root", { vitest: "5.1.0" }));
    write(
      "packages/a/package.json",
      manifest("a", { vitest: "5.1.0", ...changed[""] }),
    );
    write("examples/package.json", manifest("examples", {}));
    for (const member of MEMBERS) {
      write(
        `examples/${member}/package.json`,
        manifest(member.replaceAll("/", "-"), {
          ...DEPENDENCIES,
          ...changed[member],
        }),
      );
    }

    const run = spawnSync("bash", ["-c", LINT_DEPS], {
      cwd: root,
      encoding: "utf8",
      env: {
        ...process.env,
        PATH: [join(ROOT, "node_modules", ".bin"), process.env.PATH].join(
          delimiter,
        ),
      },
    });
    return { status: run.status, output: `${run.stdout}${run.stderr}` };
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

/** Fails unless the script refused `name` in `examples/<member>`. */
function assertRefused({ status, output }, member, name) {
  assert.equal(status, 1, output);
  assert.ok(output.includes(`x ${name}`), output);
  assert.ok(output.includes(`in ${member}/package.json`), output);
}

test("examples that agree pass, each in the form its kind of package takes", () => {
  const { status, output } = lintDeps();

  assert.equal(status, 0, output);
});

for (const member of MEMBERS) {
  test(`examples/${member} on another version of a package is refused`, () => {
    assertRefused(
      lintDeps({ [member]: { "@playwright/test": "1.65.2" } }),
      member,
      "@playwright/test",
    );
  });
}

for (const [name, form, why] of [
  ["@playwright/test", "~1.66.0", "a pinned package takes no range"],
  ["svelte", "~5.39.0", "a floated package has one range"],
  ["@angular-devkit/architect", "0.2203.0", "it floats with @angular/*"],
  ["@real-router/core", "^0.72.0", "@real-router/* is *"],
]) {
  test(`${name} as ${form} in an example is refused: ${why}`, () => {
    assertRefused(
      lintDeps({ "web/react/rx": { [name]: form } }),
      "web/react/rx",
      name,
    );
  });
}

test("a root workspace that disagrees fails the script, whatever the examples say", () => {
  const { status, output } = lintDeps({ "": { vitest: "5.0.0" } });

  assert.equal(status, 1, output);
  assert.ok(output.includes("x vitest"), output);
});
