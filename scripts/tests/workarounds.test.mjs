// workarounds.test.mjs — `scripts/workarounds.mjs`: the form of a marker, what
// each condition reads, and the form of every marker this repository carries.
//
// Run:  node --test scripts/tests/workarounds.test.mjs
//
// The unit cells run the conditions on facts built here, the fixture cells run
// the program on a git repository under `os.tmpdir()`, and the repository
// cell reads the markers of this tree. A condition that holds is a report, so
// no cell fails on one: the repository cell holds the form alone.

import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { readClosedYaml } from "../closed-yaml.mjs";
import { withoutGitEnv } from "../git-env.mjs";
import {
  cargoVersions,
  collectMarkers,
  compareVersions,
  evaluate,
  firedByChange,
  firedMarkers,
  lockfileVersions,
  main,
  markersFor,
  parseCondition,
  parseMarker,
  renderMarkdown,
  renderText,
  treeAt,
  treeFacts,
} from "../workarounds.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const SCRIPT = join(ROOT, "scripts", "workarounds.mjs");

const M = "workaround:";

test("a marker is a comment leader, `workaround:` and one condition", () => {
  for (const [line, kind] of [
    [`// ${M} pkg:vue@3.5.46`, "pkg"],
    [`  # ${M} tool:pnpm@12.9.0`, "tool"],
    [` * ${M} upstream:pnpm/pnpm#8912`, "upstream"],
    [`/* ${M} revisit:2027-01-31 */`, "revisit"],
    [`<!-- ${M} pkg:cargo/quick-xml@0.41.0 -->`, "pkg"],
    [`-- ${M} pkg:a@1.0.0`, "pkg"],
    [`; ${M} pkg:a@1.0.0`, "pkg"],
    [`//${M}  pkg:a@1.0.0  `, "pkg"],
  ]) {
    assert.equal(parseMarker(line).kind, kind, line);
  }
  for (const line of [
    `const s = "// ${M} pkg:a@1.0.0";`,
    `// the ${M} remount it`,
    `// Workaround: pkg:a@1.0.0`,
    `${M} pkg:a@1.0.0`,
  ]) {
    assert.equal(parseMarker(line), null, line);
  }
  for (const line of [
    `// ${M}`,
    `// ${M} pkg:a@1.0.0 until it ships`,
    `// ${M}pkg:a@1.0.0`,
    `# ${M} pkg:a`,
  ]) {
    assert.ok("error" in parseMarker(line), line);
  }
});

test("each kind reads its own argument and refuses any other", () => {
  assert.deepEqual(parseCondition("pkg:@vue/test-utils@2.6.0"), {
    kind: "pkg",
    text: "pkg:@vue/test-utils@2.6.0",
    ecosystem: "npm",
    name: "@vue/test-utils",
    version: "2.6.0",
  });
  assert.equal(
    parseCondition("pkg:cargo/quick-xml@0.41.0-rc.1").ecosystem,
    "cargo",
  );
  assert.deepEqual(parseCondition("tool:node@26.12.1"), {
    kind: "tool",
    text: "tool:node@26.12.1",
    name: "node",
    version: "26.12.1",
  });
  assert.deepEqual(parseCondition("upstream:pnpm/pnpm#8912"), {
    kind: "upstream",
    text: "upstream:pnpm/pnpm#8912",
    owner: "pnpm",
    repo: "pnpm",
    number: 8912,
  });
  assert.deepEqual(parseCondition("revisit:2027-01-31"), {
    kind: "revisit",
    text: "revisit:2027-01-31",
    date: "2027-01-31",
  });
  for (const [text, says] of [
    ["pkg:vue@3.5", "`pkg:`"],
    ["pkg:vue@^3.5.0", "`pkg:`"],
    ["pkg:npm/vue@3.5.0", "`pkg:`"],
    ["pkg:vue@3.5.0x", "`pkg:`"],
    ["tool:turbo@2.0.0", "`tool:`"],
    ["tool:pnpm@12", "`tool:`"],
    ["upstream:pnpm#8912", "`upstream:`"],
    ["upstream:pnpm/pnpm#0", "`upstream:`"],
    ["upstream:pnpm/pnpm#12x", "`upstream:`"],
    ["revisit:2027-02-30", "`revisit:`"],
    ["revisit:2027-1-31", "`revisit:`"],
    ["revisit:x2027-01-31", "`revisit:`"],
    ["until:2027-01-31", "pkg:, tool:"],
    ["pkg", "pkg:, tool:"],
  ]) {
    assert.match(parseCondition(text).error, new RegExp(says, "u"), text);
  }
});

