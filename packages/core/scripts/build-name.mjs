// build-name.mjs — the name of a build of core.
//
// `tsdown.config.mts` writes it into the bundle, and
// `scripts/tests/core-build-name.test.mjs` holds what it has to tell apart.

import { createHash } from "node:crypto";
import { globSync, readFileSync } from "node:fs";
import { join, sep } from "node:path";

/**
 * The name of the build made from the package at `root`, `__CORE_BUILD__` in
 * `src/perBuild.ts`: the version and a fingerprint of the sources. Copies of
 * core that carry one name read what each other wrote, so two builds whose
 * sources differ must not share it, and the version alone does not tell them
 * apart: a canary, a local build and a release can all carry one.
 *
 * @param {string} root
 * @returns {string}
 */
export function buildName(root) {
  const { version } = JSON.parse(
    readFileSync(join(root, "package.json"), "utf8"),
  );
  const files = globSync("src/**/*.ts", { cwd: root })
    .map((file) => file.split(sep).join("/"))
    .toSorted();
  const fingerprint = createHash("sha256");

  for (const file of files) {
    const text = readFileSync(join(root, file), "utf8");

    fingerprint.update(JSON.stringify([file, text]));
  }

  return `${version}+${fingerprint.digest("hex").slice(0, 8)}`;
}
