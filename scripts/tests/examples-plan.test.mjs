// examples-plan.test.mjs — which examples a pull request builds, and which
// files of the examples no lint reads.
//
// Run:  node --test scripts/tests/examples-plan.test.mjs

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import {
  BUILD_SCRIPTS,
  changedPaths,
  examplePackages,
  lintedPaths,
  missingLintScript,
  planExamples,
  references,
  unlintedFiles,
  workspaceGlobs,
} from "../examples-plan.mjs";
import { withoutGitEnv } from "../git-env.mjs";

const repoRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../..",
);

const EXAMPLE = {
  build: "vite build",
  "lint:example": "eslint --cache . --max-warnings 0",
};
// An SSR example builds with `build:app` alone.
const SSR_EXAMPLE = {
  "build:app": "vite build --ssr",
  "lint:example": "eslint --cache . --max-warnings 0",
};
const AGGREGATOR = {
  "lint:example": "eslint --cache shared/ --max-warnings 0",
};

const PACKAGES = [
  {
    name: "react-examples-shared",
    dir: "examples/web/react",
    scripts: AGGREGATOR,
  },
  {
    name: "react-combined-example",
    dir: "examples/web/react/combined",
    scripts: EXAMPLE,
  },
  {
    name: "combined-ssr",
    dir: "examples/web/react/combined-ssr",
    scripts: EXAMPLE,
  },
  {
    name: "electron-react-example",
    dir: "examples/desktop/electron/react",
    scripts: EXAMPLE,
  },
];

const WORKSPACE = [
  ...PACKAGES,
  {
    name: "examples-shared",
    dir: "examples/shared",
    scripts: { "lint:example": "eslint --cache . --max-warnings 0" },
  },
  {
    name: "ssr-react-example",
    dir: "examples/web/react/ssr-examples/ssr",
    scripts: SSR_EXAMPLE,
  },
  {
    name: "ssr-store-react-example",
    dir: "examples/web/react/ssr-examples/ssr-store",
    scripts: SSR_EXAMPLE,
  },
];

const names = (packages) => packages.map((pkg) => pkg.name).toSorted();

test("a core-only PR builds no example — the #1642 shape", () => {
  // 36 files under packages/core and none under examples/: following dependents
  // put every example on the gate's critical path, 156 tasks for 5m23s.
  const changed = [
    "packages/core/src/Router.ts",
    "packages/core/tests/functional/navigate.test.ts",
  ];

  assert.deepEqual(planExamples(changed, WORKSPACE), []);
});

test("only the example the diff edits, and the aggregator whose directory holds it", () => {
  assert.deepEqual(
    planExamples(["examples/web/react/combined/src/main.tsx"], PACKAGES),
    ["react-combined-example", "react-examples-shared"],
  );
});

test("a sibling whose path is a prefix of another does not claim its change", () => {
  assert.deepEqual(
    planExamples(["examples/web/react/combined-ssr/src/main.tsx"], PACKAGES),
    ["combined-ssr", "react-examples-shared"],
  );
});

test("a file directly under examples/ is the workspace's own and builds every example", () => {
  for (const file of [
    "examples/pnpm-lock.yaml",
    "examples/pnpm-workspace.yaml",
    "examples/.pnpmfile.mjs",
    "examples/eslint.config.mjs",
  ]) {
    assert.deepEqual(planExamples([file], PACKAGES), names(PACKAGES), file);
  }
});

test("a shared module builds every example, whether or not a package holds it", () => {
  // examples/shared/ holds no package that builds, so the closest directory
  // above it that holds one is examples/ itself.
  assert.deepEqual(
    planExamples(["examples/shared/store.ts"], WORKSPACE),
    names(WORKSPACE),
  );
  assert.deepEqual(
    planExamples(["examples/shared/store.ts"], PACKAGES),
    names(PACKAGES),
  );

  // A package under examples/shared/ that builds nothing stops no climb.
  const nested = [
    ...WORKSPACE,
    {
      name: "shared-fixtures",
      dir: "examples/shared/fixtures",
      scripts: { "lint:example": "eslint --cache . --max-warnings 0" },
    },
  ];

  assert.deepEqual(
    planExamples(["examples/shared/store.ts"], nested),
    names(nested),
  );
});

