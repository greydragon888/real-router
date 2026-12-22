// cross-router-board.test.mjs — the two workflows that publish the cross-router
// board leave its data whole.
//
// Run:  node --test scripts/tests/cross-router-board.test.mjs
//
// `cross-router-bench.yml` publishes a fresh snapshot, and
// `cross-router-board.yml` rebuilds the page from the snapshot already
// published. The site is the only lasting copy of that data: a run's artifact
// expires, and git tracks none. Each of these would lose or age it with every
// job green, and is refused here:
//   - a publisher that leaves out a file of the site: the next rebuild has
//     nothing to read;
//   - two publishers that run at once: the slower one puts its older page back;
//   - a rebuild that reads the site while the CDN still serves the copy from
//     before the last deploy: it publishes that older copy over the new one.
//
// The shell of the steps is run, not read: over a scratch directory, with `gh`
// and `sleep` stubbed.

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import {
  SITE,
  readPublished,
  refusal,
} from "../../cross-router-bench/deck/published-snapshot.mjs";
import { readClosedYaml } from "../closed-yaml.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const workflow = (name) =>
  readClosedYaml(
    readFileSync(join(ROOT, ".github/workflows", name), "utf8"),
  ).toJS();

const BENCH = workflow("cross-router-bench.yml");
const BOARD = workflow("cross-router-board.yml");

const FILES = [
  "cross-router-report.pdf",
  "deck-data.json",
  "index.html",
  "matcher-results.json",
];

function step(jobs, id) {
  const found = Object.values(jobs)
    .flatMap((job) => job.steps ?? [])
    .filter((candidate) => candidate.id === id);

  assert.equal(found.length, 1, `${found.length} steps have the id ${id}`);

  return found[0];
}

