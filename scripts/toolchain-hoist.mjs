// toolchain-hoist.mjs — the names pnpm links into the root `node_modules`, read
// from the manifests of `toolchain/`.
//
// The tools of `toolchain/*` are declared outside the root manifest, because
// turbo folds the root's dependencies into the hash of every task. Their
// callers resolve them from the root all the same: the root `eslint.config.mjs`,
// the configs the root scripts load, and `node_modules/.bin`. pnpm links a
// dependency of a workspace member there only when `publicHoistPattern` names
// it, so the setting is a region `sync-config.mjs` renders from the manifests.

import { globSync, readFileSync } from "node:fs";
import { join } from "node:path";

/** The manifests of the tools, relative to the repository root. */
export const TOOLCHAIN_MANIFESTS = "toolchain/*/package.json";

/**
 * Each manifest's tools: name → the version it declares.
 *
 * @param {string} root the repository root
 * @returns {Map<string, Record<string, string>>} by manifest path, sorted
 */
export function toolchains(root) {
  return new Map(
    globSync(TOOLCHAIN_MANIFESTS, { cwd: root })
      .toSorted()
      .map((file) => [
        file,
        JSON.parse(readFileSync(join(root, file), "utf8")).devDependencies ??
          {},
      ]),
  );
}

/**
 * The region's lines: one exact name a line, sorted.
 *
 * @param {string} root the repository root
 * @returns {string[]}
 */
export function render(root) {
  const names = [...toolchains(root).values()].flatMap(Object.keys);

  if (names.length === 0) {
    throw new Error(`${TOOLCHAIN_MANIFESTS} declares no tool`);
  }

  return names.toSorted().map((name) => `  - "${name}"`);
}