test("a framework's shared/ builds that framework's examples and no other", () => {
  assert.deepEqual(
    planExamples(["examples/web/react/shared/Layout.tsx"], WORKSPACE),
    [
      "combined-ssr",
      "react-combined-example",
      "react-examples-shared",
      "ssr-react-example",
      "ssr-store-react-example",
    ],
  );
});

test("a subgroup's README builds the subgroup's examples, whose build is build:app", () => {
  // A sibling whose path starts with the subgroup's is not in the subgroup.
  const withSibling = [
    ...WORKSPACE,
    {
      name: "ssr-examples-extra",
      dir: "examples/web/react/ssr-examples-extra",
      scripts: EXAMPLE,
    },
  ];

  assert.deepEqual(
    planExamples(["examples/web/react/ssr-examples/README.md"], withSibling),
    ["react-examples-shared", "ssr-react-example", "ssr-store-react-example"],
  );
});

const TREE = {
  "examples/shared/store.ts": "export const store = 1;\n",
  "examples/shared/styles.css": "body { background: url(./logo.svg); }\n",
  "examples/shared/logo.svg": "<svg/>\n",
  "examples/web/react/shared/Layout.tsx": 'import { Nav } from "./Nav";\n',
  "examples/web/react/shared/Nav.tsx": "export const Nav = 1;\n",
  "examples/web/react/combined/src/main.tsx": [
    'import { store } from "../../../../shared/store";',
    'import "../../../../shared/styles.css";',
    'import type { Props } from "../../shared/Layout";',
    'const Home = import("./pages/Home");',
    "",
  ].join("\n"),
  "examples/web/react/combined/src/pages/Home.tsx": "export default 1;\n",
  "examples/web/react/combined/tsconfig.json":
    '{ "include": ["src", "../shared"] }\n',
  "examples/web/react/combined/vite.config.ts":
    'export default { envDir: "../shared/" };\n',
  "examples/web/angular/basic/angular.json":
    '{ "styles": ["../../../shared/styles.css"] }\n',
  "examples/web/angular/combined/tsconfig.app.json":
    '{ "include": ["src/**/*.d.ts", "../../../shared/**/*.ts"] }\n',
  "examples/web/vue/basic/src/App.vue":
    '<style src="../../../../shared/styles.css"></style>\n',
  "examples/web/vue/basic/src/app.css":
    ".b { background: url(../../../../shared/logo.svg); }\n",
  "examples/web/svelte/basic/src/app.css":
    ".a { background: url( ../../../../shared/logo.svg ); }\n",
  "examples/web/svelte/shared/Layout.svelte": "<slot />\n",
  "examples/web/svelte/basic/src/App.svelte":
    '<script>import Layout from "../../shared/Layout.svelte";</script>\n',
  "examples/web/preact/basic/index.html":
    '<link rel="stylesheet" href="../../../shared/styles.css">\n',
  "examples/web/react/basic/scripts/seed.mjs":
    'import { store } from "../../../../shared/store.ts";\n',
  "examples/web/react/basic/src/logo.ts":
    'import logo from "../../../../shared/logo.svg?url";\n',
  "examples/web/react/basic/src/icon.ts":
    'import icon from "../../../../shared/logo.svg#icon";\n',
  "examples/web/react/basic/src/pages.ts":
    "const pages = import.meta.glob('../../shared/*.tsx');\n",
  "examples/web/react/basic/src/brace.ts":
    'const both = import.meta.glob("../../shared/{Layout,Nav}.tsx");\n',
  "examples/web/react/basic/src/route.ts":
    'const route = "../../shared/[id].tsx";\n',
  "examples/web/react/basic/src/page.ts":
    "const load = (name) => import(`../../shared/${name}.tsx`);\n",
  // Two strings of one quote each: one ends where the next quote of its kind is.
  "examples/web/react/basic/src/single.ts":
    "import { Nav } from '../../shared/Nav';\nconst label = 'Nav';\n",
  "examples/web/react/basic/src/tpl.ts":
    "const nav = import(`../../shared/Nav`);\nconst label = `Nav`;\n",
  "examples/web/react/basic/src/none.ts": [
    'const missing = "./nowhere";',
    'const outside = "../../../../../outside.ts";',
    'const bare = "src";',
    'const up = "..";',
    // A path that names nothing past its `./` or `../`.
    'const here = "./";',
    'const css = "url(../)";',
    // examples/ itself: every change would reach the file that names it.
    'const root = "../../../../";',
    // A quote closes only the string it opened.
    'const odd = "./logo\'x";',
    "",
  ].join("\n"),
  "examples/web/react/basic/README.md": 'See "../../../shared/store.ts".\n',
  "examples/web/react/basic/notes.ts.md":
    'import "../../../shared/store.ts";\n',
};

