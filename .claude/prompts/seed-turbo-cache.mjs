#!/usr/bin/env node
// Seeds a turbo cache of a run's own with what the main checkout's cache holds for a worktree.
//
//   node .claude/prompts/seed-turbo-cache.mjs <worktree> <cache dir>
//   TURBO_CACHE=local:rw TURBO_CACHE_DIR=<cache dir> git commit … / git push …
//
// In a worktree turbo reads and writes the cache of the main checkout. The hooks
// with a cache of their own leave that one alone and keep their misses: what the
// commit has run, the push replays. The seed adds the hits. The main cache is
// only read.
//
// Exit codes: 0 seeded, 1 turbo names hits and the main cache has no file of
// them, 2 wrong arguments. A dry run that fails throws.
import { execFileSync } from "node:child_process";
import { constants, copyFileSync, existsSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";

// The turbo runs of both hooks (`scripts/checks.mjs`). One that is missing here
// costs time alone: its tasks run anew.
const RUNS = [
  ["test", "lint"],
  ["//#test:tooling"],
  ["build", "lint:package", "lint:types"],
  ["lint:bench", "--filter=router-benchmarks"],
  ["test:stress"],
];
const FILES = [".tar.zst", "-meta.json", "-manifest.json"];

const [worktree, target] = process.argv.slice(2);

if (!worktree || !target) {
  console.error("usage: seed-turbo-cache.mjs <worktree> <cache dir>");
  process.exit(2);
}

const run = (command, args) =>
  execFileSync(command, args, {
    cwd: worktree,
    encoding: "utf8",
    env: { ...process.env, TURBO_CACHE: "local:r" },
    maxBuffer: 256 << 20,
    stdio: ["ignore", "pipe", "ignore"],
  });

const commonDir = ["rev-parse", "--path-format=absolute", "--git-common-dir"];
const source = join(dirname(run("git", commonDir).trim()), ".turbo", "cache");
const tasks = new Map();

for (const args of RUNS) {
  const out = run("pnpm", ["turbo", "run", ...args, "--dry=json"]);
  const json = out.slice(out.indexOf("{"), out.lastIndexOf("}") + 1);

  for (const { hash, command, cache } of JSON.parse(json).tasks) {
    // A task without a command has nothing to run and is always a miss.
    if (command !== "<NONEXISTENT>") {
      tasks.set(hash, cache.status === "HIT");
    }
  }
}

const hits = [...tasks].filter(([, isHit]) => isHit).map(([hash]) => hash);
let copied = 0;

mkdirSync(target, { recursive: true });

for (const name of hits.flatMap((hash) => FILES.map((end) => hash + end))) {
  if (existsSync(join(source, name))) {
    copyFileSync(
      join(source, name),
      join(target, name),
      constants.COPYFILE_FICLONE,
    );
    copied++;
  }
}

console.log(
  `${tasks.size} tasks, ${hits.length} hits, ${copied} files copied from ${source}`,
);

if (hits.length > 0 && copied === 0) {
  process.exit(1);
}