/** Runs a step's script in a scratch directory, as GitHub's bash does. */
function run(script, { files = {}, bin = {}, env = {} }, look) {
  const dir = mkdtempSync(join(tmpdir(), "board-"));

  try {
    for (const [file, text] of Object.entries(files)) {
      mkdirSync(dirname(join(dir, file)), { recursive: true });
      writeFileSync(join(dir, file), text);
    }
    mkdirSync(join(dir, ".bin"));
    for (const [name, text] of Object.entries(bin)) {
      writeFileSync(join(dir, ".bin", name), `#!/bin/sh\n${text}\n`);
      chmodSync(join(dir, ".bin", name), 0o755);
    }
    execFileSync("bash", ["-e", "-o", "pipefail", "-c", script], {
      cwd: dir,
      stdio: ["ignore", "ignore", "pipe"],
      env: {
        ...process.env,
        PATH: `${join(dir, ".bin")}:${process.env.PATH}`,
        GITHUB_OUTPUT: join(dir, ".output"),
        GITHUB_REPOSITORY: "owner/name",
        ...env,
      },
    });

    return look(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const published = (dir) =>
  Object.fromEntries(
    readdirSync(join(dir, "public"))
      .sort()
      .map((file) => [file, readFileSync(join(dir, "public", file), "utf8")]),
  );

/** What each producer leaves for its assemble step, file → text. */
const DECK = {
  "deck/out/deck.html": "index.html",
  "deck/out/deck-data.json": "deck-data.json",
  "deck/out/cross-router-report.pdf": "cross-router-report.pdf",
  "matcher-bench/results.json": "matcher-results.json",
};
const under = (prefix) =>
  Object.fromEntries(
    Object.entries(DECK).map(([file, text]) => [`${prefix}/${file}`, text]),
  );

test("both publishers leave the same four files on the site", () => {
  const whole = Object.fromEntries(FILES.map((file) => [file, file]));

  assert.deepEqual(
    run(step(BENCH.jobs, "assemble").run, { files: under("site") }, published),
    whole,
  );
  assert.deepEqual(
    run(
      step(BOARD.jobs, "assemble").run,
      { files: under("cross-router-bench") },
      published,
    ),
    whole,
  );
});

test("a rebuild that lacks a file of the site fails before it deploys", () => {
  for (const missing of Object.keys(DECK)) {
    const files = under("cross-router-bench");

    delete files[`cross-router-bench/${missing}`];
    assert.throws(
      () => run(step(BOARD.jobs, "assemble").run, { files }, published),
      missing,
    );
  }
});

test("the publishers share one concurrency group, and neither cancels the other", () => {
  for (const { concurrency } of [BENCH, BOARD]) {
    assert.deepEqual(concurrency, {
      group: "cross-router-bench",
      "cancel-in-progress": false,
    });
  }
});

test("a rebuild waits until the CDN has dropped the page before the last deploy", () => {
  const MAX_AGE = 600; // the site's `cache-control: max-age`
  const slept = (ago) => {
    const at = Math.floor(Date.now() / 1000) - ago;

    return run(
      step(BOARD.jobs, "cdn").run,
      {
        bin: {
          gh: `case "$*" in *statuses*) echo ${at} ;; *) echo 42 ;; esac`,
          sleep: 'echo "$1" > slept',
        },
        env: { GH_TOKEN: "stub" },
      },
      (dir) =>
        readdirSync(dir).includes("slept")
          ? Number(readFileSync(join(dir, "slept"), "utf8"))
          : 0,
    );
  };

  for (const ago of [0, 599]) {
    assert.ok(slept(ago) + ago >= MAX_AGE, `${ago} s ago: ${slept(ago)} s`);
    assert.ok(slept(ago) + ago < 2 * MAX_AGE, `${ago} s ago: ${slept(ago)} s`);
  }
  assert.equal(slept(3600), 0);

  const steps = Object.values(BOARD.jobs).flatMap((job) => job.steps ?? []);
  const reads = steps.findIndex(({ run: text = "" }) =>
    text.includes("--published"),
  );

  assert.ok(reads > 0, "no step reads the published snapshot");
  assert.ok(steps.findIndex(({ id }) => id === "cdn") < reads);
});

test("an unanswered question about the last deploy stops the rebuild", () => {
  assert.throws(() =>
    run(
      step(BOARD.jobs, "cdn").run,
      { bin: { gh: "exit 1", sleep: "exit 0" }, env: { GH_TOKEN: "stub" } },
      () => {},
    ),
  );
});

test("only master publishes, on a hosted runner, and the deploy waits for the rebuild", () => {
  assert.deepEqual(BOARD.on.push.branches, ["master"]);
  assert.ok(BOARD.on.push.paths.includes("cross-router-bench/deck/**"));

  for (const [id, job] of Object.entries(BOARD.jobs)) {
    assert.equal(job["runs-on"], "ubuntu-latest", id);
  }

  const { deploy } = BOARD.jobs;

  assert.equal(deploy.needs, "rebuild");
  assert.equal(deploy.environment.name, "github-pages");
  assert.deepEqual(deploy.permissions, { pages: "write", "id-token": "write" });
});

// ---- the reader of the published snapshot ----------------------------------

const cohorts = () =>
  Object.fromEntries(
    ["react", "vue", "solid", "svelte", "angular"].map((co) => [co, { a: 1 }]),
  );
const whole = () => ({
  META: {
    commit: "be8abbcd",
    date: "2026-11-16T00:59:41.267Z",
    cells: { written: 166, expected: 166 },
  },
  DATA: cohorts(),
  GRID: cohorts(),
  SWEEP: cohorts(),
});

test("a snapshot that is not whole is refused", () => {
  assert.equal(refusal(whole()), null);
  assert.match(refusal(null), /not an object/u);
  assert.match(refusal([]), /not an object/u);
  assert.match(refusal({}), /META/u);

  const broken = (edit) => {
    const data = whole();

    edit(data);

    return refusal(data);
  };

  assert.match(
    broken((d) => delete d.META.commit),
    /META/u,
  );
  assert.match(
    broken((d) => delete d.META.date),
    /META/u,
  );
  assert.match(
    broken((d) => delete d.META.cells),
    /not whole/u,
  );
  assert.match(
    broken((d) => (d.META.cells.written = 165)),
    /165 of 166/u,
  );
  assert.match(
    broken((d) => (d.META.cells = { written: 0, expected: 0 })),
    /not whole/u,
  );
  for (const key of ["DATA", "GRID", "SWEEP"]) {
    assert.match(
      broken((d) => delete d[key]),
      new RegExp(key, "u"),
    );
    assert.match(
      broken((d) => (d[key].vue = {})),
      /vue/u,
    );
    assert.match(
      broken((d) => (d[key].vue = [1])),
      /vue/u,
    );
  }
});

test("the reader returns the site's two files as they are, or throws", async () => {
  const site = (answers) => ({
    get: async (url) => {
      const { status = 200, text } = answers[url.slice(SITE.length)] ?? {
        status: 404,
        text: "",
      };

      return { ok: status < 300, status, text: async () => text };
    },
  });
  const deck = `${JSON.stringify(whole())}\n`;
  const matcher = '{ "cohorts": {} }';
  const read = (answers) => readPublished(site(answers));

  const good = await read({
    "deck-data.json": { text: deck },
    "matcher-results.json": { text: matcher },
  });

  assert.equal(good.deckData, deck);
  assert.equal(good.matcher, matcher);
  assert.equal(good.meta.commit, "be8abbcd");

  await assert.rejects(
    read({ "matcher-results.json": { text: matcher } }),
    /deck-data\.json answered 404/u,
  );
  await assert.rejects(
    read({ "deck-data.json": { text: "<html>" } }),
    /is not JSON/u,
  );
  await assert.rejects(
    read({ "deck-data.json": { text: "{}" } }),
    /is refused: META/u,
  );
  await assert.rejects(
    read({ "deck-data.json": { text: deck } }),
    /matcher-results\.json answered 404/u,
  );
  await assert.rejects(
    read({
      "deck-data.json": { text: deck },
      "matcher-results.json": { text: "{}" },
    }),
    /holds no cohorts/u,
  );
});