const byPair = (a, b) =>
  a.from.localeCompare(b.from) || a.to.localeCompare(b.to);

test("references reads each form an example names a file by", () => {
  const found = references(Object.keys(TREE), (file) => TREE[file]).toSorted(
    byPair,
  );

  assert.deepEqual(
    found,
    [
      // a CSS url() in the same directory
      { from: "examples/shared/styles.css", to: "examples/shared/logo.svg" },
      // angular.json styles
      {
        from: "examples/web/angular/basic/angular.json",
        to: "examples/shared/styles.css",
      },
      // a glob keeps the directory before it, here before a `/` past the glob
      {
        from: "examples/web/angular/combined/tsconfig.app.json",
        to: "examples/shared/",
      },
      // markup
      {
        from: "examples/web/preact/basic/index.html",
        to: "examples/shared/styles.css",
      },
      // a script outside src/
      {
        from: "examples/web/react/basic/scripts/seed.mjs",
        to: "examples/shared/store.ts",
      },
      // a brace glob, a hash, a query, a bracket, a template, a quoted glob
      {
        from: "examples/web/react/basic/src/brace.ts",
        to: "examples/web/react/shared/",
      },
      {
        from: "examples/web/react/basic/src/icon.ts",
        to: "examples/shared/logo.svg",
      },
      {
        from: "examples/web/react/basic/src/logo.ts",
        to: "examples/shared/logo.svg",
      },
      {
        from: "examples/web/react/basic/src/page.ts",
        to: "examples/web/react/shared/",
      },
      {
        from: "examples/web/react/basic/src/pages.ts",
        to: "examples/web/react/shared/",
      },
      {
        from: "examples/web/react/basic/src/route.ts",
        to: "examples/web/react/shared/",
      },
      {
        from: "examples/web/react/basic/src/single.ts",
        to: "examples/web/react/shared/Nav.tsx",
      },
      {
        from: "examples/web/react/basic/src/tpl.ts",
        to: "examples/web/react/shared/Nav.tsx",
      },
      // a dynamic import, an implied extension
      {
        from: "examples/web/react/combined/src/main.tsx",
        to: "examples/shared/store.ts",
      },
      {
        from: "examples/web/react/combined/src/main.tsx",
        to: "examples/shared/styles.css",
      },
      {
        from: "examples/web/react/combined/src/main.tsx",
        to: "examples/web/react/combined/src/pages/Home.tsx",
      },
      {
        from: "examples/web/react/combined/src/main.tsx",
        to: "examples/web/react/shared/Layout.tsx",
      },
      // a directory a tsconfig includes, and one named with its slash
      {
        from: "examples/web/react/combined/tsconfig.json",
        to: "examples/web/react/shared/",
      },
      {
        from: "examples/web/react/combined/vite.config.ts",
        to: "examples/web/react/shared/",
      },
      {
        from: "examples/web/react/shared/Layout.tsx",
        to: "examples/web/react/shared/Nav.tsx",
      },
      {
        from: "examples/web/svelte/basic/src/App.svelte",
        to: "examples/web/svelte/shared/Layout.svelte",
      },
      // a CSS url() without quotes, spaced and not
      {
        from: "examples/web/svelte/basic/src/app.css",
        to: "examples/shared/logo.svg",
      },
      {
        from: "examples/web/vue/basic/src/App.vue",
        to: "examples/shared/styles.css",
      },
      {
        from: "examples/web/vue/basic/src/app.css",
        to: "examples/shared/logo.svg",
      },
    ].toSorted(byPair),
  );
});