test("versions compare as semver does", () => {
  for (const [a, b, sign] of [
    ["1.2.10", "1.2.9", 1],
    ["1.10.0", "1.9.9", 1],
    ["2.0.0", "10.0.0", -1],
    ["1.0.0", "1.0.0", 0],
    ["1.0.0-rc.1", "1.0.0", -1],
    ["1.0.0", "1.0.0-rc.1", 1],
    ["1.0.0-rc.2", "1.0.0-rc.10", -1],
    ["1.0.0-alpha", "1.0.0-beta", -1],
    ["1.0.0-beta", "1.0.0-alpha", 1],
    ["1.0.0-1", "1.0.0-alpha", -1],
    ["1.0.0-alpha", "1.0.0-1", 1],
    ["1.0.0-rc", "1.0.0-rc.1", -1],
    ["1.0.0-rc.x", "1.0.0-rc.x", 0],
    ["1.0.0+build", "1.0.0", 0],
  ]) {
    assert.equal(Math.sign(compareVersions(a, b)), sign, `${a} ? ${b}`);
  }
});

const LOCKFILE = `lockfileVersion: '9.0'

importers:

  .:
    devDependencies:
      vue:
        specifier: ~3.5.39
        version: 3.5.40

packages:

  '@vue/server-renderer@3.5.45':
    resolution: {integrity: sha512-x}

  '@vue/server-renderer@3.5.46':
    resolution: {integrity: sha512-x}

  vue@3.5.46:
    resolution: {integrity: sha512-x}

  local@file:../local:
    resolution: {directory: ../local, type: directory}

snapshots:

  vue@3.5.47(typescript@6.0.3):
    dependencies: {}
`;

test("a pnpm lockfile resolves what its `packages:` keys name", () => {
  const versions = lockfileVersions(LOCKFILE);
  assert.deepEqual(
    [...versions].map(([name, set]) => [name, [...set]]),
    [
      ["@vue/server-renderer", ["3.5.45", "3.5.46"]],
      ["vue", ["3.5.46"]],
    ],
  );
});

test("a Cargo lockfile resolves each `[[package]]`", () => {
  const versions = cargoVersions(`version = 4

[[package]]
name = "quick-xml"
version = "0.39.2"
source = "registry+https://github.com/rust-lang/crates.io-index"

[[package]]
name = "quick-xml"
version = "0.41.0"

[[package]]
name = "local"
version = "git+https://example.com"

[[package]]
name = "prefixed"
version = "v1.2.3"

[[package]]
name = "suffixed"
version = "1.2.3x"
`);
  assert.deepEqual(
    [...versions].map(([name, set]) => [name, [...set]]),
    [["quick-xml", ["0.39.2", "0.41.0"]]],
  );
});

function facts({ npm = {}, cargo = {}, pnpm, node } = {}) {
  const map = (o) =>
    new Map(Object.entries(o).map(([k, v]) => [k, new Set(v)]));
  return {
    versions: { npm: map(npm), cargo: map(cargo) },
    pins: { pnpm, node },
  };
}

async function verdict(text, context) {
  return evaluate(parseCondition(text), context);
}

test("`pkg:` holds once every copy reaches the version, or none is left", async () => {
  const context = {
    facts: facts({
      npm: {
        "@vue/server-renderer": ["3.5.46", "3.5.45"],
        vue: ["3.5.46"],
        "quick-xml": ["1.0.0"],
      },
      cargo: { "quick-xml": ["0.39.2"] },
    }),
  };
  assert.deepEqual(await verdict("pkg:@vue/server-renderer@3.5.46", context), {
    fired: false,
    reason: "a lockfile resolves 3.5.45",
  });
  assert.deepEqual(await verdict("pkg:vue@3.5.46", context), {
    fired: true,
    reason: "every lockfile resolves 3.5.46 or later",
  });
  assert.equal((await verdict("pkg:vue@3.5.47", context)).fired, false);
  assert.deepEqual(await verdict("pkg:gone@1.0.0", context), {
    fired: true,
    reason: "no lockfile resolves it any more",
  });
  assert.equal(
    (await verdict("pkg:cargo/quick-xml@0.41.0", context)).fired,
    false,
  );
  assert.equal((await verdict("pkg:quick-xml@0.41.0", context)).fired, true);
});

