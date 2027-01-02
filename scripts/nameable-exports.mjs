// nameable-exports.mjs — can a library give each export of the packages a name
// of its own?
//
// `export const AppRouter = RouterProvider;` in a library that emits
// declarations makes TypeScript write the type of `AppRouter` into the library's
// `.d.ts`. It refuses, with TS4023 or TS2883, when that type shows one that the
// library cannot import from the packages it lists.
//
// The smoke test (`scripts/smoke-test-packages.sh`, Phase 7) hands the packages
// it installed to `unnameableExports`. `scripts/tests/nameable-exports.test.mjs`
// holds each line it reports.

import {
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, sep } from "node:path";

import ts from "typescript";

const SCOPE = "@real-router";
const CORE = `${SCOPE}/core`;

/** @type {ts.CompilerOptions} */
const OPTIONS = {
  strict: true,
  skipLibCheck: true,
  declaration: true,
  types: [],
  target: ts.ScriptTarget.ES2022,
  module: ts.ModuleKind.ESNext,
  moduleResolution: ts.ModuleResolutionKind.Bundler,
};

/**
 * A function under a new name is declared as `typeof v0`, which shows none of
 * its types. Through this helper, as through a library's own, it shows what it
 * takes and what it returns, or the type it guards.
 *
 * ⚠ A third form, for `asserts`, would take every function: it returns `void`.
 */
const WRAPPED = `
declare function wrapped<Value, Guarded extends Value>(of: (value: Value) => value is Guarded): (value: Value) => value is Guarded;
declare function wrapped<Given extends unknown[], Result>(of: (...given: Given) => Result): (...given: Given) => Result;`;

/** TS1362: the entry exports the name with `export type`, so it is no value. */
const EXPORTED_AS_TYPE = 1362;

/**
 * Programs of one file each, over declarations read once for all of them.
 *
 * @returns {(file: string, text: string) => {
 *   program: ts.Program,
 *   checker: ts.TypeChecker,
 *   source: ts.SourceFile,
 * }}
 */
function compiler() {
  const read = new Map();
  const host = ts.createCompilerHost(OPTIONS);
  const { getSourceFile } = host;

  return (file, text) => {
    writeFileSync(file, text);
    host.getSourceFile = (name, target) => {
      if (name === file) return ts.createSourceFile(name, text, target, true);
      if (!read.has(name)) read.set(name, getSourceFile(name, target));
      return read.get(name);
    };
    const program = ts.createProgram([file], OPTIONS, host);
    return {
      program,
      checker: program.getTypeChecker(),
      source: program.getSourceFile(file),
    };
  };
}

/**
 * Makes `dir` a library that lists the packages of `names` and links them from
 * `store`, which need not hold every one.
 *
 * @param {string} dir
 * @param {string} store
 * @param {Set<string>} names
 */
function makeLibrary(dir, store, names) {
  /** @type {Record<string, string>} */
  const dependencies = {};
  for (const name of names) {
    dependencies[name] = "*";
    const link = join(dir, "node_modules", name);
    mkdirSync(dirname(link), { recursive: true });
    symlinkSync(join(store, name), link);
  }
  writeFileSync(join(dir, "package.json"), JSON.stringify({ dependencies }));
}

/**
 * Asks TypeScript to declare each value export of `spec` under another name, in
 * the library at `dir`.
 *
 * @param {ReturnType<typeof compiler>} compile
 * @param {string} dir
 * @param {string} spec
 * @returns {{ checked: number, failures: string[] }}
 */
function checkEntry(compile, dir, spec) {
  const file = join(dir, "library.ts");
  const entry = compile(file, `import "${spec}";`);
  const [{ moduleSpecifier }] = entry.source.statements;
  const module = entry.checker.getSymbolAtLocation(moduleSpecifier);
  if (module === undefined) {
    return { checked: 0, failures: [`${spec}: no declarations`] };
  }

  const values = entry.checker.getExportsOfModule(module).flatMap((symbol) => {
    const { flags } =
      symbol.flags & ts.SymbolFlags.Alias
        ? entry.checker.getAliasedSymbol(symbol)
        : symbol;
    return flags & ts.SymbolFlags.Value
      ? [{ name: symbol.name, isFunction: flags & ts.SymbolFlags.Function }]
      : [];
  });
  const { program, checker, source } = compile(
    file,
    [
      `import type {} from "${CORE}";`,
      `import { ${values.map(({ name }, i) => `${name} as v${i}`).join(", ")} } from "${spec}";`,
      ...values.map(
        ({ isFunction }, i) =>
          `export const own${i} = ${isFunction ? `wrapped(v${i})` : `v${i}`};`,
      ),
      WRAPPED,
    ].join("\n"),
  );

  let checked = values.length;
  const failures = [];
  for (const { code, messageText, start } of [
    ...program.getSemanticDiagnostics(source),
    ...program.getDeclarationDiagnostics(source),
  ]) {
    const { name } =
      values[source.getLineAndCharacterOfPosition(start).line - 2];
    if (code === EXPORTED_AS_TYPE) {
      checked -= 1;
      continue;
    }
    const text = ts.flattenDiagnosticMessageText(messageText, " ");
    const shown = /(?:using name|reference to) '([^']+)'/u.exec(text)?.[1];
    failures.push(
      `${spec}: ${name} ${shown === undefined ? `— ${text}` : `shows ${shown}`} (TS${code})`,
    );
  }
  for (const [i, { name }] of values.entries()) {
    const [own] = source.statements[i + 2].declarationList.declarations;
    if (checker.getTypeAtLocation(own.name).flags & ts.TypeFlags.Any) {
      failures.push(`${spec}: ${name} is any`);
    }
  }
  return { checked, failures };
}

/**
 * The value exports of every `@real-router` package in `store` that a library
 * cannot give a name of its own. Each package is asked from a library that lists
 * it, core, its peers and the `@types` of each.
 *
 * ⚠ `store` lies under a second `node_modules`, as pnpm lays packages out. With
 * one alone, TypeScript names a package the library does not list, and the check
 * is blind to a type such a package owns.
 *
 * @param {string} store  the `node_modules` the packages are installed in
 * @param {string} libraries  an empty directory for the libraries
 * @returns {{ checked: number, failures: string[] }}
 */
export function unnameableExports(store, libraries) {
  const from = realpathSync(store);
  if (from.split(sep).filter((part) => part === "node_modules").length < 2) {
    throw new Error(`${store} lies under no second node_modules`);
  }
  const compile = compiler();
  const failures = [];
  let checked = 0;
  for (const name of readdirSync(join(from, SCOPE)).sort()) {
    const own = `${SCOPE}/${name}`;
    const { exports, peerDependencies = {} } = JSON.parse(
      readFileSync(join(from, own, "package.json"), "utf8"),
    );
    const dir = join(realpathSync(libraries), name);
    const listed = [own, CORE, ...Object.keys(peerDependencies)];
    makeLibrary(
      dir,
      from,
      new Set(listed.flatMap((entry) => [entry, `@types/${entry}`])),
    );
    for (const subpath of Object.keys(exports)) {
      const entry = checkEntry(compile, dir, own + subpath.slice(1));
      checked += entry.checked;
      failures.push(...entry.failures);
    }
  }
  return { checked, failures };
}