test("an import that leaves out the extension finds each one Vite tries", () => {
  for (const ext of [".mjs", ".js", ".mts", ".ts", ".jsx", ".tsx", ".json"]) {
    const tree = {
      "examples/web/react/a/src/main.ts": 'import { b } from "./b";\n',
      [`examples/web/react/a/src/b${ext}`]: "",
    };

    assert.deepEqual(
      references(Object.keys(tree), (file) => tree[file]),
      [
        {
          from: "examples/web/react/a/src/main.ts",
          to: `examples/web/react/a/src/b${ext}`,
        },
      ],
      ext,
    );
  }
});

test("an index file answers a directory import before the directory does", () => {
  const tree = {
    "examples/web/react/a/src/main.ts":
      'import { b } from "../../b/src/lib";\n',
    "examples/web/react/b/src/lib/index.ts": "export const b = 1;\n",
    "examples/web/react/b/src/lib/util.ts": "export const u = 1;\n",
  };

  assert.deepEqual(
    references(Object.keys(tree), (file) => tree[file]),
    [
      {
        from: "examples/web/react/a/src/main.ts",
        to: "examples/web/react/b/src/lib/index.ts",
      },
    ],
  );
});

const REACHING = [
  ...WORKSPACE,
  {
    name: "electron-react-navigation-example",
    dir: "examples/desktop/electron/react-navigation",
    scripts: EXAMPLE,
  },
];
const NAMED = references(
  [
    "examples/web/react/shared/Layout.tsx",
    "examples/web/react/shared/Nav.tsx",
    "examples/web/react/combined/src/Card.tsx",
    "examples/web/react/combined-ssr/src/main.tsx",
    "examples/desktop/electron/react/src/App.tsx",
    "examples/desktop/electron/react-navigation/tsconfig.json",
  ],
  (file) =>
    ({
      "examples/web/react/shared/Layout.tsx": 'import { Nav } from "./Nav";\n',
      "examples/web/react/combined-ssr/src/main.tsx":
        'import { Card } from "../../combined/src/Card";\n',
      "examples/desktop/electron/react/src/App.tsx":
        'import { Layout } from "../../../../web/react/shared/Layout";\n',
      "examples/desktop/electron/react-navigation/tsconfig.json":
        '{ "include": ["src", "../../../web/react/shared"] }\n',
    })[file] ?? "",
);

test("a change builds an example that names it from another example's directory", () => {
  assert.deepEqual(
    planExamples(["examples/web/react/combined/src/Card.tsx"], REACHING, NAMED),
    ["combined-ssr", "react-combined-example", "react-examples-shared"],
  );
  assert.deepEqual(
    planExamples(["examples/web/react/combined/src/Card.tsx"], REACHING),
    ["react-combined-example", "react-examples-shared"],
    "without the references, the example that names it is not built",
  );
});

test("a change builds a farther example that names it, and one that names a directory holding it", () => {
  const plan = planExamples(
    ["examples/web/react/shared/Layout.tsx"],
    REACHING,
    NAMED,
  );

  assert.ok(plan.includes("electron-react-example"), "names the file");
  assert.ok(
    plan.includes("electron-react-navigation-example"),
    "names its directory",
  );
});