test("`tool:` reads the pin", async () => {
  const context = { facts: facts({ pnpm: "12.26.0", node: "26.15.0" }) };
  assert.deepEqual(await verdict("tool:pnpm@12.9.0", context), {
    fired: true,
    reason: "pinned at 12.26.0",
  });
  assert.deepEqual(await verdict("tool:pnpm@12.27.0", context), {
    fired: false,
    reason: "pinned at 12.26.0",
  });
  assert.equal((await verdict("tool:node@26.15.0", context)).fired, true);
  assert.deepEqual(await verdict("tool:node@1.0.0", { facts: facts() }), {
    fired: null,
    reason: "no pin found",
  });
});

test("`upstream:` asks for the state, and an unanswered one is no verdict", async () => {
  const asked = [];
  const answering = (answer) => ({
    upstream: async (condition) => {
      asked.push(condition.number);
      if (answer instanceof Error) throw answer;
      return answer;
    },
  });
  assert.deepEqual(
    await verdict("upstream:a/b#1", answering({ state: "closed" })),
    { fired: true, reason: "closed" },
  );
  assert.deepEqual(
    await verdict(
      "upstream:a/b#2",
      answering({ state: "closed", stateReason: "not_planned" }),
    ),
    { fired: true, reason: "closed (not_planned)" },
  );
  assert.deepEqual(
    await verdict("upstream:a/b#3", answering({ state: "open" })),
    { fired: false, reason: "open" },
  );
  assert.deepEqual(
    await verdict("upstream:a/b#4", answering(new Error("HTTP 403"))),
    { fired: null, reason: "not answered: HTTP 403" },
  );
  assert.deepEqual(
    await verdict("upstream:a/b#5", {
      ...answering({ state: "closed" }),
      offline: true,
    }),
    { fired: null, reason: "not asked, offline" },
  );
  assert.deepEqual(asked, [1, 2, 3, 4]);
});

test("`revisit:` holds from its date on", async () => {
  const context = { today: "2027-01-31" };
  assert.deepEqual(await verdict("revisit:2027-01-31", context), {
    fired: true,
    reason: "2027-01-31 has come",
  });
  assert.deepEqual(await verdict("revisit:2027-02-01", context), {
    fired: false,
    reason: "not before 2027-02-01",
  });
  assert.deepEqual(await verdict("revisit:2000-01-01", {}), {
    fired: null,
    reason: "no date",
  });
});

function marker(file, line, text) {
  const condition = parseCondition(text);
  return "error" in condition
    ? { file, line, error: condition.error }
    : { file, line, condition };
}

test("the report keeps what holds and what could not be asked", async () => {
  const fired = await firedMarkers(
    [
      marker("a", 1, "revisit:2000-01-01"),
      marker("b", 2, "revisit:2999-01-01"),
      marker("c", 3, "upstream:a/b#1"),
      marker("d", 4, "pkg:a"),
    ],
    { facts: facts(), today: "2027-01-31", offline: true },
  );
  assert.deepEqual(
    fired.map((m) => [m.file, m.verdict.fired]),
    [
      ["a", true],
      ["c", null],
    ],
  );
});

test("a change reports what it makes true, and nothing the outside world moves", async () => {
  const base = {
    markers: [
      marker("a.ts", 1, "pkg:vue@3.5.46"),
      marker("ci.yml", 2, "tool:pnpm@12.9.0"),
      marker("old.ts", 3, "pkg:react@1.0.0"),
      marker("other.ts", 1, "pkg:gone@1.0.0"),
    ],
    facts: facts({
      npm: { vue: ["3.5.45"], react: ["0.1.0"] },
      pnpm: "12.26.0",
    }),
  };
  const head = {
    markers: [
      marker("a.ts", 9, "pkg:vue@3.5.46"),
      marker("ci.yml", 5, "tool:pnpm@12.9.0"),
      marker("new.ts", 1, "pkg:gone@1.0.0"),
      marker("date.ts", 1, "revisit:2000-01-01"),
      marker("up.ts", 1, "upstream:a/b#1"),
      marker("bad.ts", 1, "pkg:a"),
    ],
    facts: facts({ npm: { vue: ["3.5.46"] }, pnpm: "12.26.0" }),
  };
  const fired = await firedByChange(head, base);
  assert.deepEqual(
    fired.map((m) => `${m.file}:${m.line}`),
    ["a.ts:9", "new.ts:1"],
  );
});

