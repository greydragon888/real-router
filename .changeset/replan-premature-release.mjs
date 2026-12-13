#!/usr/bin/env node
/**
 * Re-plan a release that was merged while `master` carried a changeset the
 * release PR did not include.
 *
 * A merged release PR allocates a version for every package it bumps, and the
 * `Changesets` run on its commit publishes them only when that commit's tree
 * carries no changeset. When it carries one, the run opens the next release PR
 * instead, which would version the pending changeset on top of the allocated
 * numbers: a number bumped again would exist only in a CHANGELOG section, with
 * no npm version and no tag.
 *
 * This runs first in the root `version` script, which `changesets/action` runs
 * on the tip of `master`. It walks the release commits from the newest and
 * reverts — staged, not committed — each one whose tree carried a changeset,
 * none of whose versions npm has, and one of whose versions, if it allocated
 * any, is still current. That restores the changesets they consumed and the
 * versions they started from, and `changeset version` then plans all of them
 * again from the published versions.
 *
 * The walk stops at the first release commit whose tree carried no changeset:
 * its own run publishes it, possibly after this one. A release commit npm has
 * in part, a registry that does not answer, uncommitted changes or a revert
 * that conflicts with a later commit fails the step, and nothing is reverted.
 */

import { execFileSync, spawnSync } from "node:child_process";

import {
  fetchNpmVersion,
  readPublicPackages,
} from "./unpublished-packages.mjs";

/** How `changesets.yml` titles the release PR; its squash commit keeps the title. */
const RELEASE_PREFIX = "release: version packages";

class Refusal extends Error {}

const git = (args) =>
  execFileSync("git", args, {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });

const lines = (text) => text.split("\n").filter(Boolean);
const short = (sha) => sha.slice(0, 9);
const spec = ({ name, version }) => `${name}@${version}`;

/** The changesets a revision carries, counted as the release job counts them. */
const changesetsAt = (revision) =>
  lines(
    git(["ls-tree", "-r", "--name-only", revision, "--", ".changeset/"]),
  ).filter((file) => file.endsWith(".md") && file !== ".changeset/README.md");

const manifestAt = (revision, file) =>
  JSON.parse(git(["show", `${revision}:${file}`]));

/** The public packages whose version a commit changed. */
function allocations(sha) {
  const made = [];
  for (const file of lines(
    git([
      "diff",
      "--name-only",
      `${sha}^`,
      sha,
      "--",
      "packages/*/package.json",
    ]),
  )) {
    const after = manifestAt(sha, file);
    const from = manifestAt(`${sha}^`, file).version;
    if (after.private !== true && after.version !== from) {
      made.push({ name: after.name, version: after.version, from });
    }
  }
  return made;
}

/** Release commits on the first-parent history of HEAD, newest first. */
const releaseCommits = () =>
  lines(git(["log", "--first-parent", "--format=%H %s", "HEAD"]))
    .map((line) => {
      const space = line.indexOf(" ");
      return { sha: line.slice(0, space), subject: line.slice(space + 1) };
    })
    .filter(({ subject }) => subject.startsWith(RELEASE_PREFIX));

/** The release commits to revert, newest first, and why the walk stopped. */
async function plan() {
  if (changesetsAt("HEAD").length === 0) {
    return { chosen: [], stop: "no changeset is pending" };
  }

  const tags = new Set(lines(git(["tag", "--list"])));
  // Each package's version once the commits chosen so far are reverted.
  const current = new Map(
    readPublicPackages().map((pkg) => [pkg.name, pkg.version]),
  );
  const chosen = [];

  for (const commit of releaseCommits()) {
    const label = `${short(commit.sha)} "${commit.subject}"`;
    if (changesetsAt(commit.sha).length === 0) {
      return {
        chosen,
        stop: `${label} carried no changeset, so its own run publishes it`,
      };
    }
    const made = allocations(commit.sha);
    // A re-plan can keep every number and change only CHANGELOG sections.
    if (
      made.length > 0 &&
      !made.some(
        (allocation) => current.get(allocation.name) === allocation.version,
      )
    ) {
      return { chosen, stop: `no version ${label} allocated is current` };
    }
    const published = [];
    for (const allocation of made) {
      if (
        tags.has(spec(allocation)) ||
        (await fetchNpmVersion(spec(allocation))) !== null
      ) {
        published.push(allocation);
      }
    }
    if (published.length > 0) {
      if (published.length < made.length) {
        throw new Refusal(
          `${label} is on npm in part (${published.map(spec).join(", ")}): reverting it ` +
            "would hand those numbers out again",
        );
      }
      return { chosen, stop: `npm has every version ${label} allocated` };
    }
    chosen.push({ ...commit, made });
    for (const allocation of made) {
      current.set(allocation.name, allocation.from);
    }
  }

  return { chosen, stop: "no release commit is left" };
}

function revert(chosen) {
  const changes = git(["status", "--porcelain", "--untracked-files=no"]);
  if (changes !== "") {
    throw new Refusal(
      `uncommitted changes in tracked files:\n${changes.trimEnd()}`,
    );
  }
  const shas = chosen.map(({ sha }) => sha);
  const result = spawnSync("git", ["revert", "--no-commit", ...shas], {
    encoding: "utf8",
  });
  if (result.status !== 0) {
    spawnSync("git", ["revert", "--abort"], { encoding: "utf8" });
    throw new Refusal(
      `reverting ${shas.map(short).join(", ")} conflicts with a later commit:\n` +
        `${result.stdout}${result.stderr}`.trimEnd(),
    );
  }
  // `--no-commit` leaves the revert in progress; the release PR's own commit
  // follows, so only the staged changes stay.
  git(["revert", "--quit"]);
}

try {
  const { chosen, stop } = await plan();
  if (chosen.length === 0) {
    console.log(`Release re-plan: nothing to re-plan — ${stop}`);
  } else {
    revert(chosen);
    for (const { sha, subject, made } of chosen) {
      console.log(
        `↩ ${short(sha)} ${subject}: ${made.map(spec).join(", ") || "no public version"}`,
      );
    }
    console.log(
      `::warning title=Release re-planned::reverted ${chosen.map(({ sha }) => short(sha)).join(", ")}, ` +
        "whose versions npm never received; the changesets they consumed are pending again, " +
        "and this release PR versions them from the published versions",
    );
  }
} catch (error) {
  const refused = error instanceof Refusal;
  console.log(
    `::error title=Release re-plan ${refused ? "refused" : "failed"}::${error.message.split("\n")[0]}`,
  );
  console.error(`\n${error.message}`);
  if (refused) {
    console.error(
      "\nNothing was reverted, and the release PR is not updated. Every run " +
        "refuses the same way until a hand resolves this release commit: " +
        "reverted on master, or its versions published.",
    );
  }
  process.exitCode = 1;
}