test("a change reaches on through the files that name the files that name it", () => {
  // Nav.tsx ← Layout.tsx ← electron/react's App.tsx: the framework's examples
  // come from where Nav.tsx sits, the Electron one only through Layout.tsx.
  assert.ok(
    planExamples(
      ["examples/web/react/shared/Nav.tsx"],
      REACHING,
      NAMED,
    ).includes("electron-react-example"),
  );
});

test("deleting a module builds the examples that still name it, by the file or its directory", () => {
  const tree = {
    "examples/desktop/electron/react/src/App.tsx":
      'import { Layout } from "../../../../web/react/shared/Layout";\n',
    "examples/desktop/electron/react-navigation/tsconfig.json":
      '{ "include": ["src", "../../../web/react/shared"] }\n',
  };
  // Layout.tsx is gone from the tree, and with it the last file of its directory.
  const deleted = ["examples/web/react/shared/Layout.tsx"];
  const named = references(Object.keys(tree), (file) => tree[file], deleted);

  assert.deepEqual(named, [
    {
      from: "examples/desktop/electron/react/src/App.tsx",
      to: "examples/web/react/shared/Layout.tsx",
    },
    {
      from: "examples/desktop/electron/react-navigation/tsconfig.json",
      to: "examples/web/react/shared/",
    },
  ]);

  const plan = planExamples(deleted, REACHING, named);

  assert.ok(plan.includes("electron-react-example"), "names the file");
  assert.ok(
    plan.includes("electron-react-navigation-example"),
    "names its directory",
  );
});