test("a bump of a package finds the markers that name it", () => {
  const markers = [
    marker("1", 1, "pkg:vue@3.5.46"),
    marker("2", 1, "pkg:vue-router@4.0.0"),
    marker("3", 1, "pkg:@vue/test-utils@2.6.0"),
    marker("4", 1, "tool:pnpm@12.9.0"),
    marker("5", 1, "upstream:pnpm/pnpm#8912"),
    marker("6", 1, "upstream:vuejs/core#1"),
    marker("7", 1, "upstream:vuejs/test-utils#2"),
    marker("8", 1, "pkg:cargo/quick-xml@0.41.0"),
    marker("9", 1, "revisit:2027-01-31"),
    marker("10", 1, "pkg:a"),
  ];
  const files = (name) => markersFor(markers, name).map((m) => m.file);
  assert.deepEqual(files("vue"), ["1"]);
  assert.deepEqual(files("pnpm"), ["4", "5"]);
  assert.deepEqual(files("@vue/test-utils"), ["3", "7"]);
  assert.deepEqual(files("quick-xml"), ["8"]);
  assert.deepEqual(files("core"), ["6"]);
});

test("the report renders as text and as a Markdown list", () => {
  const plain = marker("a.ts", 3, "pkg:vue@3.5.46");
  const bad = marker("b.sh", 4, "pkg:a");
  assert.equal(
    renderText([
      plain,
      { ...plain, verdict: { fired: true, reason: "r" } },
      bad,
    ]),
    [
      "a.ts:3  pkg:vue@3.5.46",
      "a.ts:3  pkg:vue@3.5.46 — r",
      "b.sh:4  malformed: `pkg:` takes <name>@<x.y.z>: pkg:a",
    ].join("\n"),
  );
  assert.equal(
    renderMarkdown([
      { ...plain, verdict: { fired: true, reason: "r" } },
      { ...plain, verdict: { fired: null, reason: "q" } },
    ]),
    [
      "- `a.ts:3` — `pkg:vue@3.5.46`: r",
      "- `a.ts:3` — `pkg:vue@3.5.46`: q (not checked)",
    ].join("\n"),
  );
});

function git(cwd, ...args) {
  return execFileSync(
    "git",
    ["-c", "user.name=t", "-c", "user.email=t@t", ...args],
    {
      cwd,
      encoding: "utf8",
      env: {
        ...withoutGitEnv(process.env),
        GIT_CONFIG_GLOBAL: "/dev/null",
        GIT_CONFIG_SYSTEM: "/dev/null",
      },
    },
  );
}

function write(root, files) {
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
}

function lock(versions) {
  return `lockfileVersion: '9.0'\n\npackages:\n\n${Object.entries(versions)
    .map(([name, version]) => `  ${name}@${version}:\n    resolution: {}\n`)
    .join("\n")}`;
}

/**
 * A repository with a base commit, and a head commit that moves vue to 3.5.46
 * and adds a marker whose condition holds in both.
 */
function fixture() {
  const root = mkdtempSync(join(tmpdir(), "workarounds-"));
  write(root, {
    "package.json": '{ "packageManager": "pnpm@12.26.0+sha512.ab" }\n',
    ".nvmrc": "v26.15.0\n",
    "pnpm-lock.yaml": lock({ vue: "3.5.45" }),
    "sub/pnpm-lock.yaml": lock({ vue: "3.5.46" }),
    "x/old-pnpm-lock.yaml": lock({ vue: "1.0.0" }),
    "crates/Cargo.lock": `[[package]]\nname = "quick-xml"\nversion = "0.39.2"\n`,
    "app/src/a.ts": `export {};\n// ${M} pkg:vue@3.5.46\nconst prose = "${M} pkg:vue@1.0.0";\n`,
    "app/README.md": `<!-- ${M} pkg:vue@1.0.0 -->\n`,
    "ci.yml": `# ${M} tool:pnpm@12.9.0\n`,
    "crates/allow.toml": `# ${M} pkg:cargo/quick-xml@0.41.0\n`,
    "bad.sh": `# ${M} pkg:vue\n`,
    "up.sh": `# ${M} upstream:nobody/nothing#1\n`,
  });
  git(root, "init", "-q", "-b", "main", ".");
  git(root, "add", "-A");
  git(root, "commit", "-qm", "base");
  write(root, {
    "pnpm-lock.yaml": lock({ vue: "3.5.46" }),
    "late.yml": `# ${M} tool:pnpm@12.0.0\n`,
  });
  git(root, "add", "-A");
  git(root, "commit", "-qm", "head");
  return root;
}

