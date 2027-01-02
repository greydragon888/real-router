// nameable-exports.test.mjs — the check behind the smoke test's Phase 7
// (`scripts/nameable-exports.mjs`).
//
// Run:  node --test scripts/tests/nameable-exports.test.mjs
//
// The packages here are declaration files this test writes, laid out as the
// smoke test lays the installed packages out. The check runs over all of them
// once. Every line it reports has a cell, and so has everything a library can
// name and it must not report.

import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";

import { unnameableExports } from "../nameable-exports.mjs";

/**
 * Each package: its declaration files by name, and its peers. `index` is the
 * root entry, `chunk` is a file no entry names, and any other is a subpath. An
 * entry whose text is `null` has no file.
 *
 * @type {Record<string, { files: Record<string, string | null>, peers?: string[] }>}
 */
const PACKAGES = {
  // `./sub` shows a type of a chunk, and the root is the entry that exports it.
  core: {
    files: {
      chunk: "export interface Router { a: string }",
      index: 'export type { Router } from "./chunk.js";',
      sub: 'import type { Router } from "./chunk.js";\nexport declare const current: Router;',
    },
  },
  named: {
    files: {
      index: `export interface Props { a: string }
        export declare const Provider: (props: Props) => void;`,
    },
  },
  unnamed: {
    files: {
      index: `interface Props { a: string }
        interface Result { b: string }
        export declare const Provider: (props: Props) => Result;
        export {};`,
    },
  },
  hook: {
    files: {
      chunk: `interface Options { a: string }
        interface State { b: string }
        interface Entry { c: string }
        export declare function useState(options: Options): State;
        export declare function isEntry(value: unknown): value is Entry;
        export {};`,
      index: 'export { useState, isEntry } from "./chunk.js";',
    },
  },
  owner: { files: { index: "export declare class Utils { #tree; }" } },
  borrower: {
    files: {
      index: `import type { Utils } from "@real-router/owner";
        export declare const utils: Utils;`,
    },
  },
  lender: {
    files: {
      index: `import type { Utils } from "@real-router/owner";
        export type { Utils } from "@real-router/owner";
        export declare const utils: Utils;`,
    },
  },
  peered: {
    files: {
      index: `import type { Utils } from "@real-router/owner";
        export declare const utils: Utils;`,
    },
    peers: ["@real-router/owner"],
  },
  typed: {
    files: {
      index: `import type { Element } from "framework";
        export declare const element: Element;`,
    },
    peers: ["framework"],
  },
  broken: {
    files: {
      gone: null,
      index: `import type { Lost } from "absent";
        declare const key: unique symbol;
        export declare const held: { key: typeof key };
        export declare const lost: Lost;
        export {};`,
    },
  },
};

const root = mkdtempSync(join(tmpdir(), "nameable-exports-"));
const store = join(root, "node_modules", ".store", "node_modules");
const libraries = join(root, "libraries");

after(() => {
  rmSync(root, { recursive: true, force: true });
});

mkdirSync(libraries, { recursive: true });
for (const [name, { files, peers = [] }] of Object.entries(PACKAGES)) {
  const dir = join(store, "@real-router", name);
  mkdirSync(dir, { recursive: true });
  const exports = {};
  for (const [file, text] of Object.entries(files)) {
    if (text !== null) writeFileSync(join(dir, `${file}.d.ts`), text);
    if (file !== "chunk") {
      exports[file === "index" ? "." : `./${file}`] = {
        types: `./${file}.d.ts`,
      };
    }
  }
  writeFileSync(
    join(dir, "package.json"),
    JSON.stringify({
      name: `@real-router/${name}`,
      exports,
      peerDependencies: Object.fromEntries(peers.map((peer) => [peer, "*"])),
    }),
  );
}

// A framework whose declarations are a package of their own, as React's are.
for (const [dir, file, text] of [
  ["framework", "index.js", ""],
  ["@types/framework", "index.d.ts", "export interface Element { a: string }"],
]) {
  mkdirSync(join(store, dir), { recursive: true });
  writeFileSync(join(store, dir, file), text);
}

const { checked, failures } = unnameableExports(store, libraries);

/** The lines the check reports of one package, without the package's name. */
const of = (name) =>
  failures
    .filter((line) => line.startsWith(`@real-router/${name}`))
    .map((line) => line.slice(`@real-router/${name}`.length));

test("an export whose types the entry exports is not reported", () => {
  assert.deepEqual(of("named"), []);
});

test("an export is reported once for each type no entry exports", () => {
  assert.deepEqual(of("unnamed"), [
    ": Provider shows Props (TS4023)",
    ": Provider shows Result (TS4023)",
  ]);
});

test("a function is reported for a type it takes, one it returns and one it guards", () => {
  assert.deepEqual(of("hook"), [
    ": useState shows Options (TS4023)",
    ": useState shows State (TS4023)",
    ": isEntry shows Entry (TS4023)",
  ]);
});

test("a type of a package the library does not list is reported, until the entry exports it", () => {
  assert.deepEqual(of("borrower"), [": utils shows Utils (TS2883)"]);
  assert.deepEqual(of("lender"), []);
});

test("a library lists the peers of the package it takes, and the `@types` of a peer", () => {
  assert.deepEqual(of("peered"), []);
  assert.deepEqual(of("typed"), []);
});

test("a subpath may show a type that the root of core exports", () => {
  assert.deepEqual(of("core"), []);
});

test("an entry without declarations, an export that is any and a refusal that names no type are reported", () => {
  assert.deepEqual(of("broken"), [
    "/gone: no declarations",
    ": held — The inferred type of 'own0' references an inaccessible 'unique symbol' type. A type annotation is necessary. (TS2527)",
    ": lost is any",
  ]);
});

test("the count holds the value exports of every entry, and no type", () => {
  // core/sub, named, unnamed, owner, borrower, lender, peered, typed: one each;
  // hook and broken: two each.
  assert.equal(checked, 12);
});

test("a store under one node_modules is refused", () => {
  assert.throws(
    () => unnameableExports(join(root, "node_modules"), libraries),
    /lies under no second node_modules/,
  );
});
