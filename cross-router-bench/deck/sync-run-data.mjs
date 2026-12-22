// Pull a benchmark snapshot into the local deck pipeline and rebuild the deck.
//
//   node sync-run-data.mjs --published [--pdf]
//   node sync-run-data.mjs <run-id-or-url> [--pdf] [--repo owner/name]
//
// `results/` and `matcher-bench/results.json` are gitignored, so a fresh checkout has no data
// to build a deck from — and running the full matrix locally is a ~6 h job. This refreshes the
// gitignored data inputs the deck reads, then rebuilds deck.html + print.html from the tracked
// SOURCE — so the deck gets the snapshot's numbers AND whatever text edits are currently on disk.
//
// `--published` reads the snapshot behind the live board from its site: deck/out/deck-data.json and
// matcher-bench/results.json. No login, and no expiry. The site does not carry `results/`, so
// that directory stays as it was: do not run deck-extract.mjs after it.
//
// A run id pulls the `bench-results` artifact of that "Cross Routers Benchmarks" run through `gh`
// (`gh auth login` first), which GitHub deletes after 30 days: the same two files, and results/.
// The artifact's own deck.html / PDF are discarded on purpose: they were built from the run's
// source, not yours.
//
// The current deck-data.json is backed up to out/deck-data.prev.json.

import { execFileSync } from "node:child_process";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { SITE, readPublished } from "./published-snapshot.mjs";

const DIR = import.meta.dirname; // .../deck
const CR = join(DIR, ".."); // .../cross-router-bench
const OUT = join(DIR, "out");

const args = process.argv.slice(2);
const withPdf = args.includes("--pdf");
const published = args.includes("--published");
const repoI = args.indexOf("--repo");
const repo = repoI >= 0 ? args[repoI + 1] : "greydragon888/real-router";
const runArg = args.find((a) => !a.startsWith("--") && a !== repo);
if (published === Boolean(runArg)) {
  console.error(
    "usage: node sync-run-data.mjs (--published | <run-id-or-url>) [--pdf] [--repo owner/name]",
  );
  process.exit(2);
}

function describe(meta) {
  console.log(
    `  snapshot: commit ${meta.commit} · ${String(meta.date).slice(0, 10)} · n=${meta.runs} · ` +
      `${meta.cpu} (${meta.runner}) · matrix ${meta.cells?.written}/${meta.cells?.expected}`,
  );
}

function backUp() {
  mkdirSync(OUT, { recursive: true });
  if (existsSync(join(OUT, "deck-data.json"))) {
    cpSync(join(OUT, "deck-data.json"), join(OUT, "deck-data.prev.json"));
    console.log("  backed up current → out/deck-data.prev.json");
  }
}

async function pullPublished() {
  console.log(`↓ reading the published snapshot from ${SITE} …`);
  const { deckData, matcher, meta } = await readPublished();
  describe(meta);
  backUp();
  writeFileSync(join(OUT, "deck-data.json"), deckData);
  writeFileSync(join(CR, "matcher-bench/results.json"), matcher);
  console.log("  refreshed: out/deck-data.json · matcher-bench/results.json");
}

function pullRun() {
  // accept a full Actions URL (…/runs/29695303795[/…]) or a bare run id
  const runId = ((runArg.match(/runs\/(\d+)/) || [, runArg])[1] || "").replace(/\D/g, "");
  if (!runId) {
    console.error(`cannot parse a run id from "${runArg}"`);
    process.exit(2);
  }

  const tmp = mkdtempSync(join(tmpdir(), "bench-sync-"));
  try {
    // 1. download the bench-results artifact
    console.log(`↓ downloading bench-results from ${repo} run ${runId} …`);
    try {
      execFileSync("gh", ["run", "download", runId, "-R", repo, "-n", "bench-results", "-D", tmp], {
        stdio: ["ignore", "inherit", "inherit"],
      });
    } catch {
      throw new Error(
        "gh run download failed — check the run id and `gh auth login`. The artifact of a run older\n" +
          "than 30 days is gone: `--published` reads the snapshot behind the live board.",
      );
    }

    const aData = join(tmp, "deck/out/deck-data.json");
    const aMatcher = join(tmp, "matcher-bench/results.json");
    const aResults = join(tmp, "results");
    for (const [p, what] of [
      [aData, "deck/out/deck-data.json"],
      [aMatcher, "matcher-bench/results.json"],
      [aResults, "results/"],
    ]) {
      if (!existsSync(p))
        throw new Error(`artifact is missing ${what} — wrong artifact or a partial run.`);
    }
    describe(JSON.parse(readFileSync(aData, "utf8")).META || {});

    // 2. back up the current deck-data, then copy the three inputs in
    backUp();
    cpSync(aData, join(OUT, "deck-data.json"));
    cpSync(aMatcher, join(CR, "matcher-bench/results.json"));
    // mirror results/ exactly — drop local stale cells that aren't in this snapshot
    rmSync(join(CR, "results"), { recursive: true, force: true });
    cpSync(aResults, join(CR, "results"), { recursive: true });
    console.log("  refreshed: out/deck-data.json · matcher-bench/results.json · results/");
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

try {
  if (published) await pullPublished();
  else pullRun();
} catch (error) {
  console.error(`\n✗ ${error.message}`);
  process.exit(1);
}

// 3. rebuild the deck from tracked SOURCE + fresh data (NOT the artifact's deck.html)
console.log("↻ rebuilding deck …");
execFileSync("node", [join(DIR, "build-deck.mjs")], { stdio: "inherit" });
if (withPdf) execFileSync("node", [join(DIR, "render-pdf.mjs")], { stdio: "inherit" });

console.log(`\n✓ deck rebuilt from ${published ? "the published snapshot" : "that run"}.`);