async function run(root, argv) {
  const out = [];
  const err = [];
  const code = await main(argv, {
    root,
    out: (text) => out.push(text),
    err: (text) => err.push(text),
  });
  return { code, out, err };
}

test("the program lists, filters and reports a repository's markers", async (t) => {
  const root = fixture();
  t.after(() => rmSync(root, { recursive: true, force: true }));

  assert.deepEqual(treeFacts(treeAt(root)).pins, {
    pnpm: "12.26.0",
    node: "26.15.0",
  });
  assert.deepEqual(
    [...treeFacts(treeAt(root, "HEAD~1")).versions.npm.get("vue")].sort(),
    ["3.5.45", "3.5.46"],
  );

  const malformed = [
    "bad.sh:1  malformed: `pkg:` takes <name>@<x.y.z>: pkg:vue",
  ];
  const listed = [
    "app/src/a.ts:2  pkg:vue@3.5.46",
    "ci.yml:1  tool:pnpm@12.9.0",
    "crates/allow.toml:1  pkg:cargo/quick-xml@0.41.0",
    "late.yml:1  tool:pnpm@12.0.0",
    "up.sh:1  upstream:nobody/nothing#1",
  ].join("\n");
  assert.deepEqual(await run(root, []), {
    code: 0,
    out: [listed],
    err: malformed,
  });
  assert.deepEqual((await run(root, ["--md"])).out, [listed]);
  assert.deepEqual((await run(root, ["--pkg", "quick-xml"])).out, [
    "crates/allow.toml:1  pkg:cargo/quick-xml@0.41.0",
  ]);
  assert.deepEqual((await run(root, ["--fired", "--offline"])).out, [
    [
      "app/src/a.ts:2  pkg:vue@3.5.46 — every lockfile resolves 3.5.46 or later",
      "ci.yml:1  tool:pnpm@12.9.0 — pinned at 12.26.0",
      "late.yml:1  tool:pnpm@12.0.0 — pinned at 12.26.0",
      "up.sh:1  upstream:nobody/nothing#1 — not asked, offline",
    ].join("\n"),
  ]);
  assert.deepEqual(await run(root, ["--fired", "--base", "HEAD~1", "--md"]), {
    code: 0,
    out: [
      [
        "- `app/src/a.ts:2` — `pkg:vue@3.5.46`: every lockfile resolves 3.5.46 or later",
        "- `late.yml:1` — `tool:pnpm@12.0.0`: pinned at 12.26.0",
      ].join("\n"),
    ],
    err: malformed,
  });
  assert.deepEqual((await run(root, ["--fired", "--base", "HEAD"])).out, []);
});

test("a repository without markers prints nothing", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "workarounds-empty-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  write(root, { "a.ts": "export {};\n" });
  git(root, "init", "-q", "-b", "main", ".");
  git(root, "add", "-A");
  git(root, "commit", "-qm", "only");

  assert.deepEqual(collectMarkers(treeAt(root, "HEAD")), []);
  assert.deepEqual(treeFacts(treeAt(root, "HEAD")).pins, {
    pnpm: undefined,
    node: undefined,
  });
  assert.deepEqual(await run(root, ["--fired", "--offline"]), {
    code: 0,
    out: [],
    err: [],
  });
});

test("a usage error exits 2, the program as well as the function", async () => {
  for (const argv of [
    ["--bogus"],
    ["--pkg"],
    ["--base"],
    ["--pkg", "vue", "--fired"],
  ]) {
    assert.equal((await run(ROOT, argv)).code, 2, argv.join(" "));
  }
  const child = spawnSync(process.execPath, [SCRIPT, "--bogus"], {
    encoding: "utf8",
  });
  assert.equal(child.status, 2);
  assert.match(child.stderr, /^usage: workarounds\.mjs/u);
});

const WORKFLOW = readClosedYaml(
  readFileSync(join(ROOT, ".github", "workflows", "workarounds.yml"), "utf8"),
).toJS();

/** The `github-script` body of a job of `workarounds.yml`. */
function scriptOf(job) {
  return WORKFLOW.jobs[job].steps.find((step) =>
    String(step.uses).startsWith("actions/github-script@"),
  ).with.script;
}

const AsyncFunction = (async () => {}).constructor;

/**
 * Runs a job's `github-script` body against a stub of the API that answers the
 * lists with `comments` and `issues`; returns the writes it made.
 */
