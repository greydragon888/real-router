#!/usr/bin/env node
// shared-coverage.mjs — the coverage gate of `shared/`.
//
// A shared dir is code of every package whose `src/` links it. Each of those
// consumers reports the dir's files in its own coverage, where no threshold
// reads them: its thresholds hold its own `src/**`. This gate sums the reports
// of a dir's consumers per source location and requires each statement,
// branch arm and function of each of the dir's files to be taken by at least
// one of them. Lines are not counted apart: istanbul counts a line covered
// when a statement on it is. The consumers come from the symlinks under
// `packages/*/src`.
//
// It is the `test` task of the `shared` workspace (`shared/turbo.json`), which
// depends on the `test` of every consumer: turbo runs each, or restores its
// `coverage/**` from the cache, before this reads them. Run alone, it reads
// whatever reports are on disk.
//
//   node scripts/shared-coverage.mjs
//
// Arguments are ignored: `pnpm test -- <args>` hands them to every `test` task.
// Only built-ins are imported, and the repository root is this file's parent
// directory, so a copy of the file in another tree reads that tree.

import { existsSync, readFileSync, readdirSync, readlinkSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const REPORT = join("coverage", "coverage-final.json");

/**
 * The consumers of each shared dir: the directory names under `packages/`
 * whose `src/` holds a symlink to `shared/<dir>`, sorted.
 *
 * @param {string} root
 * @returns {Map<string, string[]>} shared dir → consumers
 */
function consumersOf(root) {
  const shared = join(root, "shared");
  const consumers = new Map();

  for (const pkg of readdirSync(join(root, "packages")).sort()) {
    const src = join(root, "packages", pkg, "src");

    if (!existsSync(src)) continue;

    for (const entry of readdirSync(src, { withFileTypes: true })) {
      if (!entry.isSymbolicLink()) continue;

      const target = resolve(src, readlinkSync(join(src, entry.name)));

      if (dirname(target) !== shared) continue;

      const dir = basename(target);

      consumers.set(dir, [...(consumers.get(dir) ?? []), pkg]);
    }
  }

  return new Map([...consumers].sort(([a], [b]) => a.localeCompare(b)));
}

/**
 * The files of `shared/<dir>` a report holds, by their path from the
 * repository root. A report keys a file by the absolute path of the checkout
 * that wrote it, so the path is taken from its last `/shared/<dir>/`.
 *
 * @param {Record<string, object>} report
 * @param {string} dir
 * @returns {Map<string, object>}
 */
function filesOf(report, dir) {
  const marker = `/shared/${dir}/`;
  const files = new Map();

  for (const [path, data] of Object.entries(report)) {
    const at = path.replaceAll("\\", "/").lastIndexOf(marker);

    if (at !== -1) files.set(path.replaceAll("\\", "/").slice(at + 1), data);
  }

  return files;
}

const where = (loc) =>
  `${loc.start.line}:${loc.start.column}-${loc.end.line}:${loc.end.column}`;

/**
 * Adds a report's counts to `sum`, keyed by source location.
 *
 * @param {{ s: Map, f: Map, b: Map }} sum
 * @param {object} data one file of a report
 */
function add(sum, data) {
  for (const [id, loc] of Object.entries(data.statementMap)) {
    const key = where(loc);
    const entry = sum.s.get(key) ?? { line: loc.start.line, hits: 0 };

    entry.hits += data.s[id];
    sum.s.set(key, entry);
  }
  for (const [id, fn] of Object.entries(data.fnMap)) {
    const loc = fn.decl;
    const key = where(loc);
    const entry = sum.f.get(key) ?? {
      line: loc.start.line,
      name: fn.name,
      hits: 0,
    };

    entry.hits += data.f[id];
    sum.f.set(key, entry);
  }
  for (const [id, branch] of Object.entries(data.branchMap)) {
    const { loc } = branch;

    branch.locations.forEach((_, arm) => {
      const key = `${where(loc)}#${arm}`;
      const entry = sum.b.get(key) ?? {
        line: loc.start.line,
        type: branch.type,
        arm,
        arms: branch.locations.length,
        hits: 0,
      };

      entry.hits += data.b[id][arm];
      sum.b.set(key, entry);
    });
  }
}

/**
 * Runs the gate over the tree at `root`.
 *
 * @param {string} root
 * @returns {{ ok: boolean, lines: string[] }} the summary, or what fails
 */
function gate(root) {
  const consumers = consumersOf(root);
  const faults = [];
  const gaps = [];
  const counts = { s: 0, b: 0, f: 0 };
  const dirs = [];

  if (consumers.size === 0) {
    return {
      ok: false,
      lines: [
        "✖ shared/ coverage: no package's src/ links a shared/ dir, so no report measures it",
      ],
    };
  }

  for (const [dir, pkgs] of consumers) {
    const reports = [];

    for (const pkg of pkgs) {
      const file = join("packages", pkg, REPORT);
      let report;

      try {
        report = JSON.parse(readFileSync(join(root, file), "utf8"));
      } catch (error) {
        faults.push(
          error.code === "ENOENT"
            ? `  ${file}: no report — the gate runs as a turbo task after the \`test\` of every consumer (pnpm turbo run test --filter=@real-router/shared-sources)`
            : `  ${file}: not json — ${error.message}`,
        );
        continue;
      }

      const files = filesOf(report, dir);

      if (files.size === 0) {
        faults.push(
          `  packages/${pkg}: its report holds no file of shared/${dir} — its vitest.config.mts includes ../../shared/${dir}/**/*.ts under coverage.allowExternal`,
        );
        continue;
      }
      reports.push([pkg, files]);
    }

    const sums = new Map();

    for (const [pkg, files] of reports) {
      for (const [other, otherFiles] of reports) {
        for (const path of otherFiles.keys()) {
          if (!files.has(path)) {
            faults.push(
              `  packages/${pkg}: its report lacks ${path}, which packages/${other} reports`,
            );
          }
        }
      }
      for (const [path, data] of files) {
        if (!sums.has(path)) {
          sums.set(path, { s: new Map(), f: new Map(), b: new Map() });
        }
        add(sums.get(path), data);
      }
    }

    for (const [path, sum] of sums) {
      for (const { line, hits } of sum.s.values()) {
        if (hits === 0) gaps.push(`  ${path}:${line} statement`);
      }
      for (const { line, type, arm, arms, hits } of sum.b.values()) {
        if (hits === 0) {
          gaps.push(
            `  ${path}:${line} branch ${type}, arm ${arm + 1} of ${arms}`,
          );
        }
      }
      for (const { line, name, hits } of sum.f.values()) {
        if (hits === 0) gaps.push(`  ${path}:${line} function ${name}`);
      }
      counts.s += sum.s.size;
      counts.b += sum.b.size;
      counts.f += sum.f.size;
    }

    dirs.push(`shared/${dir} ${sums.size} files over ${pkgs.join(", ")}`);
  }

  if (faults.length > 0) {
    return {
      ok: false,
      lines: [
        "✖ shared/ coverage: the consumers' reports cannot be summed",
        ...faults,
      ],
    };
  }
  if (gaps.length > 0) {
    return {
      ok: false,
      lines: [
        "✖ shared/ coverage: what no consumer's tests reach",
        ...gaps,
        "Reach it through a consumer's public API, or delete it if nothing reaches it.",
      ],
    };
  }

  return {
    ok: true,
    lines: [
      `✓ shared/ coverage: ${dirs.join("; ")} — each of ${counts.s} statements, ${counts.b} branch arms and ${counts.f} functions taken`,
    ],
  };
}

const { ok, lines } = gate(
  resolve(dirname(fileURLToPath(import.meta.url)), ".."),
);

if (ok) {
  process.stdout.write(`${lines.join("\n")}\n`);
} else {
  process.stderr.write(`${lines.join("\n")}\n`);
  process.exitCode = 1;
}