test("changedPaths names a file moved out of an example by its old path too", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "examples-plan-renames-"));
  const env = {
    ...withoutGitEnv(process.env),
    GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_CONFIG_SYSTEM: "/dev/null",
  };
  const git = (...args) =>
    execFileSync(
      "git",
      ["-c", "user.name=t", "-c", "user.email=t@t", ...args],
      {
        cwd: dir,
        env,
        stdio: "pipe",
      },
    );

  try {
    mkdirSync(path.join(dir, "examples", "demo", "src"), { recursive: true });
    mkdirSync(path.join(dir, "notes"));
    writeFileSync(
      path.join(dir, "examples", "demo", "src", "a.ts"),
      "export const a = 1;\n",
    );
    git("init", "-q");
    git("add", "-A");
    git("commit", "-qm", "base");
    git("mv", "examples/demo/src/a.ts", "notes/a.md");
    git("commit", "-qm", "move");

    // Without the old path the example the file left builds nowhere.
    assert.deepEqual(changedPaths("HEAD~1", "HEAD", { cwd: dir, env }).sort(), [
      "examples/demo/src/a.ts",
      "notes/a.md",
    ]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("workspaceGlobs reads the quoted list, comments and all", () => {
  assert.deepEqual(
    workspaceGlobs(
      'packages:\n  - "web/*"\n  - "web/*/*/*" # subgroups\n  - \'console/*\'\noverrides:\n  vite: x\n',
    ),
    ["web/*", "web/*/*/*", "console/*"],
  );
});

test("missingLintScript names a package without lint:example", () => {
  assert.deepEqual(
    missingLintScript([
      ...PACKAGES,
      {
        name: "no-lint",
        dir: "examples/web/react/no-lint",
        scripts: { build: "vite build" },
      },
    ]),
    ["no-lint"],
  );
});

test("lintedPaths names what each lint:example names, in the package's directory", () => {
  const present = new Set([
    "examples/web/react/shared",
    "examples/web/react/combined",
  ]);

  assert.deepEqual(
    lintedPaths(
      [
        ...PACKAGES.slice(0, 2),
        {
          name: "no-lint",
          dir: "examples/web/react/no-lint",
          scripts: { build: "vite build" },
        },
      ],
      (target) => present.has(target),
    ),
    ["examples/web/react/shared", "examples/web/react/combined"],
  );
});

test("unlintedFiles names a file no lint names and the config does not ignore", async () => {
  const ignored = new Set([
    "examples/shared/styles.css",
    "examples/web/react/ssr-examples/e2e/x.ts",
  ]);

  assert.deepEqual(
    await unlintedFiles(
      [
        "examples/shared/store.ts",
        "examples/shared/styles.css",
        "examples/tools/check.ts",
        "examples/web/react/shared/Layout.tsx",
        "examples/web/react/combined/src/main.tsx",
        "examples/web/react/combined-ssr/src/main.tsx",
        "examples/web/react/ssr-examples/e2e/x.ts",
      ],
      [
        "examples/web/react/shared",
        "examples/web/react/combined",
        "examples/tools/check.ts",
      ],
      async (file) => ignored.has(file),
    ),
    // combined's directory is a prefix of combined-ssr's, and claims none of it.
    [
      "examples/shared/store.ts",
      "examples/web/react/combined-ssr/src/main.tsx",
    ],
  );
});

test("unlintedFiles refuses a config that ignores every file a lint reads", async () => {
  // Such a config reports no file, however many of them no lint reads.
  await assert.rejects(
    unlintedFiles(
      ["examples/shared/store.ts", "examples/web/react/combined/src/main.tsx"],
      ["examples/web/react/combined"],
      async () => true,
    ),
    /ignores every file a lint:example names/,
  );
});

// The real tree, read once at collection.
const realPackages = examplePackages(path.join(repoRoot, "examples"));
const realFiles = execFileSync("git", ["ls-files", "-z", "--", "examples"], {
  cwd: repoRoot,
  encoding: "utf8",
  maxBuffer: 256 * 1024 ** 2,
})
  .split("\0")
  .filter((file) => file !== "" && existsSync(path.join(repoRoot, file)));
const realReferences = references(realFiles, (file) =>
  readFileSync(path.join(repoRoot, file), "utf8"),
);
const ciYaml = readFileSync(
  path.join(repoRoot, ".github/workflows/ci.yml"),
  "utf8",
);

test("examplePackages finds the real workspace, aggregators and the shared modules' package included", () => {
  const found = new Set(realPackages.map((pkg) => pkg.name));

  for (const name of [
    "react-basic-example",
    "react-examples-shared",
    "electron-react-example",
    "examples-shared",
  ]) {
    assert.ok(found.has(name), name);
  }
  assert.equal(found.size, realPackages.length, "one entry per package");
  assert.ok(
    realPackages.every(({ dir }) => dir.startsWith("examples/")),
    "directories are repository-relative",
  );
});

test("every tracked file under examples/ builds an example when a pull request changes it", () => {
  const builds = new Set(
    realPackages
      .filter(({ scripts }) =>
        BUILD_SCRIPTS.some((script) => script in scripts),
      )
      .map((pkg) => pkg.name),
  );
  const buildless = realFiles.filter(
    (file) =>
      !planExamples([file], realPackages, realReferences).some((name) =>
        builds.has(name),
      ),
  );

  assert.ok(builds.size > 0, "the workspace has examples that build");
  assert.deepEqual(buildless, []);
});

test("the real examples name files in each form the plan reads", () => {
  const pairs = new Set(
    realReferences.map(({ from, to }) => `${from} → ${to}`),
  );

  for (const pair of [
    // an import with an implied extension
    "examples/web/react/ssr-examples/ssr-store/src/entry-server.tsx → examples/shared/store.ts",
    // a stylesheet imported from code
    "examples/web/react/basic/src/main.tsx → examples/shared/styles.css",
    // angular.json styles
    "examples/web/angular/basic/angular.json → examples/shared/styles.css",
    // a directory a tsconfig includes
    "examples/web/react/combined/tsconfig.json → examples/web/react/shared/",
    // a glob a tsconfig includes
    "examples/web/angular/combined/tsconfig.app.json → examples/shared/",
    // an import from another tree: a desktop example takes React's Layout
    "examples/desktop/electron/react/src/App.tsx → examples/web/react/shared/Layout.tsx",
  ]) {
    assert.ok(pairs.has(pair), pair);
  }
});

test("a change to React's Layout builds the desktop examples that import it", () => {
  // They sit outside examples/web/react/, so only the references reach them.
  const plan = planExamples(
    ["examples/web/react/shared/Layout.tsx"],
    realPackages,
    realReferences,
  );

  for (const name of ["electron-react-example", "tauri-react-example"]) {
    assert.ok(plan.includes(name), name);
  }
});

test("BUILD_SCRIPTS are the scripts Examples (affected) runs", () => {
  const job = /^ {2}examples-build:\n((?: {4}.*\n|\n)+)/m.exec(ciYaml);

  assert.ok(job, "ci.yml has the examples-build job");
  assert.deepEqual(
    [...job[1].matchAll(/run --if-present (\S+)/g)].map((m) => m[1]).toSorted(),
    BUILD_SCRIPTS.toSorted(),
  );
});

test("every package of the real workspace declares lint:example", () => {
  assert.deepEqual(missingLintScript(realPackages), []);
});

test("examples.yml runs the test scripts the examples declare, and no other", () => {
  // `--if-present` passes a name no example has, so a rename on either side
  // would stop the tests without a word.
  const declared = new Set(
    realPackages.flatMap(({ dir }) =>
      Object.keys(
        JSON.parse(
          readFileSync(path.join(repoRoot, dir, "package.json"), "utf8"),
        ).scripts ?? {},
      ).filter((script) => /^test(?::|$)/.test(script)),
    ),
  );
  const workflow = readFileSync(
    path.join(repoRoot, ".github/workflows/examples.yml"),
    "utf8",
  ).replaceAll(/^\s*#.*$/gm, "");

  // It records a video of an example and asserts nothing.
  declared.delete("test:record");

  assert.deepEqual(
    [...workflow.matchAll(/run --if-present (test\S*)/g)]
      .map((match) => match[1])
      .toSorted(),
    [...declared].toSorted(),
  );
});

test("no example depends on @real-router/sources — the adapter authors' package (#2590)", () => {
  // An example is application code, and pnpm resolves only what a package
  // declares, so a manifest without the dependency cannot import it either.
  const offenders = realPackages.filter(({ dir }) => {
    const manifest = JSON.parse(
      readFileSync(path.join(repoRoot, dir, "package.json"), "utf8"),
    );

    return (
      "@real-router/sources" in
      {
        ...manifest.dependencies,
        ...manifest.devDependencies,
      }
    );
  });

  assert.ok(realPackages.length > 0, "the workspace has packages");
  assert.deepEqual(
    offenders.map((pkg) => pkg.name),
    [],
  );
});

test("every @real-router/* dependency of an example is `*` — the lockfile records the release", () => {
  // `pnpm update -r` without `--no-save` rewrites `*` into `^x.y.z`, and on 0.x
  // that caret refuses the next minor; `pnpm add` under `saveExact` writes an
  // exact version. Either one would pin an example behind the next release.
  const pinned = realPackages.flatMap(({ name, dir }) => {
    const manifest = JSON.parse(
      readFileSync(path.join(repoRoot, dir, "package.json"), "utf8"),
    );

    return Object.entries({
      ...manifest.dependencies,
      ...manifest.devDependencies,
    })
      .filter(([dep, spec]) => dep.startsWith("@real-router/") && spec !== "*")
      .map(([dep, spec]) => `${name}: ${dep}@${spec}`);
  });

  assert.ok(realPackages.length > 0, "the workspace has packages");
  assert.deepEqual(pinned, []);
});