async function writesOf(job, { fired, comments = [], issues = [] }) {
  const dir = mkdtempSync(join(tmpdir(), "workarounds-script-"));
  try {
    writeFileSync(join(dir, "fired.md"), fired);
    const calls = [];
    const call = (name, data) => async (args) => {
      calls.push({ name, args });
      return { data };
    };
    const github = {
      rest: {
        issues: {
          listComments: call("listComments", comments),
          listForRepo: call("listForRepo", issues),
          createComment: call("createComment"),
          updateComment: call("updateComment"),
          create: call("create"),
          update: call("update"),
        },
      },
    };
    const context = {
      repo: { owner: "o", repo: "r" },
      issue: { number: 7 },
      serverUrl: "https://github.com",
      runId: 42,
    };
    await new AsyncFunction(
      "require",
      "github",
      "context",
      "process",
      scriptOf(job),
    )(createRequire(import.meta.url), github, context, {
      env: { RUNNER_TEMP: dir },
    });
    return calls;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const FIRED =
  "- `a.ts:2` — `pkg:vue@3.5.46`: every lockfile resolves 3.5.46 or later";

test("the pull request keeps one comment, and none until a condition turns true", async () => {
  const writes = async (input) =>
    (await writesOf("pull-request", input)).filter(
      (c) => c.name !== "listComments",
    );
  assert.deepEqual(await writes({ fired: "\n" }), []);

  const [created] = await writes({
    fired: `${FIRED}\n`,
    comments: [{ id: 3, body: "another bot" }],
  });
  assert.equal(created.name, "createComment");
  assert.equal(created.args.issue_number, 7);
  assert.match(created.args.body, /^<!-- workarounds-advisory -->\n/u);
  assert.ok(created.args.body.includes(`\n${FIRED}\n`));

  const ours = { id: 5, body: "<!-- workarounds-advisory -->\nold" };
  const [updated] = await writes({ fired: FIRED, comments: [ours] });
  assert.deepEqual(
    [updated.name, updated.args.comment_id],
    ["updateComment", 5],
  );
  assert.ok(updated.args.body.includes(FIRED));

  const [cleared] = await writes({ fired: "", comments: [ours] });
  assert.equal(cleared.name, "updateComment");
  assert.match(cleared.args.body, /No removal condition turns true/u);
  assert.ok(!cleared.args.body.includes("Advisory"));
});

test("the tracker opens one issue, rewrites it, and closes it once nothing holds", async () => {
  const calls = await writesOf("tracker", { fired: "" });
  assert.deepEqual(
    calls.map((c) => c.name),
    ["listForRepo"],
  );
  assert.deepEqual(calls[0].args, {
    owner: "o",
    repo: "r",
    state: "open",
    labels: "dependencies",
    per_page: 100,
  });

  const writes = async (input) =>
    (await writesOf("tracker", input)).filter((c) => c.name !== "listForRepo");
  const [created] = await writes({
    fired: FIRED,
    issues: [{ number: 8, body: "another tracker" }],
  });
  assert.equal(created.name, "create");
  assert.deepEqual(created.args.labels, ["dependencies", "area: build"]);
  assert.match(created.args.body, /^<!-- workarounds-tracker -->\n/u);
  assert.ok(created.args.body.includes(FIRED));
  assert.ok(
    created.args.body.includes("https://github.com/o/r/actions/runs/42"),
  );

  const ours = { number: 9, body: "<!-- workarounds-tracker -->\nold" };
  const [updated] = await writes({ fired: FIRED, issues: [ours] });
  assert.deepEqual([updated.name, updated.args.issue_number], ["update", 9]);
  assert.ok(updated.args.body.includes(FIRED));
  assert.equal(updated.args.state, undefined);

  const closing = await writes({ fired: "\n", issues: [ours] });
  assert.deepEqual(
    closing.map((c) => [c.name, c.args.issue_number, c.args.state]),
    [
      ["createComment", 9, undefined],
      ["update", 9, "closed"],
    ],
  );
  assert.equal(closing[1].args.state_reason, "completed");
});

const REPOSITORY_MARKERS = collectMarkers(treeAt(ROOT));

test("every marker of this repository is well formed", () => {
  const markers = REPOSITORY_MARKERS;
  assert.deepEqual(
    markers.filter((m) => m.error).map((m) => renderText([m])),
    [],
  );
  assert.ok(
    markers.some(
      (m) =>
        m.file === "pnpm-workspace.yaml" &&
        m.condition.text === "upstream:dependabot/dependabot-core#15904",
    ),
    "the marker of `pmOnFail` is found",
  );
});
