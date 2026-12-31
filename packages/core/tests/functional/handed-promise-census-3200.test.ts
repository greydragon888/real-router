import { execFileSync } from "node:child_process";
import { readFileSync, realpathSync } from "node:fs";
import path from "node:path";

import * as ts from "typescript";
import { describe, expect, it } from "vitest";

import {
  createRouter,
  errorCodes,
  getNavigator,
  RouterError,
} from "@real-router/core";
import {
  getLifecycleApi,
  getPluginApi,
  getRoutesApi,
} from "@real-router/core/api";
import { adoptThenable, reportUnawaited } from "@real-router/core/utils";

import {
  allowedLeft,
  allowedSettled,
  describeValue,
  leftBehind,
  linesLogger,
  policyCells,
  settledOf,
} from "../helpers/handedPromiseCells";
import { lateRejecting } from "../helpers/thenables";

import type { PolicyEnv, PolicyOutcome } from "../helpers/handedPromiseCells";
import type { Router } from "@real-router/core";

/**
 * Class D′ (#3195): a promise a router package hands to the application keeps
 * core's policy. Unawaited, an expected rejection is silent and an unexpected
 * one is one line of the router's logger; neither is left unhandled. An
 * awaiting caller gets the rejection (#3200).
 *
 * The places are DERIVED by the type checker — over every entry a package's
 * `exports` names, and over every `extendRouter` call, by symbol — and pinned
 * by equality. Each group of them takes a verdict: a battery that drives it,
 * or a named exception whose cell holds its reason. Core's places are driven
 * here (`DRIVERS`); a place outside core, by a call of the harness
 * `handedPromiseCells` in its own package's tests, which the census reads by
 * symbol and binds to the place it names (#3246). `BATTERIES` names the cells
 * of a place whose shape the harness does not take, and a cell pins its keys.
 * A declaration the census sets aside (`NOT_HANDED_OUT`, `BLIND`) has a cell
 * for its reason too, and a battery's cell counts only when its package's run
 * runs it.
 *
 * ⚠ The walk reads types, so what no type says is named rather than walked: a
 * result typed `any` or `unknown` (`BLIND`), and an export a library's ambient
 * module types — a Svelte component, whose script is read instead.
 */

const REPO_ROOT = path.resolve(__dirname, "../../../..");

/** How deep the walk follows what a result holds. */
const MAX_DEPTH = 4;

/** A library component type: its type argument is the props an application passes in. */
const COMPONENT_TYPE = /Component|^FC$|^VFC$|^SvelteComponent/u;

const PRIMITIVE =
  ts.TypeFlags.StringLike |
  ts.TypeFlags.NumberLike |
  ts.TypeFlags.BigIntLike |
  ts.TypeFlags.BooleanLike |
  ts.TypeFlags.EnumLike |
  ts.TypeFlags.ESSymbolLike |
  ts.TypeFlags.VoidLike |
  ts.TypeFlags.Null;

/** A type the checker answers through its constraint. */
const CONSTRAINED =
  ts.TypeFlags.TypeParameter |
  ts.TypeFlags.Index |
  ts.TypeFlags.IndexedAccess |
  ts.TypeFlags.Conditional |
  ts.TypeFlags.Substitution;

const OBJECTISH =
  ts.TypeFlags.Object |
  ts.TypeFlags.Intersection |
  ts.TypeFlags.Union |
  ts.TypeFlags.TypeParameter;

// ===========================================================================
// The tree
// ===========================================================================

/** The files `git ls-files` lists under `pathspecs`, repo-relative. */
function tracked(...pathspecs: readonly string[]): string[] {
  // The set is what is TRACKED, and asking git through PATH is how the other
  // tracked-file censuses here learn it.
  // eslint-disable-next-line sonarjs/no-os-command-from-path -- see the line above
  return execFileSync("git", ["ls-files", "-z", "--", ...pathspecs], {
    cwd: REPO_ROOT,
    encoding: "utf8",
  })
    .split("\0")
    .filter((line) => line !== "");
}

const realPaths = new Map<string, string>();

/** A file's path from the root, through any symlink: `shared/<dir>` by its own path. */
function repoPath(fileName: string): string {
  let real = realPaths.get(fileName);

  if (real === undefined) {
    try {
      real = realpathSync(fileName);
    } catch {
      // A fixture's file lives in memory only.
      real = fileName;
    }

    realPaths.set(fileName, real);
  }

  return path.relative(REPO_ROOT, real);
}

/** A package the census walks. */
interface Manifest {
  readonly name: string;
  readonly directory: string;
  /** The `@real-router/internal-source` file of every entry, absolute. */
  readonly entries: readonly string[];
  /** The specifier an application imports each entry by → its file, absolute. */
  readonly subpaths: ReadonlyMap<string, string>;
}

/** Every `@real-router/internal-source` value of an `exports` field, nested conditions included. */
function sourceEntriesOf(exports: unknown): string[] {
  if (exports === null || typeof exports !== "object") {
    return [];
  }

  return Object.entries(exports).flatMap(([key, value]) =>
    key === "@real-router/internal-source" && typeof value === "string"
      ? [value]
      : sourceEntriesOf(value),
  );
}

function manifestOf(file: string): Manifest {
  const directory = path.join(REPO_ROOT, path.dirname(file));
  const json = JSON.parse(readFileSync(path.join(REPO_ROOT, file), "utf8")) as {
    readonly name: string;
    readonly exports?: unknown;
  };

  const exported =
    json.exports !== null && typeof json.exports === "object"
      ? Object.entries(json.exports)
      : [];

  return {
    name: json.name,
    directory,
    entries: [...new Set(sourceEntriesOf(json.exports))].map((entry) =>
      path.join(directory, entry),
    ),
    subpaths: new Map(
      exported.flatMap(([subpath, value]) =>
        sourceEntriesOf(value).map(
          (entry) =>
            [
              subpath === "." ? json.name : `${json.name}/${subpath.slice(2)}`,
              path.join(directory, entry),
            ] as const,
        ),
      ),
    ),
  };
}

/** The options of a package's own `tsconfig.json`, for a program that emits nothing. */
function optionsOf(directory: string): ts.CompilerOptions {
  const parsed = ts.getParsedCommandLineOfConfigFile(
    path.join(directory, "tsconfig.json"),
    {},
    {
      ...ts.sys,
      onUnRecoverableConfigFileDiagnostic: (diagnostic) => {
        throw new Error(
          ts.flattenDiagnosticMessageText(diagnostic.messageText, "\n"),
        );
      },
    },
  );

  if (parsed === undefined) {
    throw new Error(`${directory}/tsconfig.json did not parse`);
  }

  const options = { ...parsed.options };

  delete options.tsBuildInfoFile;

  return { ...options, noEmit: true, incremental: false, composite: false };
}

/** Every file parsed once, for every program: most of each program is core and the libraries. */
const parsedFiles = new Map<string, ts.SourceFile>();

/** A compiler host that parses a file once, and serves `virtual` files from memory. */
function hostOf(
  options: ts.CompilerOptions,
  virtual: ReadonlyMap<string, string> = new Map(),
): ts.CompilerHost {
  const host = ts.createCompilerHost(options, true);
  const { fileExists, readFile } = host;
  const parse = host.getSourceFile.bind(host);

  host.fileExists = (file) => virtual.has(file) || fileExists(file);
  host.readFile = (file) => virtual.get(file) ?? readFile(file);
  host.realpath = (file) => (virtual.has(file) ? file : repoReal(file));
  host.getSourceFile = (fileName, settings, onError, shouldCreate) => {
    const text = virtual.get(fileName);

    if (text !== undefined) {
      return ts.createSourceFile(fileName, text, settings, true);
    }

    const key = `${fileName}\0${
      typeof settings === "object"
        ? `${String(settings.languageVersion)}/${String(settings.impliedNodeFormat)}`
        : String(settings)
    }`;
    let source = parsedFiles.get(key);

    if (source === undefined) {
      source = parse(fileName, settings, onError, shouldCreate);

      if (source !== undefined) {
        parsedFiles.set(key, source);
      }
    }

    return source;
  };

  return host;
}

/** The real path of a file on disk, absolute. */
const repoReal = (file: string): string => path.join(REPO_ROOT, repoPath(file));

// ===========================================================================
// The walk over the entries
// ===========================================================================

/** What the walks found, merged over every program. */
interface Census {
  /** `file#symbol` of a declaration that hands out a promise → `file:line`. */
  readonly places: Map<string, string>;
  /** `file#symbol` of a declaration whose promise comes only through a library's type. */
  readonly libAlias: Set<string>;
  /** `file#symbol` of a result, a field or an argument the checker types `any` or `unknown`. */
  readonly blind: Set<string>;
  /** `entry#export` of an export typed by a library's ambient module → the module it names. */
  readonly ambient: Map<string, string>;
  /** Each repo file a program read, by its own path. */
  readonly read: Set<string>;
  /** The declaration behind each key of `places` and `blind`, with the program that found it first. */
  readonly found: Map<string, Found>;
}

/** A declaration the walk keyed, and the program whose checker reads it. */
interface Found {
  readonly node: ts.Node;
  readonly program: ts.Program;
}

const emptyCensus = (): Census => ({
  places: new Map(),
  libAlias: new Set(),
  blind: new Set(),
  ambient: new Map(),
  read: new Set(),
  found: new Map(),
});

/** One program's walk. */
interface Walk {
  readonly program: ts.Program;
  readonly checker: ts.TypeChecker;
  readonly census: Census;
  /** An object type walked as a result → the least depth it was walked at. */
  readonly results: Map<ts.Symbol | ts.Type, number>;
  /** A type walked as a parameter → the least depth it was walked at. */
  readonly parameters: Map<ts.Symbol | ts.Type, number>;
  /** The parameters of every signature walked, for after the results. */
  readonly queue: ts.Type[];
  /**
   * The names of the object types walked as results. Core's `Router` class and
   * the `Router` interface a guard factory receives are two symbols of one
   * object, so a parameter of such a type is the router's, not a bag of the
   * application's callbacks.
   */
  readonly handedOut: Set<string>;
}

interface Promised {
  /** The promise comes only through a type a library declares. */
  readonly alias: boolean;
}

const isLibraryFile = (fileName: string): boolean =>
  fileName.includes("/node_modules/") || !fileName.startsWith(REPO_ROOT);

const isLibraryNode = (node: ts.Node | undefined): boolean =>
  node === undefined || isLibraryFile(node.getSourceFile().fileName);

function isLibrarySymbol(symbol: ts.Symbol | undefined): boolean {
  const declarations = symbol?.declarations ?? [];

  return (
    declarations.length > 0 && declarations.every((node) => isLibraryNode(node))
  );
}

const declarationOf = (symbol: ts.Symbol): ts.Declaration | undefined =>
  symbol.valueDeclaration ?? symbol.declarations?.[0];

const isObjectish = (type: ts.Type): boolean => (type.flags & OBJECTISH) !== 0;

function isBlind(type: ts.Type): boolean {
  if ((type.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown)) !== 0) {
    return true;
  }

  return type.isUnion() && type.types.some((member) => isBlind(member));
}

/** Whether `type` is a promise, a `PromiseLike` or a thenable, and how it comes. */
function promiseOf(
  walk: Walk,
  type: ts.Type,
  seen = new Set<ts.Type>(),
  alias = false,
): Promised | undefined {
  if (
    seen.has(type) ||
    (type.flags &
      (ts.TypeFlags.Any |
        ts.TypeFlags.Unknown |
        ts.TypeFlags.Never |
        PRIMITIVE)) !==
      0
  ) {
    return undefined;
  }

  seen.add(type);

  const viaLibrary =
    alias ||
    (type.aliasSymbol !== undefined && isLibrarySymbol(type.aliasSymbol));

  if (type.isUnionOrIntersection()) {
    return type.types
      .map((member) => promiseOf(walk, member, seen, viaLibrary))
      .find((promised) => promised !== undefined);
  }

  if ((type.flags & CONSTRAINED) !== 0) {
    const constraint = walk.checker.getBaseConstraintOfType(type);

    return constraint === undefined || constraint === type
      ? undefined
      : promiseOf(walk, constraint, seen, viaLibrary);
  }

  const name = type.getSymbol()?.getName();
  const then = walk.checker.getPropertyOfType(type, "then");
  const thenable =
    then !== undefined &&
    walk.checker.getTypeOfSymbol(then).getCallSignatures().length > 0;

  return name === "Promise" || name === "PromiseLike" || thenable
    ? { alias: viaLibrary }
    : undefined;
}

const isReference = (type: ts.Type): type is ts.TypeReference =>
  (type.flags & ts.TypeFlags.Object) !== 0 &&
  ((type as ts.ObjectType).objectFlags & ts.ObjectFlags.Reference) !== 0;

/** An array, a tuple or a library's generic type: a container of what its type arguments name. */
function isContainer(walk: Walk, type: ts.Type): boolean {
  const symbol = type.getSymbol();

  return (
    walk.checker.isArrayType(type) ||
    walk.checker.isTupleType(type) ||
    (isLibrarySymbol(symbol) && !COMPONENT_TYPE.test(symbol?.getName() ?? ""))
  );
}

const typeArgumentsOf = (walk: Walk, type: ts.Type): readonly ts.Type[] =>
  isReference(type) ? walk.checker.getTypeArguments(type) : [];

/**
 * RULE "container": a promise one level down — in an index signature, as an
 * element of an array or a tuple, as a type argument of a library's generic.
 */
function containedPromise(walk: Walk, type: ts.Type): Promised | undefined {
  if (type.isUnionOrIntersection()) {
    return type.types
      .map((member) => containedPromise(walk, member))
      .find((promised) => promised !== undefined);
  }

  if ((type.flags & ts.TypeFlags.Object) === 0) {
    return undefined;
  }

  const held = [
    ...walk.checker.getIndexInfosOfType(type).map((info) => info.type),
    ...(isContainer(walk, type) ? typeArgumentsOf(walk, type) : []),
  ];

  return held
    .map((member) => promiseOf(walk, member))
    .find((promised) => promised !== undefined);
}

/** The signatures of `type`, through constraints and union members. */
function signaturesOf(
  walk: Walk,
  type: ts.Type,
  kind: ts.SignatureKind = ts.SignatureKind.Call,
  seen = new Set<ts.Type>(),
): readonly ts.Signature[] {
  if (seen.has(type)) {
    return [];
  }

  seen.add(type);

  if ((type.flags & CONSTRAINED) !== 0) {
    const constraint = walk.checker.getBaseConstraintOfType(type);

    return constraint === undefined || constraint === type
      ? []
      : signaturesOf(walk, constraint, kind, seen);
  }

  // A union is split BEFORE its signatures are read: a union of function types
  // otherwise answers one merged signature whose result is the union.
  if (type.isUnion()) {
    return type.types.flatMap((member) =>
      signaturesOf(walk, member, kind, seen),
    );
  }

  return walk.checker.getSignaturesOfType(type, kind);
}

const returnsPromise = (walk: Walk, signature: ts.Signature): boolean =>
  promiseOf(walk, walk.checker.getReturnTypeOfSignature(signature)) !==
  undefined;

/** The text a name gives: `[Symbol.asyncIterator]` for a computed one. */
function nameText(name: ts.DeclarationName | undefined): string {
  if (name === undefined) {
    return "?";
  }

  if (ts.isComputedPropertyName(name)) {
    return `[${name.expression.getText()}]`;
  }

  return ts.isIdentifier(name) ||
    ts.isPrivateIdentifier(name) ||
    ts.isStringLiteral(name) ||
    ts.isNumericLiteral(name)
    ? name.text
    : name.getText();
}

/** The type a member belongs to, by name. */
function ownerOf(node: ts.Node): string | undefined {
  const parent = node.parent as ts.Node | undefined;

  if (parent === undefined) {
    return undefined;
  }

  if (
    (ts.isClassLike(parent) || ts.isInterfaceDeclaration(parent)) &&
    parent.name !== undefined
  ) {
    return parent.name.text;
  }

  if (ts.isTypeLiteralNode(parent)) {
    return ts.isTypeAliasDeclaration(parent.parent)
      ? parent.parent.name.text
      : "{…}";
  }

  return ts.isObjectLiteralExpression(parent) ? "{…}" : undefined;
}

/** The nearest ancestor of `node` that declares a name. */
function namedAncestor(node: ts.Node): ts.Node | undefined {
  for (
    let current = node.parent as ts.Node | undefined;
    current !== undefined && !ts.isSourceFile(current);
    current = current.parent as ts.Node | undefined
  ) {
    if ((current as ts.NamedDeclaration).name !== undefined) {
      return current;
    }
  }

  return undefined;
}

/** `Owner.member`, `function`, or `holder arg parameter` for an argument. */
function symbolOf(node: ts.Node): string {
  const name = nameText((node as ts.NamedDeclaration).name);

  if (ts.isParameter(node)) {
    const holder = namedAncestor(node);

    return `${holder === undefined ? "?" : symbolOf(holder)} arg ${name}`;
  }

  const owner = ownerOf(node);

  return owner === undefined ? name : `${owner}.${name}`;
}

const keyOf = (node: ts.Node, suffix = ""): string =>
  `${repoPath(node.getSourceFile().fileName)}#${symbolOf(node)}${suffix}`;

function lineOf(node: ts.Node): string {
  const source = node.getSourceFile();
  const { line } = source.getLineAndCharacterOfPosition(node.getStart(source));

  return `${repoPath(source.fileName)}:${String(line + 1)}`;
}

/** A promise the walk found, by how it comes. */
const OWN: Promised = { alias: false };

/** Keeps the declaration behind `key`, as the first program to find it saw it. */
function keep(walk: Walk, key: string, node: ts.Node): void {
  if (!walk.census.found.has(key)) {
    walk.census.found.set(key, { node, program: walk.program });
  }
}

function record(
  walk: Walk,
  key: string,
  node: ts.Node,
  promised: Promised,
): void {
  if (promised.alias) {
    walk.census.libAlias.add(key);
  } else if (!walk.census.places.has(key)) {
    walk.census.places.set(key, lineOf(node));
    keep(walk, key, node);
  }
}

/** Names `key` among what the checker types `any` or `unknown`. */
function markBlind(walk: Walk, key: string, node: ts.Node): void {
  walk.census.blind.add(key);
  keep(walk, key, node);
}

/** The declaration that holds a signature: the property its function type is the type of. */
function holderOf(signature: ts.Signature): ts.Node | undefined {
  const declaration: ts.Node | undefined = signature.getDeclaration();
  const parent: ts.Node | undefined = declaration?.parent;

  return parent !== undefined &&
    (ts.isPropertySignature(parent) ||
      ts.isPropertyDeclaration(parent) ||
      ts.isTypeAliasDeclaration(parent))
    ? parent
    : declaration;
}

/**
 * A signature a library declares, whose own result names a promise — React's
 * `FunctionComponent` admits an async component.
 */
function isLibraryPromiseSignature(signature: ts.Signature): boolean {
  const own = signature.getDeclaration() as ts.SignatureDeclaration | undefined;

  return (
    own !== undefined &&
    isLibraryNode(own) &&
    /Promise|then/u.test(own.type?.getText() ?? "")
  );
}

function walkSignatures(
  walk: Walk,
  signatures: readonly ts.Signature[],
  depth: number,
  holder: ts.Node | undefined,
  suffix: string,
): void {
  for (const signature of signatures) {
    const declaration = holder ?? holderOf(signature);

    if (declaration !== undefined && !isLibraryNode(declaration)) {
      walkResult(walk, signature, declaration, depth, suffix);
    }
  }
}

function walkResult(
  walk: Walk,
  signature: ts.Signature,
  declaration: ts.Node,
  depth: number,
  suffix: string,
): void {
  const result = walk.checker.getReturnTypeOfSignature(signature);
  const promised = promiseOf(walk, result) ?? containedPromise(walk, result);
  const key = keyOf(declaration, suffix);

  if (promised !== undefined) {
    record(walk, key, declaration, {
      alias: promised.alias || isLibraryPromiseSignature(signature),
    });
  }

  if (isBlind(result)) {
    markBlind(walk, key, declaration);
  }

  for (const parameter of signature.getParameters()) {
    const declared = declarationOf(parameter);

    walk.queue.push(
      declared === undefined
        ? walk.checker.getTypeOfSymbol(parameter)
        : walk.checker.getTypeOfSymbolAtLocation(parameter, declared),
    );
  }

  if (promised !== undefined) {
    return;
  }

  walkProtocol(walk, result, declaration, suffix);

  // RULE "returned function": a result that is a function — Solid's
  // `Accessor<Promise<T>>` — hands out what that function returns.
  if (depth < MAX_DEPTH) {
    walkSignatures(
      walk,
      signaturesOf(walk, result),
      depth + 1,
      declaration,
      `${suffix}()`,
    );
  }

  if (isObjectish(result)) {
    walkObject(walk, result, depth + 1);
  }
}

/** `[Symbol.asyncDispose]` for the checker's `__@asyncDispose@123`. */
const memberName = (property: ts.Symbol): string =>
  property.getName().replace(/^__@(\w+)@\d+$/u, "[Symbol.$1]");

/**
 * RULE "library protocol": a library's object a router function returns — an
 * async generator's `AsyncIterableIterator`, a `ReadableStream` — hands out
 * what its own methods return.
 */
function walkProtocol(
  walk: Walk,
  result: ts.Type,
  declaration: ts.Node,
  suffix: string,
): void {
  for (const member of result.isUnion() ? result.types : [result]) {
    const symbol = member.getSymbol();

    if (
      (member.flags & ts.TypeFlags.Object) === 0 ||
      symbol === undefined ||
      !isLibrarySymbol(symbol) ||
      COMPONENT_TYPE.test(symbol.getName()) ||
      promiseOf(walk, member) !== undefined
    ) {
      continue;
    }

    for (const property of walk.checker.getPropertiesOfType(member)) {
      const declared = declarationOf(property);
      const type =
        declared === undefined
          ? undefined
          : walk.checker.getTypeOfSymbolAtLocation(property, declared);

      if (
        type?.getCallSignatures().some((each) => returnsPromise(walk, each)) ===
        true
      ) {
        record(
          walk,
          keyOf(
            declaration,
            `${suffix} → ${symbol.getName()}.${memberName(property)}`,
          ),
          declaration,
          OWN,
        );
      }
    }
  }
}

function isHidden(declaration: ts.Declaration): boolean {
  const name = (declaration as ts.NamedDeclaration).name;

  return (
    (ts.getCombinedModifierFlags(declaration) &
      (ts.ModifierFlags.Private | ts.ModifierFlags.Protected)) !==
      0 ||
    (name !== undefined && ts.isPrivateIdentifier(name))
  );
}

/** Whether a walk of `key` at `depth` adds nothing to one already made. */
function walked(
  seen: Map<ts.Symbol | ts.Type, number>,
  key: ts.Symbol | ts.Type,
  depth: number,
): boolean {
  const least = seen.get(key);

  if (least !== undefined && least <= depth) {
    return true;
  }

  seen.set(key, depth);

  return false;
}

function walkObject(walk: Walk, type: ts.Type, depth: number): void {
  if (depth > MAX_DEPTH) {
    return;
  }

  if (type.isUnion()) {
    for (const member of type.types) {
      walkObject(walk, member, depth);
    }

    return;
  }

  if ((type.flags & (ts.TypeFlags.Object | ts.TypeFlags.Intersection)) === 0) {
    return;
  }

  if (isReference(type) && isContainer(walk, type)) {
    walkHeld(walk, typeArgumentsOf(walk, type), depth);

    return;
  }

  const symbol = type.getSymbol();

  if (isLibrarySymbol(symbol)) {
    return;
  }

  walkHeld(
    walk,
    walk.checker.getIndexInfosOfType(type).map((info) => info.type),
    depth,
  );

  if (symbol !== undefined) {
    walk.handedOut.add(symbol.getName());
  }

  // Keyed by SYMBOL: every instantiation of a generic is a new type object,
  // and the members' declarations are what a place is.
  if (walked(walk.results, symbol ?? type, depth)) {
    return;
  }

  for (const property of walk.checker.getPropertiesOfType(type)) {
    walkMember(walk, property, symbol, depth);
  }
}

/** The objects a container holds, one level down: a promise among them is the container's. */
function walkHeld(walk: Walk, held: readonly ts.Type[], depth: number): void {
  for (const type of held) {
    if (isObjectish(type) && promiseOf(walk, type) === undefined) {
      walkObject(walk, type, depth + 1);
    }
  }
}

function walkMember(
  walk: Walk,
  property: ts.Symbol,
  owner: ts.Symbol | undefined,
  depth: number,
): void {
  const name = property.getName();
  const declaration = declarationOf(property);

  if (
    name.startsWith("__#") ||
    name === "prototype" ||
    declaration === undefined
  ) {
    return;
  }

  if (isLibraryNode(declaration)) {
    walkInherited(walk, property, owner);

    return;
  }

  if (isHidden(declaration)) {
    return;
  }

  const type = walk.checker.getTypeOfSymbolAtLocation(property, declaration);
  const signatures = signaturesOf(walk, type);

  if (signatures.length > 0) {
    walkSignatures(walk, signatures, depth, declaration, "");

    return;
  }

  const promised = promiseOf(walk, type) ?? containedPromise(walk, type);

  if (promised !== undefined) {
    record(walk, keyOf(declaration), declaration, promised);

    return;
  }

  if (isBlind(type)) {
    markBlind(walk, keyOf(declaration), declaration);
  }

  if (isObjectish(type)) {
    walkObject(walk, type, depth + 1);
  }
}

/**
 * RULE "inherited library member": a member our type inherits from a library
 * interface and therefore implements — `RequestScope extends AsyncDisposable`
 * hands out `[Symbol.asyncDispose]`.
 */
function walkInherited(
  walk: Walk,
  property: ts.Symbol,
  owner: ts.Symbol | undefined,
): void {
  const ownDeclaration = owner?.declarations?.[0];

  if (
    owner === undefined ||
    ownDeclaration === undefined ||
    isLibraryNode(ownDeclaration)
  ) {
    return;
  }

  const type = walk.checker.getTypeOfSymbolAtLocation(property, ownDeclaration);

  if (signaturesOf(walk, type).some((each) => returnsPromise(walk, each))) {
    record(
      walk,
      `${repoPath(ownDeclaration.getSourceFile().fileName)}#${owner.getName()}.${memberName(property)}`,
      ownDeclaration,
      OWN,
    );
  }
}

/**
 * A parameter of a function the router hands out: a callback the router calls,
 * or a bag of them. What the router passes such a callback is handed to the
 * application.
 */
function walkParameter(walk: Walk, type: ts.Type, depth: number): void {
  if (
    depth > 3 ||
    walked(walk.parameters, type.getSymbol() ?? type.aliasSymbol ?? type, depth)
  ) {
    return;
  }

  if (isListType(walk, type)) {
    for (const element of typeArgumentsOf(walk, type)) {
      walkParameter(walk, element, depth);
    }

    return;
  }

  if (type.isUnion()) {
    for (const member of type.types.filter((each) => isListType(walk, each))) {
      walkParameter(walk, member, depth);
    }
  }

  if (!isLibrarySymbol(type.getSymbol())) {
    for (const info of walk.checker.getIndexInfosOfType(type)) {
      walkParameter(walk, info.type, depth + 1);
    }
  }

  const signatures = signaturesOf(walk, type);

  for (const signature of signatures) {
    walkCallback(walk, signature, depth);
  }

  if (signatures.length === 0 && isBagOfCallbacks(walk, type)) {
    walkBag(walk, type, depth);
  }
}

const isListType = (walk: Walk, type: ts.Type): boolean =>
  walk.checker.isArrayType(type) || walk.checker.isTupleType(type);

/** An object of the application's: not a library's, and not one the router hands out. */
function isBagOfCallbacks(walk: Walk, type: ts.Type): boolean {
  const symbol = type.getSymbol() ?? type.aliasSymbol;

  return (
    isObjectish(type) &&
    !isLibrarySymbol(symbol) &&
    (symbol === undefined || !walk.handedOut.has(symbol.getName()))
  );
}

/** The members of a bag of callbacks the application passes in. */
function walkBag(walk: Walk, type: ts.Type, depth: number): void {
  for (const property of walk.checker.getPropertiesOfType(type)) {
    const declared = declarationOf(property);

    if (declared !== undefined && !isLibraryNode(declared)) {
      walkParameter(
        walk,
        walk.checker.getTypeOfSymbolAtLocation(property, declared),
        depth + 1,
      );
    }
  }
}

function walkCallback(
  walk: Walk,
  signature: ts.Signature,
  depth: number,
): void {
  const result = walk.checker.getReturnTypeOfSignature(signature);

  // The object a callback returns, whose methods the router calls — a `Plugin`
  // from a `PluginFactory`: what those methods are passed is handed out too.
  if (
    isObjectish(result) &&
    signaturesOf(walk, result).length === 0 &&
    promiseOf(walk, result) === undefined
  ) {
    walkParameter(walk, result, depth + 1);
  }

  for (const parameter of signature.getParameters()) {
    walkArgument(walk, parameter);
  }
}

/** What the router passes a callback of the application's. */
function walkArgument(walk: Walk, parameter: ts.Symbol): void {
  const declaration = declarationOf(parameter);

  if (declaration === undefined || isLibraryNode(declaration)) {
    return;
  }

  const type = walk.checker.getTypeOfSymbolAtLocation(parameter, declaration);

  if (isBlind(type)) {
    markBlind(walk, keyOf(declaration), declaration);
  }

  const promised = promiseOf(walk, type) ?? containedPromise(walk, type);

  if (promised !== undefined) {
    record(walk, keyOf(declaration), declaration, promised);

    return;
  }

  const signatures = signaturesOf(walk, type);

  for (const signature of signatures) {
    const holder = holderOf(signature) ?? declaration;

    if (returnsPromise(walk, signature)) {
      record(walk, keyOf(holder), holder, OWN);
    }
  }

  if (
    isObjectish(type) &&
    signatures.length === 0 &&
    !isLibrarySymbol(type.getSymbol())
  ) {
    walkArgumentFields(walk, type);
  }
}

/** The fields of an object the router passes a callback: a promise, or a method returning one. */
function walkArgumentFields(walk: Walk, type: ts.Type): void {
  for (const property of walk.checker.getPropertiesOfType(type)) {
    const declared = declarationOf(property);

    if (declared === undefined || isLibraryNode(declared)) {
      continue;
    }

    const field = walk.checker.getTypeOfSymbolAtLocation(property, declared);
    const promised =
      promiseOf(walk, field) ??
      containedPromise(walk, field) ??
      (signaturesOf(walk, field).some((each) => returnsPromise(walk, each))
        ? OWN
        : undefined);

    if (promised !== undefined) {
      record(walk, keyOf(declared), declared, promised);
    }
  }
}

/** The module specifier an exported name comes from, or `""`. */
function moduleOfExport(exported: ts.Symbol): string {
  const declaration = exported.declarations?.[0];
  const statement: ts.Node | undefined = declaration?.parent.parent;

  return statement !== undefined &&
    ts.isExportDeclaration(statement) &&
    statement.moduleSpecifier !== undefined &&
    ts.isStringLiteral(statement.moduleSpecifier)
    ? statement.moduleSpecifier.text
    : "";
}

function walkExport(walk: Walk, exported: ts.Symbol, entry: string): void {
  const target =
    (exported.flags & ts.SymbolFlags.Alias) === 0
      ? exported
      : walk.checker.getAliasedSymbol(exported);
  const declaration = declarationOf(target);
  const module = moduleOfExport(exported);

  // A file of the package that the checker types from a library's ambient
  // module — `declare module "*.svelte"` — or not at all: its own code is
  // read where the census says so, not walked.
  if (module.startsWith(".") && isLibraryNode(declaration)) {
    walk.census.ambient.set(`${repoPath(entry)}#${exported.getName()}`, module);

    return;
  }

  if (
    declaration === undefined ||
    (target.flags & ts.SymbolFlags.Value) === 0
  ) {
    return;
  }

  const type = walk.checker.getTypeOfSymbolAtLocation(target, declaration);

  if ((type.flags & ts.TypeFlags.Any) !== 0) {
    markBlind(walk, keyOf(declaration), declaration);

    return;
  }

  const calls = signaturesOf(walk, type);
  const constructs = signaturesOf(walk, type, ts.SignatureKind.Construct);

  walkSignatures(walk, calls, 0, declaration, "");

  for (const signature of constructs) {
    for (const parameter of signature.getParameters()) {
      walk.queue.push(walk.checker.getTypeOfSymbol(parameter));
    }
  }

  if (constructs.length > 0) {
    walkObject(walk, walk.checker.getDeclaredTypeOfSymbol(target), 1);
  }

  if (isObjectish(type)) {
    walkObject(walk, type, calls.length > 0 || constructs.length > 0 ? 1 : 0);
  }
}

/** Walks every export of `entries` in `program`, into `census`. */
function walkProgram(
  program: ts.Program,
  entries: readonly string[],
  census: Census,
): void {
  const walk: Walk = {
    program,
    checker: program.getTypeChecker(),
    census,
    results: new Map(),
    parameters: new Map(),
    queue: [],
    handedOut: new Set(),
  };

  for (const source of program.getSourceFiles()) {
    if (!isLibraryFile(source.fileName)) {
      census.read.add(repoPath(source.fileName));
    }
  }

  for (const entry of entries) {
    const source = program.getSourceFile(entry);
    const module =
      source === undefined
        ? undefined
        : walk.checker.getSymbolAtLocation(source);

    if (module === undefined) {
      throw new Error(`${entry} has no module symbol in its program`);
    }

    for (const exported of walk.checker.getExportsOfModule(module)) {
      walkExport(walk, exported, entry);
    }
  }

  // Parameters are walked after every result, so a type the router hands OUT
  // is known before a parameter of that type is taken for a bag of callbacks.
  for (const type of walk.queue) {
    walkParameter(walk, type, 0);
  }
}

// ===========================================================================
// The calls of a member, by symbol
// ===========================================================================

/** Every node under `root`, depth first. */
function nodesOf(root: ts.Node): ts.Node[] {
  const nodes: ts.Node[] = [];
  const visit = (node: ts.Node): void => {
    nodes.push(node);
    ts.forEachChild(node, visit);
  };

  visit(root);

  return nodes;
}

const byText = (left: string, right: string): number =>
  left.localeCompare(right);

/** What parentheses, a cast or `!` around an expression leave of it. */
const unwrap = (node: ts.Expression): ts.Expression =>
  ts.isParenthesizedExpression(node) ||
  ts.isAsExpression(node) ||
  ts.isSatisfiesExpression(node) ||
  ts.isNonNullExpression(node) ||
  ts.isTypeAssertionExpression(node)
    ? unwrap(node.expression)
    : node;

/** The declaration of `owner.member` in the interface `owner` of `file`. */
function memberOf(
  program: ts.Program,
  file: string,
  owner: string,
  member: string,
): ts.Node {
  const found = program
    .getSourceFile(path.join(REPO_ROOT, file))
    ?.statements.filter(
      (statement): statement is ts.InterfaceDeclaration =>
        ts.isInterfaceDeclaration(statement) && statement.name.text === owner,
    )
    .flatMap((statement) => statement.members)
    .find((node) => nameText(node.name) === member);

  if (found === undefined) {
    throw new Error(`${file} declares no ${owner}.${member}`);
  }

  return found;
}

/** The node that names what an expression reads: `b` of `a.b` and of `a["b"]`. */
function nameOf(target: ts.Expression): ts.Node {
  if (ts.isPropertyAccessExpression(target)) {
    return target.name;
  }

  return ts.isElementAccessExpression(target)
    ? target.argumentExpression
    : target;
}

/** Whether `expression` reads the member `anchor` declares — directly, or through a local that holds it. */
function readsMember(
  checker: ts.TypeChecker,
  expression: ts.Expression,
  anchor: ts.Node,
  hops = 0,
): boolean {
  const symbol = checker.getSymbolAtLocation(nameOf(unwrap(expression)));

  if (symbol === undefined) {
    return false;
  }

  const resolved =
    (symbol.flags & ts.SymbolFlags.Alias) === 0
      ? symbol
      : checker.getAliasedSymbol(symbol);
  const declarations: readonly ts.Node[] = resolved.declarations ?? [];

  return (
    declarations.includes(anchor) ||
    (hops < 2 &&
      declarations.some((declaration) =>
        holdsMember(checker, declaration, anchor, hops + 1),
      ))
  );
}

/** Whether a local's declaration takes the member `anchor` declares. */
function holdsMember(
  checker: ts.TypeChecker,
  declaration: ts.Node,
  anchor: ts.Node,
  hops: number,
): boolean {
  if (ts.isVariableDeclaration(declaration)) {
    return (
      declaration.initializer !== undefined &&
      ts.isIdentifier(declaration.name) &&
      readsMember(checker, declaration.initializer, anchor, hops)
    );
  }

  if (!ts.isBindingElement(declaration)) {
    return false;
  }

  const property = declaration.propertyName ?? declaration.name;
  const member =
    ts.isIdentifier(property) || ts.isStringLiteral(property)
      ? checker.getPropertyOfType(
          checker.getTypeAtLocation(declaration.parent),
          property.text,
        )
      : undefined;
  const declared: readonly ts.Node[] = member?.declarations ?? [];

  return declared.includes(anchor);
}

/** A call, with the program whose checker resolved it. */
interface Call {
  readonly call: ts.CallExpression;
  readonly checker: ts.TypeChecker;
  readonly program: ts.Program;
}

/** Every call in the repo files of `programs` that calls the member `anchor` declares. */
function callsOf(
  programs: readonly ts.Program[],
  anchorOf: (program: ts.Program) => ts.Node,
): Call[] {
  const seen = new Set<string>();
  const calls: Call[] = [];

  for (const program of programs) {
    const checker = program.getTypeChecker();
    const anchor = anchorOf(program);

    for (const source of program.getSourceFiles()) {
      const file = repoPath(source.fileName);

      if (isLibraryFile(source.fileName) || seen.has(file)) {
        continue;
      }

      seen.add(file);

      for (const node of nodesOf(source)) {
        if (
          ts.isCallExpression(node) &&
          readsMember(checker, node.expression, anchor)
        ) {
          calls.push({ call: node, checker, program });
        }
      }
    }
  }

  return calls;
}

/** A key an `extendRouter` call hands the router, whose function returns a promise. */
interface Extension {
  /** `file › key` of the call's argument. */
  readonly key: string;
  /** `file#symbol` of each declaration of the key on core's `Router`. */
  readonly declared: readonly string[];
}

/** The symbol `entry` of `program` exports as `name`, through an alias. */
function exportOf(
  program: ts.Program,
  checker: ts.TypeChecker,
  entry: string,
  name: string,
): ts.Symbol {
  const source = program.getSourceFile(path.join(REPO_ROOT, entry));
  const module =
    source === undefined ? undefined : checker.getSymbolAtLocation(source);
  const exported = module
    ? checker.getExportsOfModule(module).find((each) => each.getName() === name)
    : undefined;

  if (exported === undefined) {
    throw new Error(`${entry} exports no ${name}`);
  }

  return (exported.flags & ts.SymbolFlags.Alias) === 0
    ? exported
    : checker.getAliasedSymbol(exported);
}

/** The declarations of `name` on core's `Router`, class and interface, in `checker`'s program. */
function routerMembers(
  program: ts.Program,
  checker: ts.TypeChecker,
  name: string,
): string[] {
  return ["packages/core/src/index.ts", "packages/core/src/types/index.ts"]
    .flatMap((entry) => {
      const router = exportOf(program, checker, entry, "Router");

      return (
        checker
          .getPropertyOfType(checker.getDeclaredTypeOfSymbol(router), name)
          ?.declarations?.filter((node) => !isLibraryNode(node))
          .map((node) => keyOf(node)) ?? []
      );
    })
    .toSorted(byText);
}

/** The keys of every `extendRouter` call whose function returns a promise. */
function extensionsOf(
  program: ts.Program,
  call: ts.CallExpression,
  checker: ts.TypeChecker,
): Extension[] {
  const [argument] = call.arguments;

  if (argument === undefined) {
    return [];
  }

  const walk: Walk = {
    program,
    checker,
    census: emptyCensus(),
    results: new Map(),
    parameters: new Map(),
    queue: [],
    handedOut: new Set(),
  };

  return checker
    .getPropertiesOfType(checker.getTypeAtLocation(argument))
    .filter((property) =>
      signaturesOf(
        walk,
        checker.getTypeOfSymbolAtLocation(property, argument),
      ).some((signature) => returnsPromise(walk, signature)),
    )
    .map((property) => ({
      key: `${repoPath(call.getSourceFile().fileName)} › ${property.getName()}`,
      declared: routerMembers(program, checker, property.getName()),
    }));
}

const PLUGIN_API_FILE = "packages/core/src/types/api.ts";

// ===========================================================================
// What the census pins
// ===========================================================================

/**
 * The places, by runtime identity: the declarations of one function, or of one
 * datum. Composed by reading; the census derives the declarations and this
 * table is pinned against them by equality.
 */
const GROUPS: Readonly<Record<string, readonly string[]>> = {
  "router.start()": [
    "packages/core/src/Router.ts#Router.start",
    "packages/core/src/types/router.ts#Router.start",
  ],
  // `getNavigator` hands out `router.navigate` itself.
  "router.navigate()": [
    "packages/core/src/Router.ts#Router.navigate",
    "packages/core/src/types/router.ts#Navigator.navigate",
    "packages/core/src/types/router.ts#Router.navigate",
  ],
  "router.navigateToDefault()": [
    "packages/core/src/Router.ts#Router.navigateToDefault",
    "packages/core/src/types/router.ts#Router.navigateToDefault",
  ],
  "PluginApi.navigateToState()": [
    "packages/core/src/types/api.ts#PluginApi.navigateToState",
  ],
  "PathReading.navigate()": [
    "packages/core/src/types/api.ts#PathReading.navigate",
  ],
  "a start interceptor's next()": [
    "packages/core/src/types/api.ts#InterceptableMethodMap.start",
  ],
  "reportUnawaited()": [
    "packages/core/src/utils/reportUnhandled.ts#reportUnawaited",
  ],
  "router.traverseToLast()": [
    "packages/navigation-plugin/src/index.ts#Router.traverseToLast",
  ],
  "hydrateRouter()": ["packages/ssr-utils/src/hydrateRouter.ts#hydrateRouter"],
  "router.completeHydration()": [
    "packages/ssr-utils/src/index.ts#Router.completeHydration",
  ],
  "getStaticPaths()": [
    "packages/ssr-utils/src/getStaticPaths.ts#getStaticPaths",
  ],
  "withTimeout()": ["packages/ssr-utils/src/errors.ts#withTimeout"],
  // `[Symbol.asyncDispose]` is `dispose` itself.
  "a request scope's dispose()": [
    "packages/ssr-utils/src/createRequestScope.ts#RequestScope.[Symbol.asyncDispose]",
    "packages/ssr-utils/src/createRequestScope.ts#RequestScope.dispose",
  ],
  // `state.context.ssrDataDeferred[key]`, which every `useDeferred(key)` reads.
  "a deferred value": [
    "packages/preact/src/hooks/useDeferred.tsx#useDeferred",
    "packages/react/src/hooks/useDeferred.tsx#useDeferred",
    "packages/solid/src/hooks/useDeferred.tsx#useDeferred()",
    "packages/ssr-data-plugin/src/index.ts#StateContext.ssrDataDeferred",
    "packages/svelte/src/composables/useDeferred.svelte.ts#useDeferred",
    "packages/vue/src/composables/useDeferred.ts#useDeferred",
  ],
  "startServerRouter()": [
    "packages/angular/src/ssr/functions/startServerRouter.ts#startServerRouter",
  ],
  // One async generator hands out all three.
  "an rx observable's async iterator": [
    "packages/rx/src/RxObservable.ts#RxObservable.[Symbol.asyncIterator] → AsyncIterableIterator.next",
    "packages/rx/src/RxObservable.ts#RxObservable.[Symbol.asyncIterator] → AsyncIterableIterator.return",
    "packages/rx/src/RxObservable.ts#RxObservable.[Symbol.asyncIterator] → AsyncIterableIterator.throw",
  ],
};

/**
 * What the reason of a declaration set aside rests on — the read that holds
 * it:
 *
 * - `handed back`: a route the router hands back carries `member` as the
 *   application defined it, or not at all;
 * - `adopts`: it hands back a promise only for a thenable it is handed, and
 *   that promise settles as the thenable does;
 * - `handler's`: the listener it returns returns nothing or what the
 *   application's handler returned;
 * - `router's`: every read of the listener is in an argument of core's
 *   `subscribeLeave`. An adapter that hands the whole object to the application
 *   reads nothing, and is not seen;
 * - `platform's`: every value it returns is an instance of a platform class;
 * - `library's`: a library's type is what types it;
 * - `core calls`: core dispatches the hook by name, or calls it by symbol;
 * - `fields`: no `RouterError` is raised with a field the checker types a
 *   promise;
 * - `passed on`: what the router writes there, at each site `sites` finds, is
 *   a value it read rather than one it made.
 */
type Premise =
  | { readonly read: "handed back"; readonly member: string }
  | { readonly read: "adopts" }
  | { readonly read: "handler's" }
  | { readonly read: "router's" }
  | { readonly read: "platform's" }
  | { readonly read: "library's" }
  | { readonly read: "core calls" }
  | { readonly read: "fields" }
  | {
      readonly read: "passed on";
      readonly sites: (program: ts.Program) => readonly ts.Expression[];
    };

/** Why a declaration the walk finds is set aside, and what holds the reason. */
interface SetAside {
  readonly reason: string;
  readonly premise: Premise;
}

const ROUTE_MEMBER = (member: string): Premise => ({
  read: "handed back",
  member,
});

/** Declarations the walk finds that hand the application no promise of the router's. */
const NOT_HANDED_OUT: Readonly<Record<string, SetAside>> = {
  "packages/core/src/types/router.ts#Route.canActivate()": {
    reason:
      "the application's own guard, read back from its route definition (class D's direction)",
    premise: ROUTE_MEMBER("canActivate"),
  },
  "packages/core/src/types/router.ts#Route.canDeactivate()": {
    reason:
      "the application's own guard, read back from its route definition (class D's direction)",
    premise: ROUTE_MEMBER("canDeactivate"),
  },
  "packages/core/src/utils/thenable.ts#adoptThenable": {
    reason:
      "it adopts a thenable its caller hands in, for that caller to await",
    premise: { read: "adopts" },
  },
  "packages/lifecycle-plugin/src/index.ts#Route.onEnter()": {
    reason: "the application's own hook, which its route definition holds",
    premise: ROUTE_MEMBER("onEnter"),
  },
  "packages/lifecycle-plugin/src/index.ts#Route.onLeave()": {
    reason: "the application's own hook, which its route definition holds",
    premise: ROUTE_MEMBER("onLeave"),
  },
  "packages/lifecycle-plugin/src/index.ts#Route.onNavigate()": {
    reason: "the application's own hook, which its route definition holds",
    premise: ROUTE_MEMBER("onNavigate"),
  },
  "packages/lifecycle-plugin/src/index.ts#Route.onStay()": {
    reason: "the application's own hook, which its route definition holds",
    premise: ROUTE_MEMBER("onStay"),
  },
  "packages/preload-plugin/src/index.ts#Route.preload()": {
    reason: "the application's own function, which its route definition holds",
    premise: ROUTE_MEMBER("preload"),
  },
  "packages/search-schema-plugin/src/types.ts#{…}.validate": {
    reason:
      "the application's schema library's own method, on the schema its route definition holds",
    premise: ROUTE_MEMBER("searchSchema"),
  },
  "packages/sources/src/createRouteExitGate.ts#RouteExitGate.onLeave": {
    reason:
      "the listener an adapter hands to core's subscribeLeave, which gets the promise (class D's direction)",
    premise: { read: "router's" },
  },
  "packages/sources/src/guardLeaveListener.ts#guardLeaveListener()": {
    reason:
      "it passes on to core's subscribeLeave what it is handed: the application handler's promise, or the race of the gate (class D's direction)",
    premise: { read: "handler's" },
  },
  "packages/ssr-data-plugin/src/server.ts#injectDeferredScripts → ReadableStream.cancel":
    {
      reason:
        "the platform's stream: the platform makes the promise its method returns",
      premise: { read: "platform's" },
    },
  "packages/ssr-data-plugin/src/server.ts#injectDeferredScripts → ReadableStream.pipeTo":
    {
      reason:
        "the platform's stream: the platform makes the promise its method returns",
      premise: { read: "platform's" },
    },
};

const PLUGIN_HOOK: SetAside = {
  reason: "a hook of a plugin object: core calls it, not the application",
  premise: { read: "core calls" },
};

/** What the checker types `any` or `unknown`, and why each holds no promise of the router's. */
const BLIND: Readonly<Record<string, SetAside>> = {
  "packages/core/src/RouterError.ts#RouterError.getField": {
    reason: "a field of the error, whatever the code that raised it stored",
    premise: { read: "fields" },
  },
  "packages/core/src/types/router.ts#Plugin.onStart": PLUGIN_HOOK,
  "packages/core/src/types/router.ts#Plugin.onStop": PLUGIN_HOOK,
  "packages/core/src/types/router.ts#Plugin.onTransitionCancel": PLUGIN_HOOK,
  "packages/core/src/types/router.ts#Plugin.onTransitionError": PLUGIN_HOOK,
  "packages/core/src/types/router.ts#Plugin.onTransitionLeaveApprove":
    PLUGIN_HOOK,
  "packages/core/src/types/router.ts#Plugin.onTransitionStart": PLUGIN_HOOK,
  "packages/core/src/types/router.ts#Plugin.onTransitionSuccess": PLUGIN_HOOK,
  "packages/core/src/types/router.ts#Plugin.teardown": PLUGIN_HOOK,
  "packages/navigation-plugin/src/types.ts#NavigationMeta.info": {
    reason: "the `info` the application passed to the Navigation API",
    premise: { read: "passed on", sites: navigationInfo },
  },
  "packages/rsc-server-plugin/src/types.ts#RscActionResult.formState": {
    reason: "React's form state of the application's server action",
    premise: { read: "passed on", sites: rscActionResults },
  },
  "packages/ssr-data-plugin/src/index.ts#StateContext.data": {
    reason: "what the application's loader returned",
    premise: { read: "passed on", sites: loaderData },
  },
  "packages/ssr-data-plugin/src/server.ts#InjectDeferredScriptsOptions.serializeError arg error":
    {
      reason: "the rejection of the application's own deferred promise",
      premise: { read: "passed on", sites: serverArguments("serializeError") },
    },
  "packages/ssr-data-plugin/src/server.ts#Serializer arg value": {
    reason: "the value of the application's own deferred promise",
    premise: { read: "passed on", sites: serverArguments("serialize") },
  },
  "packages/vue/src/components/RouteView/RouteView.ts#{…}.Self": {
    reason: "`Self` is a `FunctionalComponent`, whose result Vue types `any`",
    premise: { read: "library's" },
  },
  "packages/vue/src/createRouterPlugin.ts#createRouterPlugin()": {
    reason:
      "Vue's `Plugin` admits a function plugin, whose result Vue types `any`",
    premise: { read: "library's" },
  },
};

/** Every declaration set aside, with its reason and what holds it: a cell each. */
const SET_ASIDE = [
  ...Object.entries(NOT_HANDED_OUT),
  ...Object.entries(BLIND),
].map(([key, aside]) => ({ key, ...aside }));

/** The files whose `extendRouter` calls the symbol search finds. */
const EXTENDING = [
  "packages/browser-plugin/src/factory.ts",
  "packages/hash-plugin/src/plugin.ts",
  "packages/memory-plugin/src/plugin.ts",
  "packages/navigation-plugin/src/plugin.ts",
  "packages/preload-plugin/src/plugin.ts",
  "packages/ssr-utils/src/completeHydration.ts",
];

/** The keys an `extendRouter` call hands out whose function returns a promise. */
const PROMISING_EXTENSIONS: readonly Extension[] = [
  {
    key: "packages/ssr-utils/src/completeHydration.ts › completeHydration",
    declared: ["packages/ssr-utils/src/index.ts#Router.completeHydration"],
  },
  {
    key: "packages/navigation-plugin/src/plugin.ts › traverseToLast",
    declared: ["packages/navigation-plugin/src/index.ts#Router.traverseToLast"],
  },
];

// ===========================================================================
// The verdicts
// ===========================================================================

/** A cell of a test file: its title, and the rows of its table a verdict names. */
interface CellRef {
  readonly file: string;
  readonly title: string;
  readonly rows?: readonly string[];
}

/**
 * A battery in the place's own package, of cells the place names, for a place
 * whose shape the harness does not take: `reason` says why. `silent` drops the
 * promise of an expected outcome and sees nothing; `logged` drops one of an
 * unexpected error and sees one line and no unhandled rejection; `awaited`
 * holds the promise and gets the rejection.
 */
interface Battery {
  readonly reason: string;
  readonly silent: readonly CellRef[];
  readonly logged: readonly CellRef[] | { readonly none: string };
  readonly awaited: readonly CellRef[];
}

/** Files whose harness calls the reader's control finds in the tree. */
const TRAVERSE =
  "packages/navigation-plugin/tests/functional/traverse-to-last-unawaited-2848.test.ts";
const HYDRATE =
  "packages/ssr-utils/tests/functional/hydrate-router-unawaited-3198.test.ts";
const DEFERRED =
  "packages/ssr-data-plugin/tests/functional/deferred-error-unhandled-3197.test.ts";
const COMPLETE =
  "packages/ssr-utils/tests/functional/complete-hydration-unawaited-3234.test.ts";
/** A battery of a package whose configuration declares projects. */
const IN_PROJECT =
  "packages/angular/tests/functional/startServerRouter-unawaited.test.ts";

const BATTERIES: Readonly<Record<string, Battery>> = {
  "router.completeHydration()": {
    reason:
      "a quiet outcome fulfils, and an expected refusal is logged — the departure its named exception holds",
    silent: [
      {
        file: COMPLETE,
        title: "$name",
        rows: [
          "the application navigates elsewhere first",
          "the router stops while the step waits for a navigation",
        ],
      },
    ],
    logged: [
      {
        file: COMPLETE,
        title: "$name",
        rows: [
          "a leave listener rejects at the step (an unexpected error)",
          "a leave listener rejects with a cancel's code on an error core did not build",
          "a check at navigateToState:entry throws (an error of the step's own)",
          "a check at areStatesEqual:entry throws as the step reads the router's state",
          "a check at areStatesEqual:entry throws as the step marks its commit",
          "the URL plugin's getLocation() throws",
          "a check at matchPath:entry throws as the step reads the address",
          "a check throws undefined",
        ],
      },
    ],
    awaited: [
      {
        file: COMPLETE,
        title:
          "an awaiting caller gets the refusal and the failure, each written once",
      },
    ],
  },
  "a deferred value": {
    reason:
      "no outcome is logged: the promise holds the application's own value",
    silent: [
      {
        file: DEFERRED,
        title:
          "an entry %s creates, a reader that %s: nothing is left unhandled or logged",
        rows: ["never subscribes"],
      },
    ],
    logged: {
      none: "promise data gets a no-op handler where it is created (requirement 1, D′3): the failure is the application's value, and nothing core expects or not",
    },
    awaited: [
      {
        file: DEFERRED,
        title:
          "an entry %s creates, a reader that %s: nothing is left unhandled or logged",
        rows: ["subscribes later"],
      },
    ],
  },
};

/**
 * The departure of `router.completeHydration()`: a refusal or a cancel the
 * router expects is one line of the router's logger while the router stays on
 * a state the address does not show (#3234).
 */
const COMPLETE_REFUSAL_CELL: CellRef = {
  file: COMPLETE,
  title: "$name",
  rows: [
    "a canActivate guard refuses the step",
    "a canActivate guard cancels the step quietly",
    "no route matches the address",
  ],
};

/** V4′ — a net that depends on a replaceable global — is held by class D's guard (requirement 5). */
const V4_CELL: CellRef = {
  file: "packages/core/tests/functional/thenable-layout-authority-3110.test.ts",
  title:
    "no shipped class extends the global name `Promise`, and nothing asks `instanceof` of it (#3106)",
};

/** The identifier a callee chain starts from, and the members it reads: `it.skipIf(x).each(t)` → `it`, `skipIf`, `each`. */
function chainOf(node: ts.Expression): {
  readonly root: string | undefined;
  readonly links: readonly string[];
} {
  const links: string[] = [];
  let current = unwrap(node);

  while (
    ts.isCallExpression(current) ||
    ts.isPropertyAccessExpression(current)
  ) {
    if (ts.isPropertyAccessExpression(current)) {
      links.unshift(current.name.text);
    }

    current = unwrap(current.expression);
  }

  return { root: ts.isIdentifier(current) ? current.text : undefined, links };
}

const CELL_ROOTS = new Set(["it", "test"]);

const BLOCK_ROOTS = new Set(["describe", "suite", "it", "test"]);

/** A chain that runs what it declares: bare, or `.each(table)` — never `skip`, `skipIf`, `only`, `todo` or `fails`. */
const runs = (links: readonly string[]): boolean =>
  links.length === 0 || (links.length === 1 && links[0] === "each");

/** `it` / `test`, or its `.each(table)`: the callee of a cell that runs. */
function isCellCallee(node: ts.Expression): boolean {
  const { root, links } = chainOf(node);

  return root !== undefined && CELL_ROOTS.has(root) && runs(links);
}

/** Whether every `describe` around `node` runs what it declares. */
function blocksRun(node: ts.Node): boolean {
  for (let at = node.parent; !ts.isSourceFile(at); at = at.parent) {
    if (ts.isCallExpression(at)) {
      const { root, links } = chainOf(at.expression);

      if (root !== undefined && BLOCK_ROOTS.has(root) && !runs(links)) {
        return false;
      }
    }
  }

  return true;
}

/** The string literals under `node`. */
const literalsUnder = (node: ts.Node): string[] =>
  nodesOf(node)
    .filter((each): each is ts.StringLiteralLike =>
      ts.isStringLiteralLike(each),
    )
    .map((each) => each.text);

/** Whether a file focuses a block or a cell with `.only`: its run then runs none of the others. */
const focuses = (source: ts.SourceFile): boolean =>
  nodesOf(source).some((node) => {
    if (!ts.isCallExpression(node)) {
      return false;
    }

    const { root, links } = chainOf(node.expression);

    return (
      root !== undefined && BLOCK_ROOTS.has(root) && links.includes("only")
    );
  });

/**
 * The cells of a test file that run, by title, each with the literals of its
 * table: the array `it.each` is handed, or the one a `const` of the file holds.
 * A file that focuses a block with `.only` runs none of the others, so none counts.
 */
function cellsIn(file: string, text: string): Map<string, Set<string>> {
  const source = parseCode(file, text);
  const tables = new Map<string, ts.Expression>();
  const cells = new Map<string, Set<string>>();

  if (focuses(source)) {
    return cells;
  }

  for (const node of nodesOf(source)) {
    if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.initializer !== undefined
    ) {
      tables.set(node.name.text, node.initializer);
    }
  }

  for (const node of nodesOf(source)) {
    const cell =
      ts.isCallExpression(node) && blocksRun(node)
        ? cellOf(node, tables)
        : undefined;

    if (cell !== undefined) {
      cells.set(
        cell.title,
        new Set([...(cells.get(cell.title) ?? []), ...cell.rows]),
      );
    }
  }

  return cells;
}

/** A call that declares a cell: its title, and the literals of its table. */
function cellOf(
  call: ts.CallExpression,
  tables: ReadonlyMap<string, ts.Expression>,
): { readonly title: string; readonly rows: readonly string[] } | undefined {
  const [title] = call.arguments;

  if (
    title === undefined ||
    !ts.isStringLiteralLike(title) ||
    !isCellCallee(call.expression)
  ) {
    return undefined;
  }

  const each = unwrap(call.expression);
  const [table] = ts.isCallExpression(each) ? each.arguments : [];
  const held = table === undefined ? undefined : unwrap(table);
  const rows =
    held !== undefined && ts.isIdentifier(held) ? tables.get(held.text) : held;

  return { title: title.text, rows: rows ? literalsUnder(rows) : [] };
}

/** A file a package's run leaves out: what its listing is held against. */
const LEFT_OUT =
  "packages/navigation-plugin/tests/property/entry-to-state.properties.ts";

/**
 * The files of `files` a package's `test` script runs, as `vitest list` reads
 * the package's configuration: a file its `include` or `exclude` leaves out is
 * not listed, and a configuration with projects prints each file after its
 * project's name in brackets. A script that is no vitest run cannot be read.
 */
function listedBy(directory: string, files: readonly string[]): Set<string> {
  const manifest = path.join(directory, "package.json");
  const { scripts } = JSON.parse(readFileSync(manifest, "utf8")) as {
    readonly scripts?: Readonly<Record<string, string>>;
  };
  const [command, ...args] = (scripts?.test ?? "").trim().split(/\s+/u);

  if (command !== "vitest") {
    throw new Error(`${repoPath(directory)}: its test script is no vitest run`);
  }

  // The CLI a package's script runs: the root's, which no package overrides.
  const vitest = path.join(REPO_ROOT, "node_modules/vitest/vitest.mjs");
  // The parent run's variables would make the child one of its workers.
  const env = Object.fromEntries(
    Object.entries(process.env).filter(
      ([name]) => !name.startsWith("VITEST") && name !== "NODE_V8_COVERAGE",
    ),
  );
  const output = execFileSync(
    process.execPath,
    [
      vitest,
      "list",
      "--filesOnly",
      ...args.filter((arg) => arg !== "run" && arg !== "--run"),
      ...files.map((file) =>
        path.relative(directory, path.join(REPO_ROOT, file)),
      ),
    ],
    { cwd: directory, encoding: "utf8", env },
  );
  const listed = new Set(
    output
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => line !== "")
      .map((line) => line.replace(/^\[[^\]]*\] /u, ""))
      .map((line) => repoPath(path.resolve(directory, line))),
  );

  return new Set(files.filter((file) => listed.has(file)));
}

// ===========================================================================
// The reads the exceptions rest on
// ===========================================================================

/** Whether a call's value is returned or awaited where it is made. */
function isKept(node: ts.Expression): boolean {
  let child: ts.Node = node;
  let parent = node.parent as ts.Node | undefined;

  while (
    parent !== undefined &&
    (ts.isParenthesizedExpression(parent) ||
      ts.isAsExpression(parent) ||
      ts.isSatisfiesExpression(parent) ||
      ts.isNonNullExpression(parent))
  ) {
    child = parent;
    parent = parent.parent;
  }

  return (
    parent !== undefined &&
    (ts.isReturnStatement(parent) ||
      ts.isAwaitExpression(parent) ||
      (ts.isArrowFunction(parent) && parent.body === child))
  );
}

/** The name a call's callee ends in: `f` of `f()`, `g` of `a.g()`. */
function calleeName(call: ts.CallExpression): string | undefined {
  const callee = unwrap(call.expression);

  if (ts.isIdentifier(callee)) {
    return callee.text;
  }

  return ts.isPropertyAccessExpression(callee) ? callee.name.text : undefined;
}

/** `file › holder`, the holder being the nearest named declaration around `node`. */
function siteOf(file: string, node: ts.Node): string {
  const holder = namedAncestor(node);

  return `${file} › ${holder === undefined ? "<module>" : symbolOf(holder)}`;
}

/**
 * The code a file carries: a component's is its `<script>` blocks, kept where
 * they stand and the markup blanked, so a line is the component's own.
 */
function scriptOf(file: string, text: string): string {
  if (!file.endsWith(".svelte") && !file.endsWith(".vue")) {
    return text;
  }

  let code = text.replaceAll(/[^\n]/gu, " ");

  for (const match of text.matchAll(
    /(<script\b[^>]*>)([\s\S]*?)<\/script>/gu,
  )) {
    const start = match.index + match[1].length;

    code =
      code.slice(0, start) + match[2] + code.slice(start + match[2].length);
  }

  return code;
}

const parseCode = (file: string, text: string): ts.SourceFile =>
  ts.createSourceFile(
    file,
    scriptOf(file, text),
    ts.ScriptTarget.Latest,
    true,
    /\.[jt]sx$/u.test(file) ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );

/** What the scans of the application-facing code found. */
interface Scan {
  /** `file:line helper()` of a call of a build-time helper that is neither returned nor awaited. */
  readonly dropped: string[];
  /** `file:line helper()` of every call of such a helper. */
  readonly calls: string[];
  /** `file:line helper()` where a helper's module or binding is reached in a form the scan does not read. */
  readonly unread: string[];
  /** `file › holder` of every read of `Symbol.asyncIterator`. */
  readonly iterators: string[];
  /** `file:line` of a start interceptor whose `next()` is neither returned nor awaited. */
  readonly droppedNext: string[];
}

/** The groups of the helpers an application awaits or returns: the unsupported list's premise. */
const KEPT_HELPERS = ["getStaticPaths()", "withTimeout()"] as const;

/** An exported name → the group of the helper it exports. */
type HelperExports = ReadonlyMap<string, string>;

/** The modules a kept helper comes through. */
interface HelperSources {
  /** A package's specifier, its root or a subpath. */
  readonly bySpecifier: ReadonlyMap<string, HelperExports>;
  /** A file of the repository: an entry, or the file that declares the helper. */
  readonly byFile: ReadonlyMap<string, HelperExports>;
}

/** A symbol, or what it aliases when it is an alias: an import, a re-export. */
const resolved = (
  checker: ts.TypeChecker,
  symbol: ts.Symbol | undefined,
): ts.Symbol | undefined =>
  symbol === undefined || (symbol.flags & ts.SymbolFlags.Alias) === 0
    ? symbol
    : checker.getAliasedSymbol(symbol);

/** The kept helpers the module `entry` of `program` exports: each name it exports one as → the helper's group. */
function helpersExportedBy(
  program: ts.Program,
  entry: string,
  helpers: ReadonlyMap<string, string>,
): (readonly [string, string])[] {
  const checker = program.getTypeChecker();
  const source = program.getSourceFile(entry);
  const module =
    source === undefined ? undefined : checker.getSymbolAtLocation(source);

  return (
    module === undefined ? [] : checker.getExportsOfModule(module)
  ).flatMap((symbol) => {
    const group = (resolved(checker, symbol)?.declarations ?? [])
      .map((node) => helpers.get(keyOf(node)))
      .find((each) => each !== undefined);

    return group === undefined ? [] : [[symbol.getName(), group] as const];
  });
}

/**
 * Where each kept helper comes from, by symbol: every entry a package's
 * `exports` names whose module exports the helper's declaration, under the
 * name it exports it as, and the file that declares it.
 */
function helperSourcesOf(
  manifests: readonly Manifest[],
  programs: readonly ts.Program[],
): HelperSources {
  const helpers = new Map(
    KEPT_HELPERS.flatMap((group) =>
      (GROUPS[group] ?? []).map((key) => [key, group] as const),
    ),
  );
  const bySpecifier = new Map<string, Map<string, string>>();
  const byFile = new Map<string, Map<string, string>>();
  const add = (
    map: Map<string, Map<string, string>>,
    at: string,
    name: string,
    group: string,
  ): void => {
    map.set(at, new Map([...(map.get(at) ?? []), [name, group]]));
  };

  for (const [key, group] of helpers) {
    const [file = "", name = ""] = key.split("#", 2);

    add(byFile, file, name, group);
  }

  for (const [index, manifest] of manifests.entries()) {
    const program = programs[index];

    for (const [specifier, entry] of program === undefined
      ? []
      : manifest.subpaths) {
      for (const [name, group] of program === undefined
        ? []
        : helpersExportedBy(program, entry, helpers)) {
        add(bySpecifier, specifier, name, group);
        add(byFile, repoPath(entry), name, group);
      }
    }
  }

  return { bySpecifier, byFile };
}

/** The spellings a relative specifier names a source file by. */
const SPECIFIED_FILE = ["", ".ts", ".tsx", ".mts", "/index.ts"];

/** What the module `specifier` of `file` exports of the kept helpers, if it exports any. */
function helperExportsOf(
  file: string,
  specifier: string,
  sources: HelperSources,
): HelperExports | undefined {
  if (!specifier.startsWith(".")) {
    return sources.bySpecifier.get(specifier);
  }

  const base = path.posix
    .join(path.posix.dirname(file), specifier)
    .replace(/\.[cm]?js$/u, "");

  return SPECIFIED_FILE.map((spelling) =>
    sources.byFile.get(`${base}${spelling}`),
  ).find((each) => each !== undefined);
}

/** What holds a value: the node above `node` and any `await`, parentheses or assertion around it. */
function holderOfValue(node: ts.Node): ts.Node {
  let current = node;

  while (
    ts.isAwaitExpression(current.parent) ||
    ts.isParenthesizedExpression(current.parent) ||
    ts.isAsExpression(current.parent) ||
    ts.isSatisfiesExpression(current.parent) ||
    ts.isNonNullExpression(current.parent)
  ) {
    current = current.parent;
  }

  return current.parent;
}

/** Whether `node` names something there rather than reading a binding: a declaration, a key, an import's own name. */
function namesHere(node: ts.Identifier): boolean {
  const parent = node.parent as ts.Node & {
    readonly name?: ts.Node;
    readonly propertyName?: ts.Node;
  };

  // A re-export names a module's binding; a local one reads the file's.
  if (ts.isExportSpecifier(parent)) {
    return parent.parent.parent.moduleSpecifier !== undefined;
  }

  if (ts.isShorthandPropertyAssignment(parent)) {
    return false;
  }

  return (
    parent.name === node ||
    parent.propertyName === node ||
    ts.findAncestor(node, ts.isTypeNode) !== undefined
  );
}

/** What a scan of one file knows of the helpers it reaches. */
interface HelperScan {
  readonly file: string;
  readonly sources: HelperSources;
  readonly scan: Scan;
  /** A local name → the group of the helper it binds. */
  readonly named: Map<string, string>;
  /** A local name → what the helper module it binds exports. */
  readonly namespaces: Map<string, HelperExports>;
}

/** Records that a helper is reached at `node` in a form the scan does not read. */
function unreadAt(
  context: HelperScan,
  node: ts.Node,
  groups: Iterable<string>,
): void {
  for (const group of new Set(groups)) {
    context.scan.unread.push(`${lineIn(context.file, node)} ${group}`);
  }
}

/** Records a call of a helper, and whether it is dropped. */
function callOf(
  context: HelperScan,
  call: ts.CallExpression,
  group: string,
): void {
  const at = `${lineIn(context.file, call)} ${group}`;

  context.scan.calls.push(at);

  if (!isKept(call)) {
    context.scan.dropped.push(at);
  }
}

/** Binds the names a static import takes of a helper module. */
function bindImport(context: HelperScan, node: ts.ImportDeclaration): void {
  const helpers = ts.isStringLiteral(node.moduleSpecifier)
    ? helperExportsOf(context.file, node.moduleSpecifier.text, context.sources)
    : undefined;
  const clause = node.importClause;

  if (
    helpers === undefined ||
    clause === undefined ||
    clause.phaseModifier === ts.SyntaxKind.TypeKeyword
  ) {
    return;
  }

  const bindings = clause.namedBindings;
  const fallback = helpers.get("default");

  if (clause.name !== undefined && fallback !== undefined) {
    context.named.set(clause.name.text, fallback);
  }

  if (bindings !== undefined && ts.isNamespaceImport(bindings)) {
    context.namespaces.set(bindings.name.text, helpers);
  }

  const elements =
    bindings !== undefined && ts.isNamedImports(bindings)
      ? bindings.elements
      : [];

  for (const element of elements) {
    const group = element.isTypeOnly
      ? undefined
      : helpers.get((element.propertyName ?? element.name).text);

    if (group !== undefined) {
      context.named.set(element.name.text, group);
    }
  }
}

/** A re-export of a helper from a file that is no helper module: the scan does not follow it. */
function reexportOf(context: HelperScan, node: ts.ExportDeclaration): void {
  const specifier = node.moduleSpecifier;
  const helpers =
    specifier !== undefined && ts.isStringLiteral(specifier)
      ? helperExportsOf(context.file, specifier.text, context.sources)
      : undefined;
  const clause = node.exportClause;

  if (
    helpers === undefined ||
    node.isTypeOnly ||
    context.sources.byFile.has(context.file)
  ) {
    return;
  }

  unreadAt(
    context,
    node,
    clause !== undefined && ts.isNamedExports(clause)
      ? clause.elements.flatMap((element) => {
          const group = helpers.get(
            (element.propertyName ?? element.name).text,
          );

          return group === undefined ? [] : [group];
        })
      : helpers.values(),
  );
}

/** Binds what `name` destructures of a helper module a dynamic import yields, or the module it holds whole. */
function bindModule(
  context: HelperScan,
  node: ts.Node,
  name: ts.BindingName,
  helpers: HelperExports,
): void {
  if (ts.isIdentifier(name)) {
    context.namespaces.set(name.text, helpers);

    return;
  }

  if (!ts.isObjectBindingPattern(name)) {
    unreadAt(context, node, helpers.values());

    return;
  }

  for (const element of name.elements) {
    const key = element.propertyName ?? element.name;
    const text =
      element.dotDotDotToken === undefined &&
      (ts.isIdentifier(key) || ts.isStringLiteral(key))
        ? key.text
        : undefined;
    const group = text === undefined ? undefined : helpers.get(text);

    if (text === undefined) {
      unreadAt(context, element, helpers.values());
    } else if (group !== undefined && ts.isIdentifier(element.name)) {
      context.named.set(element.name.text, group);
    } else if (group !== undefined) {
      unreadAt(context, element, [group]);
    }
  }
}

const isModuleCall = (node: ts.Node): node is ts.CallExpression =>
  ts.isCallExpression(node) &&
  (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
    (ts.isIdentifier(node.expression) && node.expression.text === "require"));

/** A dynamic import or `require` of a helper module: bound where a declaration holds it, unread elsewhere. */
function dynamicImportOf(context: HelperScan, call: ts.CallExpression): void {
  const [argument] = call.arguments;
  const helpers =
    argument !== undefined && ts.isStringLiteralLike(argument)
      ? helperExportsOf(context.file, argument.text, context.sources)
      : undefined;
  const holder = holderOfValue(call);

  if (helpers !== undefined && ts.isVariableDeclaration(holder)) {
    bindModule(context, holder, holder.name, helpers);
  } else if (helpers !== undefined) {
    unreadAt(context, call, helpers.values());
  }
}

/** A read of a name the file binds to a helper or to a helper module: a call, or a form the scan does not read. */
function referenceOf(context: HelperScan, node: ts.Identifier): void {
  const group = context.named.get(node.text);
  const helpers = context.namespaces.get(node.text);
  const { parent } = node;

  if (group !== undefined) {
    if (ts.isCallExpression(parent) && parent.expression === node) {
      callOf(context, parent, group);
    } else {
      unreadAt(context, node, [group]);
    }

    return;
  }

  if (helpers === undefined) {
    return;
  }

  if (!ts.isPropertyAccessExpression(parent) || parent.expression !== node) {
    unreadAt(context, node, helpers.values());

    return;
  }

  const member = helpers.get(parent.name.text);
  const call = parent.parent;

  if (
    member !== undefined &&
    ts.isCallExpression(call) &&
    call.expression === parent
  ) {
    callOf(context, call, member);
  } else if (member !== undefined) {
    unreadAt(context, parent, [member]);
  }
}

/**
 * The calls of a kept helper in `file`, found by the import each comes
 * through — static or dynamic, named, renamed or a namespace — and what
 * reaches a helper in any other form, as unread.
 */
function scanHelpers(
  file: string,
  source: ts.SourceFile,
  sources: HelperSources,
  scan: Scan,
): void {
  const context: HelperScan = {
    file,
    sources,
    scan,
    named: new Map(),
    namespaces: new Map(),
  };
  const nodes = nodesOf(source);

  for (const node of nodes) {
    if (ts.isImportDeclaration(node)) {
      bindImport(context, node);
    } else if (ts.isExportDeclaration(node)) {
      reexportOf(context, node);
    } else if (isModuleCall(node)) {
      dynamicImportOf(context, node);
    }
  }

  for (const node of nodes) {
    if (ts.isIdentifier(node) && !namesHere(node)) {
      referenceOf(context, node);
    }
  }
}

const isStartInterceptor = (call: ts.CallExpression): boolean => {
  const [method] = call.arguments;

  return (
    calleeName(call) === "addInterceptor" &&
    method !== undefined &&
    ts.isStringLiteralLike(method) &&
    method.text === "start"
  );
};

/**
 * The calls of an interceptor's first parameter that leave its promise — not
 * returned, not awaited — or `[node]` itself when its function cannot be read.
 */
function droppedNextOf(call: ts.CallExpression): ts.Node[] {
  const interceptor = call.arguments[1];

  if (
    interceptor === undefined ||
    !(ts.isArrowFunction(interceptor) || ts.isFunctionExpression(interceptor))
  ) {
    return [call];
  }

  const [next] = interceptor.parameters;

  if (next === undefined || !ts.isIdentifier(next.name)) {
    return [];
  }

  const nextName = next.name.text;

  return nodesOf(interceptor.body).filter(
    (node) =>
      ts.isCallExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === nextName &&
      !isKept(node),
  );
}

/** `file:line` of a node of a file the scans parsed, by the path they were given. */
function lineIn(file: string, node: ts.Node): string {
  const source = node.getSourceFile();
  const { line } = source.getLineAndCharacterOfPosition(node.getStart(source));

  return `${file}:${String(line + 1)}`;
}

function scanFile(
  file: string,
  source: ts.SourceFile,
  scan: Scan,
  sources: HelperSources,
): void {
  scanHelpers(file, source, sources, scan);

  for (const node of nodesOf(source)) {
    if (
      ts.isCallExpression(node) &&
      isStartInterceptor(node) &&
      file.startsWith("examples/")
    ) {
      scan.droppedNext.push(
        ...droppedNextOf(node).map((each) => lineIn(file, each)),
      );
    }

    if (
      ts.isPropertyAccessExpression(node) &&
      node.name.text === "asyncIterator" &&
      node.expression.getText(source) === "Symbol"
    ) {
      scan.iterators.push(siteOf(file, node));
    }
  }
}

/** A text that names what a scan judges: a helper's name or module, an interceptor, an async iterator. */
function tokensOf(sources: HelperSources): RegExp {
  const names = [
    ...sources.byFile.values(),
    ...sources.bySpecifier.values(),
  ].flatMap((exports) => [...exports.keys()]);
  const tokens = [
    ...new Set([
      ...names,
      ...sources.bySpecifier.keys(),
      "addInterceptor",
      "asyncIterator",
    ]),
  ];

  return new RegExp(
    tokens
      .map((token) => token.replaceAll(/[$()*+./?[\\\]^{|}]/gu, "\\$&"))
      .join("|"),
    "u",
  );
}

const CODE = /\.(?:[cm]?[jt]s|[jt]sx|svelte|vue)$/u;

const DECLARATION_FILE = /\.d\.[cm]?ts$/u;

/** A file the scans read: code of any kind an application writes, not a declaration file. */
const isScanned = (file: string): boolean =>
  CODE.test(file) && !DECLARATION_FILE.test(file);

/**
 * Every tracked code file of the packages' sources, of `shared/` and of the
 * examples that names a token the scans judge: the code the application sees
 * and writes.
 */
function scanTree(sources: HelperSources): Scan {
  const scan: Scan = {
    dropped: [],
    calls: [],
    unread: [],
    iterators: [],
    droppedNext: [],
  };
  const tokens = tokensOf(sources);

  const files = tracked(
    ":(glob)packages/*/src/**",
    ":(glob)shared/**",
    ":(glob)examples/**",
  ).filter((file) => isScanned(file));

  for (const file of files) {
    const text = readFileSync(path.join(REPO_ROOT, file), "utf8");

    if (tokens.test(text)) {
      scanFile(file, parseCode(file, text), scan, sources);
    }
  }

  return scan;
}

/** The statements of a Svelte or Vue component's scripts that export something. */
function scriptExports(file: string, text: string): string[] {
  return parseCode(file, text)
    .statements.filter(
      (statement) =>
        ts.isExportDeclaration(statement) ||
        ts.isExportAssignment(statement) ||
        (ts.canHaveModifiers(statement) &&
          (ts.getModifiers(statement) ?? []).some(
            (modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword,
          )),
    )
    .map((statement) => `${file}: ${statement.getText().split("\n", 1)[0]}`);
}

/** The function `name` declares in `file` of `program`. */
function functionIn(
  program: ts.Program,
  file: string,
  name: string,
): ts.FunctionDeclaration {
  const found = program
    .getSourceFile(path.join(REPO_ROOT, file))
    ?.statements.find(
      (statement): statement is ts.FunctionDeclaration =>
        ts.isFunctionDeclaration(statement) && statement.name?.text === name,
    );

  if (found === undefined) {
    throw new Error(`${file} declares no function ${name}`);
  }

  return found;
}

const isAsync = (node: ts.Node): boolean =>
  ts.canHaveModifiers(node) &&
  (ts.getModifiers(node) ?? []).some(
    (modifier) => modifier.kind === ts.SyntaxKind.AsyncKeyword,
  );

/**
 * Decision 3 of #3195, read from the code: `hydrateRouter` is no `async`
 * function, and the promise it returns is `reportUnawaited` — the declaration
 * `@real-router/core/utils` publishes — over a call of an `async` function of
 * its own file.
 */
function hydrateRouterNet(program: ts.Program): string[] {
  const file = "packages/ssr-utils/src/hydrateRouter.ts";
  const hydrate = functionIn(program, file, "hydrateRouter");
  const checker = program.getTypeChecker();
  const net = program
    .getSourceFile(
      path.join(REPO_ROOT, "packages/core/src/utils/reportUnhandled.ts"),
    )
    ?.statements.find(
      (statement) =>
        ts.isFunctionDeclaration(statement) &&
        statement.name?.text === "reportUnawaited",
    );
  const statements: readonly ts.Statement[] = hydrate.body?.statements ?? [];
  const returned = statements
    .filter((statement): statement is ts.ReturnStatement =>
      ts.isReturnStatement(statement),
    )
    .map((statement) => statement.expression);
  const [only] = returned;
  const problems: string[] = [];

  if (isAsync(hydrate)) {
    problems.push("hydrateRouter is async");
  }

  if (
    returned.length !== 1 ||
    only === undefined ||
    !ts.isCallExpression(only) ||
    net === undefined ||
    !readsMember(checker, only.expression, net)
  ) {
    problems.push("hydrateRouter does not return reportUnawaited(…)");

    return problems;
  }

  const [body] = only.arguments;
  const bodySymbol =
    body !== undefined && ts.isCallExpression(body)
      ? checker.getSymbolAtLocation(unwrap(body.expression))
      : undefined;
  const bodyDeclaration = bodySymbol?.valueDeclaration;

  if (
    bodyDeclaration === undefined ||
    repoPath(bodyDeclaration.getSourceFile().fileName) !== file ||
    !isAsync(bodyDeclaration)
  ) {
    problems.push(
      "the net is not over a call of an async function of the file",
    );
  }

  return problems;
}

/**
 * The reason `dispose()` cannot reject, read from the code: it is no `async`
 * function, it returns `Promise.resolve()` on every path, and the scope hands
 * out that same function under `[Symbol.asyncDispose]`.
 */
function disposeCannotReject(program: ts.Program): string[] {
  const scope = functionIn(
    program,
    "packages/ssr-utils/src/createRequestScope.ts",
    "createRequestScope",
  );
  const nodes = nodesOf(scope);
  const dispose = nodes.find(
    (node): node is ts.VariableDeclaration =>
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.name.text === "dispose",
  );
  const fn = dispose?.initializer;

  if (
    fn === undefined ||
    !(ts.isArrowFunction(fn) || ts.isFunctionExpression(fn))
  ) {
    return ["no dispose function"];
  }

  const problems: string[] = [];
  const returns = nodesOf(fn.body).filter(
    (node): node is ts.ReturnStatement =>
      ts.isReturnStatement(node) &&
      ts.findAncestor(node, ts.isFunctionLike) === fn,
  );

  if (isAsync(fn)) {
    problems.push("dispose is async");
  }

  for (const statement of returns) {
    if (statement.expression?.getText() !== "Promise.resolve()") {
      problems.push(
        `dispose returns ${statement.expression?.getText() ?? "nothing"}`,
      );
    }
  }

  if (returns.length === 0) {
    problems.push("dispose returns nothing");
  }

  const handedOut = nodes
    .filter((node): node is ts.ReturnStatement => ts.isReturnStatement(node))
    .map((node) => node.expression)
    .find(
      (expression): expression is ts.ObjectLiteralExpression =>
        expression !== undefined && ts.isObjectLiteralExpression(expression),
    );
  const disposers = (handedOut?.properties ?? []).filter(
    (property) =>
      (ts.isShorthandPropertyAssignment(property) &&
        property.name.text === "dispose") ||
      (ts.isPropertyAssignment(property) &&
        ts.isComputedPropertyName(property.name) &&
        property.initializer.getText() === "dispose"),
  );

  if (disposers.length !== 2) {
    problems.push("the scope does not hand out dispose under both names");
  }

  return problems;
}

// ===========================================================================
// The returns of core's places
// ===========================================================================

/** The nets a promise of core's goes through: `start()`'s and the navigate family's. */
const NETS = new Set([
  "packages/core/src/utils/reportUnhandled.ts#reportUnawaited",
  "packages/core/src/namespaces/NavigationNamespace/NavigationNamespace.ts#NavigationNamespace.#settle",
]);

/** The facade's wrap: it hands out the promise it is given, and a state as a resolved one. */
const WRAP = "packages/core/src/Router.ts#Router.#asPromise";

/** The places whose returns a cell reads: the methods of `Router` and the members of `PluginApi`. */
const NETTED_OWNERS = [
  "packages/core/src/Router.ts#Router.",
  "packages/core/src/types/api.ts#PluginApi.",
];

interface NetReader {
  readonly checker: ts.TypeChecker;
  readonly program: ts.Program;
  /** Each function read, by its key: a literal's property names an arrow it holds. */
  readonly reached: Map<ts.Node, string>;
}

const hasBody = (node: ts.Node): node is ts.FunctionLikeDeclaration =>
  ts.isFunctionLike(node) &&
  (node as ts.FunctionLikeDeclaration).body !== undefined;

/** The expressions `fn` returns itself, an arrow's expression body as one. */
function returnsOf(
  fn: ts.FunctionLikeDeclaration,
): (ts.Expression | undefined)[] {
  const { body } = fn;

  if (body === undefined || !ts.isBlock(body)) {
    return body === undefined ? [] : [body];
  }

  return nodesOf(body)
    .filter(
      (node): node is ts.ReturnStatement =>
        ts.isReturnStatement(node) &&
        ts.findAncestor(node, ts.isFunctionLike) === fn,
    )
    .map((node) => node.expression);
}

/** The declarations a call reaches, by symbol: `f` of `f()`, `g` of `a.g()`. */
function calleesOf(
  checker: ts.TypeChecker,
  call: ts.CallExpression,
): ts.Declaration[] {
  const callee = unwrap(call.expression);
  const symbol = checker.getSymbolAtLocation(
    ts.isPropertyAccessExpression(callee) ? callee.name : callee,
  );

  return (resolved(checker, symbol)?.declarations ?? []).filter(
    (node) => !isLibraryNode(node),
  );
}

/**
 * The functions that run for `declarations`: their own bodies, or — for an
 * interface's member, which has none — the properties of core's object
 * literals that implement it, found through each literal's contextual type.
 */
function functionsOf(
  reader: NetReader,
  declarations: readonly ts.Declaration[],
): ts.FunctionLikeDeclaration[] {
  const own = declarations.filter((node) => hasBody(node));

  if (own.length > 0 || declarations.length === 0) {
    return own;
  }

  const keys = new Set(declarations.map((node) => keyOf(node)));
  const name = nameText(
    (declarations[0] as ts.NamedDeclaration | undefined)?.name,
  );

  return reader.program
    .getSourceFiles()
    .filter(
      (source) =>
        repoPath(source.fileName).startsWith("packages/core/src/") &&
        source.text.includes(name),
    )
    .flatMap((source) => nodesOf(source))
    .flatMap((node) => {
      if (
        !(ts.isPropertyAssignment(node) || ts.isMethodDeclaration(node)) ||
        !ts.isObjectLiteralExpression(node.parent) ||
        nameText(node.name) !== name
      ) {
        return [];
      }

      const type = reader.checker.getContextualType(node.parent);
      const member =
        type === undefined
          ? undefined
          : reader.checker.getPropertyOfType(type, name);
      const fn = ts.isPropertyAssignment(node)
        ? unwrap(node.initializer)
        : node;

      return hasBody(fn) &&
        (member?.declarations ?? []).some((each) => keys.has(keyOf(each)))
        ? [fn]
        : [];
    });
}

const flat = (text: string): string => text.replaceAll(/\s+/gu, " ");

/** Whether `value` is a call of the facade's wrap, which hands out the promise it is given. */
const isWrap = (reader: NetReader, value: ts.Expression): boolean => {
  const call = unwrap(value);

  return (
    ts.isCallExpression(call) &&
    calleesOf(reader.checker, call).some((node) => keyOf(node) === WRAP)
  );
};

/** What leaves the net under the promise `returned` is: `[]` when a net holds it. */
function unnetted(
  reader: NetReader,
  returned: ts.Expression | undefined,
  at: ts.Node,
): string[] {
  let value = returned;

  while (value !== undefined && isWrap(reader, value)) {
    value = (unwrap(value) as ts.CallExpression).arguments[0];
  }

  const expression = value === undefined ? undefined : unwrap(value);

  if (expression === undefined || !ts.isCallExpression(expression)) {
    return [
      `${lineOf(value ?? at)} returns ${flat(value?.getText() ?? "nothing")}`,
    ];
  }

  const callees = calleesOf(reader.checker, expression);

  if (callees.some((node) => NETS.has(keyOf(node)))) {
    return [];
  }

  const functions = functionsOf(reader, callees);

  if (functions.length === 0) {
    return [`${lineOf(expression)} returns ${flat(expression.getText())}`];
  }

  return functions.flatMap((fn) => unnettedReturns(reader, fn));
}

/** What leaves the net under each promise `fn` returns: an `async` function's own promise is outside it. */
function unnettedReturns(
  reader: NetReader,
  fn: ts.FunctionLikeDeclaration,
): string[] {
  if (reader.reached.has(fn)) {
    return [];
  }

  reader.reached.set(
    fn,
    keyOf(ts.isPropertyAssignment(fn.parent) ? fn.parent : fn),
  );

  if (isAsync(fn)) {
    return [`${lineOf(fn)} is async`];
  }

  const returns = returnsOf(fn);

  if (returns.length === 0) {
    return [`${lineOf(fn)} returns nothing`];
  }

  return returns.flatMap((returned) => unnetted(reader, returned, fn));
}

/**
 * Reads, from the code, every `return` of the places `keys` name: each is a
 * net's call, the facade's wrap of one, or a call of a function whose every
 * `return` is — followed by symbol into the namespace, and from an
 * interface's member into the literal that implements it.
 */
function netOf(
  found: ReadonlyMap<string, Found>,
  keys: readonly string[],
): { readonly problems: string[]; readonly reached: string[] } {
  const reached = new Map<ts.Node, string>();
  const problems = keys.flatMap((key) => {
    const place = found.get(key);
    const name =
      place === undefined
        ? undefined
        : (place.node as ts.NamedDeclaration).name;

    if (place === undefined || name === undefined) {
      return [`${key}: its declaration is not read`];
    }

    const reader: NetReader = {
      checker: place.program.getTypeChecker(),
      program: place.program,
      reached,
    };
    const symbol = reader.checker.getSymbolAtLocation(name);
    const functions = functionsOf(reader, symbol?.declarations ?? []);

    return functions.length === 0
      ? [`${key}: no function runs for it`]
      : functions.flatMap((fn) => unnettedReturns(reader, fn));
  });

  return { problems, reached: [...new Set(reached.values())] };
}

/**
 * The places each driver of core's battery reaches, by symbol: the calls of
 * the functions it hands as `call` — its own, and those of the outcome tables
 * it names — read in the census's own source.
 */
function driverReach(program: ts.Program): Map<string, string[]> {
  const checker = program.getTypeChecker();
  const source = program.getSourceFile(__filename);
  const declarations = (source?.statements ?? []).flatMap((statement) =>
    ts.isVariableStatement(statement)
      ? statement.declarationList.declarations
      : [],
  );
  const initializerOf = (name: string): ts.Expression | undefined => {
    const found = declarations.find(
      (each) => ts.isIdentifier(each.name) && each.name.text === name,
    )?.initializer;

    return found === undefined ? undefined : unwrap(found);
  };
  const table = initializerOf("DRIVERS");

  if (table === undefined || !ts.isObjectLiteralExpression(table)) {
    throw new Error("the census declares no DRIVERS table");
  }

  return new Map(
    table.properties.map((property) => {
      const named = nodesOf(property).flatMap((node) => {
        const held = ts.isIdentifier(node)
          ? initializerOf(node.text)
          : undefined;

        return held !== undefined && ts.isArrayLiteralExpression(held)
          ? [held]
          : [];
      });
      const calls = [property, ...named]
        .flatMap((node) => nodesOf(node))
        .flatMap((node) =>
          ts.isPropertyAssignment(node) && nameText(node.name) === "call"
            ? nodesOf(node.initializer)
            : [],
        )
        .filter((node): node is ts.CallExpression => ts.isCallExpression(node));

      return [
        nameText(property.name),
        [
          ...new Set(
            calls.flatMap((call) =>
              calleesOf(checker, call).map((node) => keyOf(node)),
            ),
          ),
        ],
      ];
    }),
  );
}

/** What the net reader finds under each method of the probe's class. */
function probeNet(program: ts.Program): string[] {
  const probe = program
    .getSourceFile(NET_PROBE)
    ?.statements.find((statement): statement is ts.ClassDeclaration =>
      ts.isClassDeclaration(statement),
    );
  const reader: NetReader = {
    checker: program.getTypeChecker(),
    program,
    reached: new Map(),
  };

  return (probe?.members ?? []).flatMap((member) =>
    hasBody(member) ? unnettedReturns(reader, member) : [],
  );
}

/** What ties a driver to no place of its own group: a call of no place, or of a place of another group. */
function bindingOf(
  reach: ReadonlyMap<string, readonly string[]>,
  drivers: Readonly<Record<string, { readonly group: string }>>,
  places: ReadonlyMap<string, string> | ReadonlySet<string>,
  groups: Readonly<Record<string, readonly string[]>>,
): string[] {
  return Object.entries(drivers).flatMap(([name, { group }]) => {
    const reached = (reach.get(name) ?? []).filter((key) => places.has(key));
    const own = groups[group] ?? [];

    return reached.length === 0
      ? [`${name}: its call reaches no place`]
      : reached
          .filter((key) => !own.includes(key))
          .map((key) => `${name}: its call reaches ${key}, outside its group`);
  });
}

/** The readers' probe: a class the net reader judges — two methods netted, three not — and a shape that breaks each premise a reason rests on. */
const NET_PROBE = path.join(
  REPO_ROOT,
  "packages/core/src/handed-promise-net-probe.ts",
);

/** What a reader records at `line` of the probe. */
const probeAt = (line: number, what: string): string =>
  `${repoPath(NET_PROBE)}:${String(line)} ${what}`;

const NET_PROBE_TEXT = `
import { reportUnawaited } from "./utils/reportUnhandled";
import { RouterError } from "./RouterError";

declare const source: Promise<unknown>;
declare const logger: never;

export class Probe {
  netted(): Promise<unknown> {
    return reportUnawaited(source, logger, "probe", "Unexpected probe error");
  }
  delegated(): Promise<unknown> {
    return this.netted();
  }
  bare(): Promise<unknown> {
    return Promise.reject(new Error("bare"));
  }
  async wrapped(): Promise<unknown> {
    return this.netted();
  }
  branched(held: boolean): Promise<unknown> {
    if (held) {
      return source;
    }

    return this.netted();
  }
}

export function leave(handler: () => unknown): () => unknown {
  return () => Promise.resolve(handler());
}

class OwnStream extends ReadableStream<Uint8Array> {}

export function stream(): ReadableStream<Uint8Array> {
  return new OwnStream();
}

export function shaped(): { run(): unknown } {
  return { run: () => 1 };
}

export function write(value: unknown, sink: (each: unknown) => void): void {
  sink(value);
  sink(Promise.resolve(value));
}

export const raised = new RouterError("PROBE", { pending: Promise.resolve(1) });

export interface Gate {
  readonly onProbe: () => unknown;
  readonly onNobody: () => unknown;
}

export const heard = (gate: Gate): unknown => gate.onProbe();
`;

/** A declaration of the readers' probe, as a premise's read takes it. */
function probeFound(program: ts.Program, name: string): Found {
  const node = nodesOf(fileOf(program, repoPath(NET_PROBE))).find(
    (each) =>
      (ts.isFunctionDeclaration(each) || ts.isVariableDeclaration(each)) &&
      each.name !== undefined &&
      ts.isIdentifier(each.name) &&
      each.name.text === name,
  );

  if (node === undefined) {
    throw new Error(`the probe declares no ${name}`);
  }

  return { node, program };
}

// ===========================================================================
// The reasons the tables of declarations set aside rest on
// ===========================================================================

/** A file of `program`, by its own path from the root: a shared file whatever symlink the program read it through. */
function fileOf(program: ts.Program, file: string): ts.SourceFile {
  const found = program
    .getSourceFiles()
    .find((source) => repoPath(source.fileName) === file);

  if (found === undefined) {
    throw new Error(`no program read ${file}`);
  }

  return found;
}

/**
 * The properties of the object literals under `prefix` that each literal's
 * contextual type gives a member declared at one of `keys`.
 */
function literalMembers(
  program: ts.Program,
  prefix: string,
  name: string,
  keys: ReadonlySet<string>,
): (ts.PropertyAssignment | ts.MethodDeclaration)[] {
  const checker = program.getTypeChecker();

  return program
    .getSourceFiles()
    .filter(
      (source) =>
        repoPath(source.fileName).startsWith(prefix) &&
        source.text.includes(name),
    )
    .flatMap((source) => nodesOf(source))
    .filter(
      (node): node is ts.PropertyAssignment | ts.MethodDeclaration =>
        (ts.isPropertyAssignment(node) || ts.isMethodDeclaration(node)) &&
        ts.isObjectLiteralExpression(node.parent) &&
        nameText(node.name) === name,
    )
    .filter((node) => {
      const type = checker.getContextualType(
        node.parent as ts.ObjectLiteralExpression,
      );
      const member =
        type === undefined ? undefined : checker.getPropertyOfType(type, name);

      return (member?.declarations ?? []).some((each) => keys.has(keyOf(each)));
    });
}

/** `info` of each literal a `NavigationMeta` types. */
function navigationInfo(program: ts.Program): ts.Expression[] {
  return literalMembers(
    program,
    "packages/navigation-plugin/src/",
    "info",
    new Set(["packages/navigation-plugin/src/types.ts#NavigationMeta.info"]),
  ).flatMap((node) =>
    ts.isPropertyAssignment(node) ? [node.initializer] : [],
  );
}

/** What the RSC action plugin asserts to be the `RscActionResult` it writes. */
function rscActionResults(program: ts.Program): ts.Expression[] {
  const checker = program.getTypeChecker();

  return nodesOf(
    fileOf(program, "packages/rsc-server-plugin/src/actionFactory.ts"),
  ).flatMap((node) => {
    if (!ts.isAsExpression(node)) {
      return [];
    }

    const type = checker.getTypeFromTypeNode(node.type);

    return ((type.aliasSymbol ?? type.getSymbol())?.declarations ?? []).some(
      (each) =>
        keyOf(each) ===
        "packages/rsc-server-plugin/src/types.ts#RscActionResult",
    )
      ? [node.expression]
      : [];
  });
}

/** What the loader plugin writes through its data claim. */
function loaderData(program: ts.Program): ts.Expression[] {
  return nodesOf(
    fileOf(program, "shared/ssr/createSsrLoaderPlugin.ts"),
  ).flatMap((node) =>
    ts.isCallExpression(node) &&
    ts.isPropertyAccessExpression(node.expression) &&
    node.expression.name.text === "write" &&
    node.expression.expression.getText() === "dataClaim"
      ? node.arguments.slice(1, 2)
      : [],
  );
}

/** What `server.ts` passes the application's function it holds under `name`. */
function serverArguments(
  name: string,
): (program: ts.Program) => ts.Expression[] {
  return (program) =>
    nodesOf(fileOf(program, "packages/ssr-data-plugin/src/server.ts")).flatMap(
      (node) =>
        ts.isCallExpression(node) &&
        ts.isIdentifier(node.expression) &&
        node.expression.text === name
          ? [...node.arguments]
          : [],
    );
}

/**
 * Whether `expression` is a value the router read rather than one it made: a
 * member of a binding, an awaited value, a parameter, or a `const` holding
 * one of those or what a parameter — a function the application passed —
 * returned.
 */
function isRead(
  checker: ts.TypeChecker,
  expression: ts.Expression,
  depth = 0,
): boolean {
  const value = unwrap(expression);

  if (
    ts.isAwaitExpression(value) ||
    ts.isPropertyAccessExpression(value) ||
    ts.isElementAccessExpression(value)
  ) {
    return true;
  }

  const declaration = ts.isIdentifier(value)
    ? checker.getSymbolAtLocation(value)?.valueDeclaration
    : undefined;

  if (declaration === undefined || depth > MAX_DEPTH) {
    return false;
  }

  if (ts.isParameter(declaration)) {
    return true;
  }

  const held =
    ts.isVariableDeclaration(declaration) &&
    declaration.initializer !== undefined
      ? unwrap(declaration.initializer)
      : undefined;
  const callee =
    held !== undefined && ts.isCallExpression(held)
      ? checker.getSymbolAtLocation(unwrap(held.expression))?.valueDeclaration
      : undefined;

  return (
    held !== undefined &&
    (isRead(checker, held, depth + 1) ||
      (callee !== undefined && ts.isParameter(callee)))
  );
}

/** What breaks a `passed on` premise: a site that writes a value the router made, or no site at all. */
function passedOn(
  found: Found,
  sites: (program: ts.Program) => readonly ts.Expression[],
): string[] {
  const checker = found.program.getTypeChecker();
  const written = sites(found.program);

  return written.length === 0
    ? ["no site writes it"]
    : written
        .filter((expression) => !isRead(checker, expression))
        .map(
          (expression) =>
            `${lineOf(expression)} writes ${flat(expression.getText())}`,
        );
}

/** What the listener `found` returns, besides nothing and what its handler — its first parameter — returned. */
function handlersOnly(found: Found): string[] {
  const { node } = found;
  const checker = found.program.getTypeChecker();

  if (!hasBody(node)) {
    return ["no function body"];
  }

  const handler = node.parameters[0];
  const own =
    handler === undefined
      ? undefined
      : checker.getSymbolAtLocation(handler.name);
  const listeners = returnsOf(node).map((each) =>
    each === undefined ? undefined : unwrap(each),
  );

  if (
    listeners.length === 0 ||
    listeners.some((each) => each === undefined || !hasBody(each))
  ) {
    return [`${lineOf(node)} returns no listener`];
  }

  return listeners
    .flatMap((listener) =>
      listener !== undefined && hasBody(listener) ? returnsOf(listener) : [],
    )
    .filter((returned): returned is ts.Expression => {
      const call = returned === undefined ? undefined : unwrap(returned);

      return (
        returned !== undefined &&
        !(
          call !== undefined &&
          ts.isCallExpression(call) &&
          own !== undefined &&
          checker.getSymbolAtLocation(unwrap(call.expression)) === own
        )
      );
    })
    .map(
      (returned) => `${lineOf(returned)} returns ${flat(returned.getText())}`,
    );
}

/** What reads the listener `key` declares outside an argument of core's `subscribeLeave`, or that nothing reads it. */
function outsideLeave(key: string, programs: readonly ts.Program[]): string[] {
  const [file = "", symbol = ""] = key.split("#", 2);
  const [owner = "", member = ""] = symbol.split(".", 2);
  const reads = programs
    .filter(
      (program) =>
        program.getSourceFile(path.join(REPO_ROOT, file)) !== undefined,
    )
    .flatMap((program) => {
      const checker = program.getTypeChecker();
      const anchor = memberOf(program, file, owner, member);

      return program
        .getSourceFiles()
        .filter((source) => source.text.includes(member))
        .flatMap((source) => nodesOf(source))
        .filter(
          (node): node is ts.Identifier =>
            ts.isIdentifier(node) &&
            node.text === member &&
            node.parent !== anchor &&
            readsMember(checker, node, anchor),
        )
        .map((node) => ({ node, checker }));
    });

  return reads.length === 0
    ? ["nobody reads it"]
    : reads
        .filter(({ node, checker }) => !isLeaveArgument(checker, node))
        .map(
          ({ node }) => `${lineOf(node)} reads ${flat(node.parent.getText())}`,
        );
}

/** Whether `node` is in an argument of a call of core's `subscribeLeave`. */
function isLeaveArgument(checker: ts.TypeChecker, node: ts.Node): boolean {
  const call = ts.findAncestor(
    node,
    (each): each is ts.CallExpression =>
      ts.isCallExpression(each) &&
      calleesOf(checker, each).some((callee) =>
        keyOf(callee).endsWith("#Router.subscribeLeave"),
      ),
  );

  return call?.arguments.some((each) => each.pos <= node.pos) ?? false;
}

/** What the function `found` returns besides an instance of a platform class. */
function platformMade(found: Found): string[] {
  const { node } = found;
  const checker = found.program.getTypeChecker();
  const returns = hasBody(node) ? returnsOf(node) : [];

  if (returns.length === 0) {
    return [`${lineOf(node)} returns nothing`];
  }

  return returns
    .filter((returned) => {
      const made = returned === undefined ? undefined : unwrap(returned);

      return !(
        made !== undefined &&
        ts.isNewExpression(made) &&
        isLibrarySymbol(checker.getSymbolAtLocation(made.expression))
      );
    })
    .map(
      (returned) =>
        `${lineOf(returned ?? node)} returns ${flat(returned?.getText() ?? "nothing")}`,
    );
}

/** The type `found` hands out — a function's result, a member's value — when no library declares it. */
function libraryTyped(found: Found): string[] {
  const { node } = found;
  const checker = found.program.getTypeChecker();
  const signature = ts.isFunctionLike(node)
    ? checker.getSignatureFromDeclaration(node)
    : undefined;
  const type =
    signature === undefined
      ? checker.getTypeAtLocation(node)
      : checker.getReturnTypeOfSignature(signature);

  return isLibrarySymbol(type.aliasSymbol ?? type.getSymbol())
    ? []
    : [`${lineOf(node)} is typed ${checker.typeToString(type)}`];
}

/** Whether core dispatches the plugin hook `key` names: a key of `EVENTS_MAP`, or a call of it in core's sources. */
function coreCalls(found: Found, key: string): string[] {
  const { program } = found;
  const checker = program.getTypeChecker();
  const hook = key.slice(key.lastIndexOf(".") + 1);
  const map = nodesOf(
    fileOf(
      program,
      "packages/core/src/namespaces/PluginsNamespace/constants.ts",
    ),
  ).find(
    (node): node is ts.VariableDeclaration =>
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.name.text === "EVENTS_MAP",
  );
  const dispatched =
    map === undefined
      ? []
      : checker
          .getPropertiesOfType(checker.getTypeAtLocation(map.name))
          .map((property) => property.getName());
  const called = program
    .getSourceFiles()
    .filter(
      (source) =>
        repoPath(source.fileName).startsWith("packages/core/src/") &&
        source.text.includes(hook),
    )
    .flatMap((source) => nodesOf(source))
    .some(
      (node) =>
        ts.isCallExpression(node) &&
        calleesOf(checker, node).some((each) => keyOf(each) === key),
    );

  return dispatched.includes(hook) || called
    ? []
    : [`core neither dispatches nor calls ${hook}`];
}

/** The `RouterError`s the packages' sources raise with a field the checker types a promise, or none raised with fields. */
function promisingFields(programs: readonly ts.Program[]): string[] {
  const read = new Set<string>();
  const raised = programs.flatMap((program) => {
    const walk: Walk = {
      program,
      checker: program.getTypeChecker(),
      census: emptyCensus(),
      results: new Map(),
      parameters: new Map(),
      queue: [],
      handedOut: new Set(),
    };
    const fresh = program.getSourceFiles().filter((source) => {
      const file = repoPath(source.fileName);
      const reads =
        !isLibraryFile(source.fileName) &&
        !read.has(file) &&
        source.text.includes("RouterError(");

      read.add(file);

      return reads;
    });

    return fresh.flatMap((source) =>
      raisedWithFields(walk.checker, source).map((each) => ({ ...each, walk })),
    );
  });

  return raised.length === 0
    ? ["no RouterError raised with fields"]
    : raised.flatMap(({ node, fields, walk }) =>
        walk.checker
          .getPropertiesOfType(walk.checker.getTypeAtLocation(fields))
          .filter(
            (property) =>
              promiseOf(
                walk,
                walk.checker.getTypeOfSymbolAtLocation(property, fields),
              ) !== undefined,
          )
          .map((property) => `${lineOf(node)} raises ${property.getName()}`),
      );
}

/** Each `new RouterError(code, fields)` of `source`, with its fields' argument. */
function raisedWithFields(
  checker: ts.TypeChecker,
  source: ts.SourceFile,
): { readonly node: ts.NewExpression; readonly fields: ts.Expression }[] {
  return nodesOf(source).flatMap((node) => {
    const fields = ts.isNewExpression(node) ? node.arguments?.[1] : undefined;
    const raises =
      ts.isNewExpression(node) &&
      (
        resolved(checker, checker.getSymbolAtLocation(node.expression))
          ?.declarations ?? []
      ).some(
        (each) =>
          keyOf(each) === "packages/core/src/RouterError.ts#RouterError",
      );

    return fields !== undefined && raises && ts.isNewExpression(node)
      ? [{ node, fields }]
      : [];
  });
}

/** The read a premise of the code takes, at collection: `[]` when what it rests on holds. */
function premiseRead(
  key: string,
  premise: Premise,
  found: Found | undefined,
  programs: readonly ts.Program[],
): string[] | undefined {
  if (premise.read === "fields") {
    return promisingFields(programs);
  }

  if (premise.read === "handed back" || premise.read === "adopts") {
    return undefined;
  }

  if (found === undefined) {
    return ["the walk does not find it"];
  }

  switch (premise.read) {
    case "handler's": {
      return handlersOnly(found);
    }
    case "router's": {
      return outsideLeave(key, programs);
    }
    case "platform's": {
      return platformMade(found);
    }
    case "library's": {
      return libraryTyped(found);
    }
    case "core calls": {
      return coreCalls(found, key);
    }
    case "passed on": {
      return passedOn(found, premise.sites);
    }
  }
}

/** What a route the router hands back carries at `member`, when it is not what the application defined. */
function handedBack(
  member: string,
  own: unknown = (): (() => boolean) => () => true,
): string[] {
  const router = createRouter([{ name: "home", path: "/" }]);
  const routes = getRoutesApi(router);
  const handed: unknown[] = [];

  routes.subscribeChanges((event) => {
    handed.push(...Object.values(event).flat());
  });
  routes.add({ name: "probe", path: "/probe", [member]: own });
  handed.push(routes.get("probe"));
  routes.remove("probe");

  const handedRoutes = handed.filter(
    (each): each is Readonly<Record<string, unknown>> =>
      typeof each === "object" && each !== null && "name" in each,
  );

  return handedRoutes.length === 0
    ? ["no door hands the route back"]
    : handedRoutes
        .filter((route) => route[member] !== undefined && route[member] !== own)
        .map(
          (route) =>
            `${String(route.name)} carries ${describeValue(route[member])}`,
        );
}

/** What `adoptThenable` hands back that its caller did not hand it: a promise for a value no thenable, or another settlement. */
async function adoptsOnly(): Promise<string[]> {
  const reason = new Error("its own");
  const problems = [
    undefined,
    null,
    0,
    "then",
    {},
    // eslint-disable-next-line unicorn/no-thenable -- a `then` that is no function makes no thenable: the shape under test
    { then: 1 },
    () => 1,
  ]
    .filter((value) => adoptThenable(value) !== undefined)
    .map((value) => `a promise for ${describeValue(value)}`);
  const settled = await adoptThenable(lateRejecting(reason))?.then(
    () => "a value",
    (error: unknown) => error,
  );

  return settled === reason
    ? problems
    : [
        ...problems,
        `a thenable that rejects settles as ${describeValue(settled)}`,
      ];
}

// ===========================================================================
// The fixture: one place per spelling, run through the same walk
// ===========================================================================

const FIXTURE = path.join(
  REPO_ROOT,
  "packages/core/src/handed-promise-fixture.ts",
);

const FIXTURE_TEXT = `
import { getPluginApi } from "./api";
import type { PluginFactory, Router, State } from "./types";

export class Relay {
  async go(router: Router) {
    return router.navigate("home");
  }
}

export function relay(router: Router) {
  return router.start("/");
}

export function chained(router: Router) {
  return router.navigate("home").then((state) => state.name);
}

export function handle(router: Router) {
  return { done: router.navigate("home") };
}

export function each(router: Router, callback: (pending: Promise<State>) => void): void {
  callback(router.navigate("home"));
}

export function extension(): PluginFactory {
  return (router) => {
    const api = getPluginApi(router);
    const extend = api.extendRouter;
    const { extendRouter } = api;

    api.extendRouter({ jump: () => router.navigate("home"), name: () => "jump" });
    extend({ leap: () => router.navigate("home") });
    extendRouter({ hop: () => router.navigate("home") });

    return {};
  };
}

export function table(router: Router): Record<string, Promise<State>> {
  return { home: router.navigate("home") };
}

export interface Scope extends AsyncDisposable {
  readonly id: string;
}

export function scope(): Scope {
  return { id: "scope", [Symbol.asyncDispose]: () => Promise.resolve() };
}

export function accessor(router: Router) {
  return () => router.navigate("home");
}

export async function* states(router: Router) {
  yield await router.navigate("home");
}

/** export function inComment(): Promise<void> */
export function takes(pending: Promise<State>): void {
  void pending;
}
`;

// ===========================================================================
// The battery of core's places
// ===========================================================================

interface Env extends PolicyEnv {
  readonly router: Router;
}

/** A router whose logger writes each line as the harness's cells print it. */
function createEnv(): Env {
  const lines: string[] = [];
  const router = createRouter(
    [
      { name: "home", path: "/" },
      { name: "admin", path: "/admin" },
    ],
    { defaultRoute: "admin", logger: linesLogger(lines) },
  );

  return { router, lines };
}

const NAVIGATION_LINE = "error [router] Unexpected navigation error";
const START_LINE = "error [router.start] Unexpected start error";

/** An outcome of the call a place makes, and how a cell reaches it. */
interface Outcome {
  readonly name: string;
  /** Brings the router to where the call is made, the outcome arranged. */
  readonly arrange: (router: Router) => Promise<void> | void;
  /** The call that reaches the outcome, where the place's own call does not. */
  readonly call?: (router: Router) => Promise<unknown>;
  /** What the promise rejects with, as a cell prints it. */
  readonly rejection: string;
  /** The one line an unawaited promise leaves, for an outcome core does not expect. */
  readonly line?: string;
}

const refuseAdmin = (router: Router): void => {
  getLifecycleApi(router).addActivateGuard("admin", () => () => false);
};

/** The outcomes of a navigation of core's `navigate` family. */
const NAVIGATION_OUTCOMES: readonly Outcome[] = [
  {
    name: "a canActivate guard refuses",
    arrange: async (router) => {
      await router.start("/");
      refuseAdmin(router);
    },
    rejection: errorCodes.CANNOT_ACTIVATE,
  },
  {
    name: "the router has not started",
    arrange: () => undefined,
    rejection: errorCodes.ROUTER_NOT_STARTED,
  },
  {
    name: "a leave listener rejects unexpectedly",
    arrange: async (router) => {
      await router.start("/");
      router.subscribeLeave(() => Promise.reject(new Error("leave failed")));
    },
    rejection: "Error: leave failed",
    line: `${NAVIGATION_LINE} — Error: leave failed`,
  },
];

/** What `reportUnawaited`'s source rejects with, per router of a cell. */
const SOURCE_REJECTIONS = new WeakMap<Router, unknown>();

/** A place of core's and the call that hands its promise out. */
interface Driver {
  readonly group: string;
  readonly call: (router: Router) => Promise<unknown>;
  readonly outcomes: readonly Outcome[];
}

const DRIVERS: Readonly<Record<string, Driver>> = {
  "router.start()": {
    group: "router.start()",
    call: (router) => router.start("/admin"),
    outcomes: [
      {
        name: "a canActivate guard refuses",
        arrange: refuseAdmin,
        rejection: errorCodes.CANNOT_ACTIVATE,
      },
      {
        name: "the router has started already",
        arrange: async (router) => {
          await router.start("/");
        },
        rejection: errorCodes.ROUTER_ALREADY_STARTED,
      },
      {
        name: "a start interceptor throws",
        arrange: (router) => {
          getPluginApi(router).addInterceptor("start", () => {
            throw new Error("start failed");
          });
        },
        rejection: "Error: start failed",
        line: `${START_LINE} — Error: start failed`,
      },
    ],
  },
  "router.navigate()": {
    group: "router.navigate()",
    call: (router) => router.navigate("admin"),
    outcomes: [
      ...NAVIGATION_OUTCOMES,
      {
        name: "a params getter throws",
        arrange: async (router) => {
          await router.start("/");
        },
        call: (router) =>
          router.navigate("admin", {
            get id(): string {
              throw new Error("getter failed");
            },
          }),
        rejection: "Error: getter failed",
        line: `${NAVIGATION_LINE} — Error: getter failed`,
      },
    ],
  },
  "getNavigator(router).navigate()": {
    group: "router.navigate()",
    call: (router) => getNavigator(router).navigate("admin"),
    outcomes: NAVIGATION_OUTCOMES,
  },
  "router.navigateToDefault()": {
    group: "router.navigateToDefault()",
    call: (router) => router.navigateToDefault(),
    outcomes: NAVIGATION_OUTCOMES,
  },
  "PluginApi.navigateToState()": {
    group: "PluginApi.navigateToState()",
    call: (router) => {
      const api = getPluginApi(router);

      return api.navigateToState(api.makeState("admin", {}));
    },
    outcomes: NAVIGATION_OUTCOMES,
  },
  "PathReading.navigate()": {
    group: "PathReading.navigate()",
    call: (router) => getPluginApi(router).readPath("/admin").navigate(),
    outcomes: [
      ...NAVIGATION_OUTCOMES,
      {
        name: "a canDeactivate guard refuses the not-found page",
        arrange: async (router) => {
          await router.start("/");
          getLifecycleApi(router).addDeactivateGuard("home", () => () => false);
        },
        call: (router) => getPluginApi(router).readPath("/nowhere").navigate(),
        rejection: errorCodes.CANNOT_DEACTIVATE,
      },
      {
        name: "a canDeactivate guard of the not-found page throws",
        arrange: async (router) => {
          await router.start("/");
          getLifecycleApi(router).addDeactivateGuard("home", () => () => {
            throw new Error("guard failed");
          });
        },
        call: (router) => getPluginApi(router).readPath("/nowhere").navigate(),
        rejection: "Error: guard failed",
        line: `${NAVIGATION_LINE} — Error: guard failed`,
      },
      {
        name: "reading the address throws",
        arrange: async (router) => {
          await router.start("/");
          getRoutesApi(router).add({
            name: "refusing",
            path: "/refusing/:id",
            decodeParams: () => {
              throw new Error("decode failed");
            },
          });
        },
        call: (router) =>
          getPluginApi(router).readPath("/refusing/1").navigate(),
        rejection: "Error: decode failed",
        line: `${NAVIGATION_LINE} — Error: decode failed`,
      },
    ],
  },
  "reportUnawaited()": {
    group: "reportUnawaited()",
    call: (router) =>
      reportUnawaited(
        Promise.reject(SOURCE_REJECTIONS.get(router)),
        getPluginApi(router).logger,
        "census",
        "Unexpected census error",
      ),
    outcomes: [
      {
        name: "the source rejects with a refusal",
        arrange: (router) => {
          SOURCE_REJECTIONS.set(
            router,
            new RouterError(errorCodes.CANNOT_ACTIVATE),
          );
        },
        rejection: errorCodes.CANNOT_ACTIVATE,
      },
      {
        name: "the source rejects with an error",
        arrange: (router) => {
          SOURCE_REJECTIONS.set(router, new Error("source failed"));
        },
        rejection: "Error: source failed",
        line: "error [census] Unexpected census error — Error: source failed",
      },
    ],
  },
};

const CORE_CELLS = Object.entries(DRIVERS).flatMap(([place, driver]) =>
  driver.outcomes.map((outcome) => ({
    place,
    driver,
    outcome,
    name: outcome.name,
    left: outcome.line === undefined ? "nothing" : "one line",
  })),
);

// ===========================================================================
// The harness
// ===========================================================================

/** The module of the harness a place outside core is driven through. */
const HARNESS = "packages/core/tests/helpers/handedPromiseCells.ts";

const HARNESS_NAME = "handedPromiseCells";

/** The harness, keyed as the census keys a declaration. */
const HARNESS_KEY = `${HARNESS}#${HARNESS_NAME}`;

/** A file the reader can read: a TypeScript or JavaScript module, no declaration file. */
const READABLE = /(?<!\.d)\.[cm]?[jt]sx?$/u;

/** A call of the harness: where it is, the group it names, what its call reaches, and what keeps it from counting. */
interface HarnessCall {
  readonly at: string;
  readonly file: string;
  readonly place: string | undefined;
  /** The keys of the declarations the place's call reaches: the callee of the call its arrow returns. */
  readonly reach: readonly string[];
  readonly problems: readonly string[];
}

interface HarnessRead {
  readonly calls: readonly HarnessCall[];
  /** `file:line` of a reference to the harness that is neither an import nor a call, or of its name bound to anything else. */
  readonly unread: readonly string[];
}

/** The call `call` makes of the harness, as the census reads it. */
function harnessCallOf(
  checker: ts.TypeChecker,
  call: ts.CallExpression,
  focused: boolean,
): HarnessCall {
  const at = lineOf(call);
  const file = repoPath(call.getSourceFile().fileName);
  const problems: string[] = [];
  const [argument, ...rest] = call.arguments;
  const spec = argument === undefined ? undefined : unwrap(argument);

  if (focused) {
    problems.push(
      "its file focuses a block or a cell, so the harness's cells do not run",
    );
  }

  if (
    !ts.isExpressionStatement(call.parent) ||
    !ts.isSourceFile(call.parent.parent)
  ) {
    problems.push("it is no statement at the top level of its file");
  }

  if (
    spec === undefined ||
    rest.length > 0 ||
    !ts.isObjectLiteralExpression(spec)
  ) {
    return {
      at,
      file,
      place: undefined,
      reach: [],
      problems: [...problems, "its argument is no object literal"],
    };
  }

  const properties = new Map(
    spec.properties.flatMap((property) =>
      ts.isPropertyAssignment(property) && ts.isIdentifier(property.name)
        ? [[property.name.text, unwrap(property.initializer)] as const]
        : [],
    ),
  );
  const place = properties.get("place");
  const arrow = properties.get("call");
  const returned =
    arrow !== undefined && ts.isArrowFunction(arrow) && !ts.isBlock(arrow.body)
      ? unwrap(arrow.body)
      : undefined;
  const placed =
    place !== undefined && ts.isStringLiteralLike(place)
      ? place.text
      : undefined;

  if (properties.size !== spec.properties.length) {
    problems.push("its argument holds a property the census does not read");
  }

  if (placed === undefined) {
    problems.push("its place is no string literal");
  }

  if (returned === undefined || !ts.isCallExpression(returned)) {
    problems.push("its call is no arrow that returns a call");
  }

  return {
    at,
    file,
    place: placed,
    reach:
      returned !== undefined && ts.isCallExpression(returned)
        ? [...new Set(calleesOf(checker, returned).map((node) => keyOf(node)))]
        : [],
    problems,
  };
}

/**
 * What the identifier `node` is to the reader: a call of the harness, a name
 * an import binds to it, a reference it does not read, or none of the
 * harness's — `undefined`. The harness's own name bound to anything else is
 * unread: a call through it is one the reader does not see.
 */
function harnessReferenceOf(
  checker: ts.TypeChecker,
  node: ts.Identifier,
  focused: boolean,
): HarnessCall | "import" | "unread" | undefined {
  const declarations =
    resolved(checker, checker.getSymbolAtLocation(node))?.declarations ?? [];

  if (declarations.every((declaration) => keyOf(declaration) !== HARNESS_KEY)) {
    return node.text === HARNESS_NAME ? "unread" : undefined;
  }

  if (ts.isImportSpecifier(node.parent)) {
    return "import";
  }

  const callee =
    ts.isPropertyAccessExpression(node.parent) && node.parent.name === node
      ? node.parent
      : node;

  return ts.isCallExpression(callee.parent) &&
    callee.parent.expression === callee
    ? harnessCallOf(checker, callee.parent, focused)
    : "unread";
}

/**
 * The harness calls of `files` in `program`, read by symbol: the harness under
 * its own name, an import's alias or a namespace's member. A reference that is
 * neither an import nor a call — a re-export, a value — is unread.
 */
function harnessIn(program: ts.Program, files: readonly string[]): HarnessRead {
  const checker = program.getTypeChecker();
  const calls: HarnessCall[] = [];
  const unread: string[] = [];

  for (const file of files) {
    const source = program.getSourceFile(path.join(REPO_ROOT, file));

    if (source === undefined) {
      throw new Error(`${file}: the program of its package reads no such file`);
    }

    const nodes = nodesOf(source);
    const focused = focuses(source);
    const names = new Set([
      HARNESS_NAME,
      ...nodes.flatMap((node) =>
        ts.isImportSpecifier(node) &&
        (node.propertyName ?? node.name).text === HARNESS_NAME
          ? [node.name.text]
          : [],
      ),
    ]);

    for (const node of nodes) {
      const reference =
        ts.isIdentifier(node) && names.has(node.text)
          ? harnessReferenceOf(checker, node, focused)
          : undefined;

      if (reference === "unread") {
        unread.push(lineOf(node));
      } else if (typeof reference === "object") {
        calls.push(reference);
      }
    }
  }

  return { calls, unread };
}

/**
 * The harness calls of the packages' tests: the tracked test files that name
 * the harness, read in a program of their package's own options. `consumers`
 * are the packages, core aside, whose program reaches the harness.
 */
function harnessRead(
  files: readonly string[],
): HarnessRead & { readonly consumers: readonly string[] } {
  const reads = [
    ...new Set(files.map((file) => file.split("/").slice(0, 2).join("/"))),
  ].map((directory) => {
    const own = files.filter((file) => file.startsWith(`${directory}/`));
    const options = optionsOf(path.join(REPO_ROOT, directory));
    const program = ts.createProgram({
      rootNames: own.map((file) => path.join(REPO_ROOT, file)),
      options,
      host: hostOf(options),
    });

    return {
      directory,
      read: harnessIn(program, own),
      reaches:
        program.getSourceFile(path.join(REPO_ROOT, HARNESS)) !== undefined,
    };
  });

  return {
    calls: reads.flatMap(({ read }) => read.calls),
    unread: reads.flatMap(({ read }) => read.unread),
    consumers: reads.flatMap(({ directory, reaches }) =>
      reaches && directory !== "packages/core" ? [directory] : [],
    ),
  };
}

/**
 * What keeps the harness calls of `read` from driving the places they name: a
 * reference the reader does not read, a call it cannot read, a group the census
 * does not pin, a file its package's run leaves out, and a call that reaches no
 * place of its group or one of another.
 */
function harnessVerdict(
  read: HarnessRead,
  listed: ReadonlySet<string>,
  places: ReadonlyMap<string, string> | ReadonlySet<string>,
  groups: Readonly<Record<string, readonly string[]>>,
): string[] {
  const bound = read.calls.flatMap((call) =>
    call.problems.length === 0 &&
    call.place !== undefined &&
    Object.hasOwn(groups, call.place)
      ? [{ ...call, place: call.place }]
      : [],
  );

  return [
    ...read.unread.map(
      (at) => `${at}: a reference to the harness the reader does not read`,
    ),
    ...read.calls.flatMap((call) => [
      ...call.problems.map((problem) => `${call.at}: ${problem}`),
      ...(call.place === undefined || Object.hasOwn(groups, call.place)
        ? []
        : [`${call.at}: ${call.place} is no pinned group`]),
      ...(listed.has(call.file)
        ? []
        : [`${call.at}: its package's run leaves the file out`]),
    ]),
    ...bindingOf(
      new Map(bound.map((call) => [call.at, call.reach])),
      Object.fromEntries(bound.map((call) => [call.at, { group: call.place }])),
      places,
      groups,
    ),
  ];
}

/** The tasks of a package that can read its tests, `type-check:tests` aside. */
const HARNESS_TASKS = ["lint", "test", "type-check"];

/** A package's own `turbo.json`, as far as the inputs of its tasks go. */
interface TurboConfig {
  readonly tasks?: Readonly<
    Record<string, { readonly inputs?: readonly string[] } | undefined>
  >;
}

/**
 * What the own `turbo.json` of the package in `directory` lacks for the
 * harness: the harness in the inputs of each task that can read its tests —
 * `HARNESS_TASKS`, and `type-check:tests` where the package has the script —
 * beside `$TURBO_EXTENDS$`, which keeps the inputs the task inherits. A task's
 * key holds no test of core's, so without the input an edit of the harness
 * leaves every consumer's key as it was.
 */
function harnessInputsOf(
  directory: string,
  turbo: TurboConfig | undefined,
  scripts: Readonly<Record<string, string>>,
): string[] {
  const input = path.relative(
    path.join(REPO_ROOT, directory),
    path.join(REPO_ROOT, HARNESS),
  );
  const tasks = [
    ...HARNESS_TASKS,
    ...(Object.hasOwn(scripts, "type-check:tests") ? ["type-check:tests"] : []),
  ];

  return tasks.flatMap((task) => {
    const inputs = turbo?.tasks?.[task]?.inputs ?? [];

    return inputs.includes(input) && inputs.includes("$TURBO_EXTENDS$")
      ? []
      : [
          `${directory}/turbo.json: task "${task}" does not list ${input} beside $TURBO_EXTENDS$`,
        ];
  });
}

/** The reader's probe: a test file of navigation-plugin reaching the harness in each form the reader judges. */
const HARNESS_PROBE = path.join(
  REPO_ROOT,
  "packages/navigation-plugin/tests/functional/handed-promise-harness-probe.test.ts",
);

const HARNESS_PROBE_TEXT = [
  'import * as harness from "../../../core/tests/helpers/handedPromiseCells";',
  'import { handedPromiseCells, handedPromiseCells as cells } from "../../../core/tests/helpers/handedPromiseCells";',
  'import "../../src";',
  'import type { Router } from "@real-router/core";',
  "interface Env { readonly router: Router; readonly lines: string[] }",
  'const PLACE = "router.traverseToLast()";',
  'const spread = { place: "router.traverseToLast()" };',
  'handedPromiseCells<Env>({ place: "router.traverseToLast()", call: (env) => env.router.traverseToLast("users"), outcomes: [] });',
  'cells<Env>({ place: "router.traverseToLast()", call: (env) => env.router.navigate("users"), outcomes: [] });',
  'harness.handedPromiseCells<Env>({ place: "router.traverseToLast()", call: (env) => env.router.traverseToLast("users").catch(() => undefined), outcomes: [] });',
  'handedPromiseCells<Env>({ place: PLACE, call: (env) => env.router.traverseToLast("users"), outcomes: [] });',
  'handedPromiseCells<Env>({ place: "router.traverseToLast()", call: (env) => { return env.router.traverseToLast("users"); }, outcomes: [] });',
  'handedPromiseCells<Env>({ place: "router.goBack()", call: (env) => env.router.traverseToLast("users"), outcomes: [] });',
  'describe("a block", () => { handedPromiseCells<Env>({ place: "router.traverseToLast()", call: (env) => env.router.traverseToLast("users"), outcomes: [] }); });',
  'handedPromiseCells<Env>({ ...spread, call: (env) => env.router.traverseToLast("users"), outcomes: [] });',
  "const alias = handedPromiseCells;",
  'export { handedPromiseCells as again } from "../../../core/tests/helpers/handedPromiseCells";',
  "function shadow(handedPromiseCells: unknown): unknown { return handedPromiseCells; }",
  '// handedPromiseCells({ place: "a comment" });',
  'const mention = "handedPromiseCells";',
].join("\n");

/** The reader's probe of a file that focuses a cell, its harness call otherwise sound. */
const HARNESS_FOCUSED_PROBE = path.join(
  REPO_ROOT,
  "packages/navigation-plugin/tests/functional/handed-promise-harness-focused-probe.test.ts",
);

const HARNESS_FOCUSED_PROBE_TEXT = [
  'import { handedPromiseCells } from "../../../core/tests/helpers/handedPromiseCells";',
  'import "../../src";',
  'import type { Router } from "@real-router/core";',
  "interface Env { readonly router: Router; readonly lines: string[] }",
  'handedPromiseCells<Env>({ place: "router.traverseToLast()", call: (env) => env.router.traverseToLast("users"), outcomes: [] });',
  'it.only("a focused cell", () => {});',
].join("\n");

/** `file:line` of a line of a probe. */
const harnessProbeAt = (probe: string, line: number): string =>
  `${repoPath(probe)}:${String(line)}`;

/** A title of the harness's cells, as `policyCells` gives it. */
const droppedCell = (name: string): string =>
  `${name} — dropped, it leaves its line or nothing, and no unhandled rejection`;

const awaitedCell = (name: string): string =>
  `${name} — awaited, it rejects, and core expects the rejection exactly when no line is named`;

/** An outcome of core's as the harness drives it: on a router `createEnv` builds, the outcome arranged. */
const policyOutcomeOf = (outcome: Outcome): PolicyOutcome<Env> => ({
  name: outcome.name,
  arrange: async () => {
    const env = createEnv();

    await outcome.arrange(env.router);

    return env;
  },
  rejection: outcome.rejection,
  line: outcome.line,
});

const CONTROL_OUTCOMES = NAVIGATION_OUTCOMES.map((outcome) =>
  policyOutcomeOf(outcome),
);

const CONTROL_NAMES = NAVIGATION_OUTCOMES.map((outcome) => outcome.name);

/** The harness's control: `router.navigate()` handed out in a form, and the cells of the harness the form fails. */
const HARNESS_CONTROLS: readonly {
  readonly form: string;
  readonly call: (env: Env) => Promise<unknown>;
  readonly outcomes: readonly PolicyOutcome<Env>[];
  readonly fails: readonly string[];
}[] = [
  {
    form: "the promise as core hands it out",
    call: (env) => env.router.navigate("admin"),
    outcomes: CONTROL_OUTCOMES,
    fails: [],
  },
  {
    form: "an async function that returns it",
    call: async (env) => env.router.navigate("admin"),
    outcomes: CONTROL_OUTCOMES,
    fails: CONTROL_NAMES.map((name) => droppedCell(name)),
  },
  {
    form: "a second net over it",
    call: (env) =>
      reportUnawaited(
        env.router.navigate("admin"),
        getPluginApi(env.router).logger,
        "census",
        "Unexpected census error",
      ),
    outcomes: CONTROL_OUTCOMES,
    fails: [droppedCell("a leave listener rejects unexpectedly")],
  },
  {
    form: "a call that catches its rejection",
    call: (env) => env.router.navigate("admin").catch(() => undefined),
    outcomes: CONTROL_OUTCOMES,
    fails: CONTROL_NAMES.map((name) => awaitedCell(name)),
  },
  {
    form: "a call that throws its refusal",
    call: () => {
      throw new RouterError(errorCodes.CANNOT_ACTIVATE);
    },
    outcomes: CONTROL_OUTCOMES,
    fails: CONTROL_NAMES.flatMap((name) => [
      droppedCell(name),
      awaitedCell(name),
    ]),
  },
  {
    form: "an expected refusal named with a line",
    call: (env) => env.router.navigate("admin"),
    outcomes: CONTROL_OUTCOMES.map((outcome) =>
      outcome.name === "a canActivate guard refuses"
        ? { ...outcome, line: "error [router] a line" }
        : outcome,
    ),
    fails: [
      droppedCell("a canActivate guard refuses"),
      awaitedCell("a canActivate guard refuses"),
    ],
  },
  {
    form: "outcomes without an unexpected rejection",
    call: (env) => env.router.navigate("admin"),
    outcomes: CONTROL_OUTCOMES.filter((outcome) => outcome.line === undefined),
    fails: ["its outcomes hold a rejection core expects and one it does not"],
  },
];

// ===========================================================================
// The collection
// ===========================================================================

/**
 * Every package's program, and what its walk found. Core's entries are walked
 * in each: a package's augmentation of core's `Router` or `StateContext` is a
 * member only the checker of that package's program sees.
 */
function censusOf(
  manifests: readonly Manifest[],
  core: Manifest,
): { readonly census: Census; readonly programs: readonly ts.Program[] } {
  const census = emptyCensus();
  const programs = manifests.map((manifest) => {
    const entries =
      manifest === core ? core.entries : [...manifest.entries, ...core.entries];
    const options = optionsOf(manifest.directory);
    const program = ts.createProgram({
      rootNames: entries,
      options,
      host: hostOf(options),
    });

    walkProgram(program, entries, census);

    return program;
  });

  return { census, programs };
}

/** What the walk and the `extendRouter` search find in the fixture, under core's options. */
function fixtureCensusOf(
  core: Manifest,
  anchorOf: (program: ts.Program) => ts.Node,
): { readonly places: string[]; readonly extensions: Extension[] } {
  const options = optionsOf(core.directory);
  const program = ts.createProgram({
    rootNames: [FIXTURE, ...core.entries],
    options,
    host: hostOf(options, new Map([[FIXTURE, FIXTURE_TEXT]])),
  });
  const census = emptyCensus();
  const own = (file: string): boolean => repoPath(file) === repoPath(FIXTURE);

  // Only the fixture is walked: nothing in its program hands the router out,
  // so a parameter of core's types is a bag of callbacks there, and what the
  // walk finds in core's files is no place of the fixture's.
  walkProgram(program, [FIXTURE], census);

  return {
    places: [...census.places.keys()].filter((key) =>
      key.startsWith(`${repoPath(FIXTURE)}#`),
    ),
    extensions: callsOf([program], anchorOf)
      .filter(({ call }) => own(call.getSourceFile().fileName))
      .flatMap(({ call, checker }) => extensionsOf(program, call, checker)),
  };
}

// ===========================================================================
// The cells
// ===========================================================================

describe("the promises the router hands to the application (#3200)", () => {
  const manifestFiles = tracked(":(glob)packages/*/package.json");
  const manifests = manifestFiles.map((file) => manifestOf(file));
  const core = manifests.find(
    (manifest) => manifest.name === "@real-router/core",
  );

  if (core === undefined) {
    throw new Error("no tracked manifest names @real-router/core");
  }

  const { census, programs } = censusOf(manifests, core);

  const programOf = (name: string): ts.Program => {
    const found = programs[manifests.findIndex((each) => each.name === name)];

    if (found === undefined) {
      throw new Error(`no program for ${name}`);
    }

    return found;
  };
  const anchorIn =
    (member: string) =>
    (program: ts.Program): ts.Node =>
      memberOf(program, PLUGIN_API_FILE, "PluginApi", member);
  const extendCalls = callsOf(programs, anchorIn("extendRouter"));
  const extensions = extendCalls.flatMap(({ call, checker, program }) =>
    extensionsOf(program, call, checker),
  );
  const interceptorCalls = callsOf(programs, anchorIn("addInterceptor")).filter(
    ({ call }) => isStartInterceptor(call),
  );
  const helperSources = helperSourcesOf(manifests, programs);
  const scan = scanTree(helperSources);
  const svelte = tracked(
    ":(glob)packages/*/src/**/*.svelte",
    ":(glob)shared/**/*.svelte",
  );
  const svelteExports = svelte.flatMap((file) =>
    scriptExports(file, readFileSync(path.join(REPO_ROOT, file), "utf8")),
  );
  const ssrUtils = programOf("@real-router/ssr-utils");

  const fixture = fixtureCensusOf(core, anchorIn("extendRouter"));

  const harness = harnessRead(
    tracked(":(glob)packages/*/tests/**").filter(
      (file) =>
        file !== HARNESS &&
        READABLE.test(file) &&
        readFileSync(path.join(REPO_ROOT, file), "utf8").includes(HARNESS_NAME),
    ),
  );
  const harnessFiles = [...new Set(harness.calls.map((call) => call.file))];
  const harnessGroups = harness.calls.flatMap((call) =>
    call.place === undefined ? [] : [call.place],
  );
  const inputProblems = harness.consumers.flatMap((directory) => {
    const manifest = JSON.parse(
      readFileSync(path.join(REPO_ROOT, directory, "package.json"), "utf8"),
    ) as { readonly scripts?: Readonly<Record<string, string>> };
    const turbo = tracked(`${directory}/turbo.json`).map(
      (file) =>
        JSON.parse(
          readFileSync(path.join(REPO_ROOT, file), "utf8"),
        ) as TurboConfig,
    );

    return harnessInputsOf(directory, turbo[0], manifest.scripts ?? {});
  });

  const refs = [
    ...Object.values(BATTERIES).flatMap((battery) => [
      ...battery.silent,
      ...("none" in battery.logged ? [] : battery.logged),
      ...battery.awaited,
    ]),
    V4_CELL,
    COMPLETE_REFUSAL_CELL,
  ];
  const refFiles = [...new Set(refs.map((ref) => ref.file))];
  const cellFiles = new Map(
    refFiles.map((file) => [
      file,
      cellsIn(file, readFileSync(path.join(REPO_ROOT, file), "utf8")),
    ]),
  );
  const packageOf = (file: string): string =>
    file.split("/").slice(0, 2).join("/");
  const runFiles = [...refFiles, ...harnessFiles, LEFT_OUT];
  const listed = new Set(
    [...new Set(runFiles.map((file) => packageOf(file)))].flatMap(
      (directory) => [
        ...listedBy(
          path.join(REPO_ROOT, directory),
          runFiles.filter((file) => packageOf(file) === directory),
        ),
      ],
    ),
  );
  const harnessProblems = harnessVerdict(
    harness,
    listed,
    census.places,
    GROUPS,
  );
  const leftOutTracked = tracked(LEFT_OUT);
  /** The cells of `ref` its file lacks, as a verdict names them. */
  const missingIn = (ref: CellRef): string[] => {
    if (!listed.has(ref.file)) {
      return [`${ref.file} — its package's run leaves it out`];
    }

    const rows = cellFiles.get(ref.file)?.get(ref.title);

    if (rows === undefined) {
      return [`${ref.file} › ${ref.title}`];
    }

    return (ref.rows ?? [])
      .filter((row) => !rows.has(row))
      .map((row) => `${ref.file} › ${ref.title} › ${row}`);
  };
  const missingRefs = refs.flatMap((ref) => missingIn(ref));

  /** A named exception: its reason, and what still holds it — nothing listed. */
  const EXCEPTIONS: readonly {
    readonly group: string;
    readonly reason: string;
    readonly broken: readonly string[];
  }[] = [
    {
      group: "a request scope's dispose()",
      reason: "it cannot reject",
      broken: disposeCannotReject(ssrUtils),
    },
    {
      group: "router.completeHydration()",
      reason:
        "an expected refusal or cancel is one line of the router's logger while the router stays on a state the address does not show (#3234)",
      broken: missingIn(COMPLETE_REFUSAL_CELL),
    },
    {
      group: "hydrateRouter()",
      reason:
        "its body runs under the exported net, not by identity (requirement 1, decision 3)",
      broken: hydrateRouterNet(ssrUtils),
    },
    {
      group: "getStaticPaths()",
      reason: "unsupported: it runs at build time, and every caller awaits it",
      broken: [...scan.dropped, ...scan.unread].filter((at) =>
        at.endsWith(" getStaticPaths()"),
      ),
    },
    {
      group: "withTimeout()",
      reason:
        "unsupported: a loader returns it, and returned there it goes through start()'s net",
      broken: [...scan.dropped, ...scan.unread].filter((at) =>
        at.endsWith(" withTimeout()"),
      ),
    },
    {
      group: "a start interceptor's next()",
      reason:
        "unsupported: an interceptor that drops next() — every interceptor returns or awaits it",
      broken: [
        ...interceptorCalls.flatMap(({ call }) =>
          droppedNextOf(call).map((node) => lineOf(node)),
        ),
        ...scan.droppedNext,
      ],
    },
    {
      group: "an rx observable's async iterator",
      reason:
        "unsupported, not measured: `for await` subscribes to each promise it reads, and no code pulls the iterator by hand",
      broken: scan.iterators.filter(
        (site) =>
          site !==
          "packages/rx/src/RxObservable.ts › RxObservable.[Symbol.asyncIterator]",
      ),
    },
  ];

  const placeKeys = [...census.places.keys()];
  const handedOut = placeKeys.filter(
    (key) => !Object.hasOwn(NOT_HANDED_OUT, key),
  );

  const premiseReads = new Map(
    SET_ASIDE.flatMap(({ key, premise }) => {
      const read = premiseRead(key, premise, census.found.get(key), programs);

      return read === undefined ? [] : [[key, read] as const];
    }),
  );

  const nettedKeys = placeKeys.filter((key) =>
    NETTED_OWNERS.some((owner) => key.startsWith(owner)),
  );
  const net = netOf(census.found, nettedKeys);
  const coreOptions = optionsOf(core.directory);
  const ownProgram = ts.createProgram({
    rootNames: [__filename, NET_PROBE],
    options: coreOptions,
    host: hostOf(coreOptions, new Map([[NET_PROBE, NET_PROBE_TEXT]])),
  });
  const reach = driverReach(ownProgram);
  const driverProblems = bindingOf(reach, DRIVERS, census.places, GROUPS);
  const navigationOptions = optionsOf(
    path.join(REPO_ROOT, "packages/navigation-plugin"),
  );
  const probeRead = harnessIn(
    ts.createProgram({
      rootNames: [HARNESS_PROBE, HARNESS_FOCUSED_PROBE],
      options: navigationOptions,
      host: hostOf(
        navigationOptions,
        new Map([
          [HARNESS_PROBE, HARNESS_PROBE_TEXT],
          [HARNESS_FOCUSED_PROBE, HARNESS_FOCUSED_PROBE_TEXT],
        ]),
      ),
    }),
    [repoPath(HARNESS_PROBE), repoPath(HARNESS_FOCUSED_PROBE)],
  );

  it("the census walks every tracked package, through every entry its exports name", () => {
    // POSITIVE control first: an empty census is also what a broken glob returns.
    expect(manifests.map((manifest) => manifest.name)).toStrictEqual(
      expect.arrayContaining([
        "@real-router/core",
        "@real-router/navigation-plugin",
        "@real-router/react",
        "@real-router/ssr-utils",
        "@real-router/svelte",
      ]),
    );
    expect(
      manifests.flatMap((manifest) =>
        manifest.entries.map((entry) => path.relative(REPO_ROOT, entry)),
      ),
    ).toStrictEqual(
      expect.arrayContaining([
        "packages/core/src/utils.ts",
        "packages/react/src/index.react-server.ts",
        "packages/svelte/src/ssr.ts",
        "packages/ssr-data-plugin/src/server.ts",
      ]),
    );
    expect(programs).toHaveLength(manifestFiles.length);
  });

  it("the places it finds are the pinned declarations, group by group", () => {
    expect(handedOut.toSorted(byText)).toStrictEqual(
      Object.values(GROUPS).flat().toSorted(byText),
    );
  });

  it("every declaration set aside is one it finds, and names why it hands out no promise of the router's", () => {
    expect(SET_ASIDE).toHaveLength(29);
    expect(
      Object.keys(NOT_HANDED_OUT).filter((key) => !census.places.has(key)),
    ).toStrictEqual([]);
  });

  it("a promise only a library's type admits is no place, and the filter sets one aside", () => {
    expect(census.libAlias.size).toBeGreaterThan(0);
    expect(placeKeys.filter((key) => census.libAlias.has(key))).toStrictEqual(
      [],
    );
  });

  it("what the checker types `any` or `unknown` is named, with why it holds no promise of the router's", () => {
    expect([...census.blind].toSorted(byText)).toStrictEqual(
      Object.keys(BLIND).toSorted(byText),
    );
  });

  it.each(SET_ASIDE)(
    "set aside, $key: $reason — what the reason rests on holds",
    async ({ key, premise }) => {
      const broken =
        premiseReads.get(key) ??
        (premise.read === "handed back"
          ? handedBack(premise.member)
          : await adoptsOnly());

      expect(broken).toStrictEqual([]);
    },
  );

  it("an export a library's ambient module types is a Svelte component, and no component's script exports anything", () => {
    expect(
      [...census.ambient.values()].filter(
        (module) => !module.endsWith(".svelte"),
      ),
    ).toStrictEqual([]);
    expect(census.ambient.size).toBeGreaterThan(0);
    expect(svelte.length).toBeGreaterThan(0);
    expect(svelteExports).toStrictEqual([]);
  });

  it("a file of a shared directory is read by its own path, never through a package's symlink", () => {
    const read = [...census.read];

    expect(read.filter((file) => file.startsWith("shared/"))).not.toHaveLength(
      0,
    );
    expect(
      read.filter((file) =>
        /^packages\/[^/]+\/src\/(?:browser-env|dom-utils|shared-ssr)\//u.test(
          file,
        ),
      ),
    ).toStrictEqual([]);
  });

  it("the extendRouter calls are found by symbol, and each key whose function returns a promise is a declared place", () => {
    expect(
      [
        ...new Set(
          extendCalls.map(({ call }) =>
            repoPath(call.getSourceFile().fileName),
          ),
        ),
      ].toSorted(byText),
    ).toStrictEqual(EXTENDING);
    expect(extensions).toStrictEqual(PROMISING_EXTENSIONS);
    expect(
      extensions.filter((extension) =>
        extension.declared.every((key) => !census.places.has(key)),
      ),
    ).toStrictEqual([]);
  });

  it("every group has a battery or a named exception, and every verdict names a pinned group", () => {
    const groups = Object.keys(GROUPS).toSorted(byText);
    const batteries = [
      ...new Set(Object.values(DRIVERS).map((driver) => driver.group)),
      ...Object.keys(BATTERIES),
      ...harnessGroups,
    ];
    const exceptions = EXCEPTIONS.map((exception) => exception.group);

    expect(EXCEPTIONS).toHaveLength(7);

    expect(
      [...new Set([...batteries, ...exceptions])].toSorted(byText),
    ).toStrictEqual(groups);
    expect(
      exceptions.filter((group, index) => exceptions.indexOf(group) !== index),
    ).toStrictEqual([]);
    expect(
      batteries.filter((group) => !Object.hasOwn(GROUPS, group)),
    ).toStrictEqual([]);
  });

  it("each place of core's is driven to an outcome core expects and to one it does not, and each battery fills its slots", () => {
    expect(CORE_CELLS).toHaveLength(24);
    expect(
      Object.entries(DRIVERS)
        .filter(
          ([, driver]) =>
            driver.outcomes.every((outcome) => outcome.line === undefined) ||
            driver.outcomes.every((outcome) => outcome.line !== undefined),
        )
        .map(([place]) => place),
    ).toStrictEqual([]);
    expect(
      Object.entries(BATTERIES)
        .filter(
          ([, battery]) =>
            battery.silent.length === 0 ||
            battery.awaited.length === 0 ||
            (!("none" in battery.logged) && battery.logged.length === 0),
        )
        .map(([group]) => group),
    ).toStrictEqual([]);
  });

  it("a battery outside core is a call of the harness: BATTERIES holds only the places whose shape the harness does not take", () => {
    expect(Object.keys(BATTERIES).toSorted(byText)).toStrictEqual([
      "a deferred value",
      "router.completeHydration()",
    ]);
  });

  it("each call of the harness registers its cells in a file its package's run runs, names a pinned group, and its call reaches a place of that group and none of another", () => {
    expect(harnessProblems).toStrictEqual([]);
  });

  it("CONTROL — the harness calls of the packages' tests are found, and the packages that import the harness", () => {
    expect(
      harness.calls.map((call) => `${call.file} › ${call.place ?? "?"}`),
    ).toStrictEqual(
      expect.arrayContaining([
        `${TRAVERSE} › router.traverseToLast()`,
        `${HYDRATE} › hydrateRouter()`,
      ]),
    );
    expect(harness.consumers).toStrictEqual(
      expect.arrayContaining([
        "packages/navigation-plugin",
        "packages/ssr-utils",
      ]),
    );
  });

  it("CONTROL — the reader reads the harness under an alias and a namespace, and reports each form it cannot read or bind", () => {
    const probe = (line: number): string => harnessProbeAt(HARNESS_PROBE, line);

    expect(
      harnessVerdict(
        probeRead,
        new Set([repoPath(HARNESS_PROBE), repoPath(HARNESS_FOCUSED_PROBE)]),
        census.places,
        GROUPS,
      ).toSorted(byText),
    ).toStrictEqual(
      [
        `${probe(9)}: its call reaches packages/core/src/Router.ts#Router.navigate, outside its group`,
        `${probe(10)}: its call reaches no place`,
        `${probe(11)}: its place is no string literal`,
        `${probe(12)}: its call is no arrow that returns a call`,
        `${probe(13)}: router.goBack() is no pinned group`,
        `${probe(14)}: it is no statement at the top level of its file`,
        `${probe(15)}: its argument holds a property the census does not read`,
        `${probe(15)}: its place is no string literal`,
        `${probe(16)}: a reference to the harness the reader does not read`,
        `${probe(17)}: a reference to the harness the reader does not read`,
        `${probe(18)}: a reference to the harness the reader does not read`,
        `${probe(18)}: a reference to the harness the reader does not read`,
        `${harnessProbeAt(HARNESS_FOCUSED_PROBE, 5)}: its file focuses a block or a cell, so the harness's cells do not run`,
      ].toSorted(byText),
    );
    expect(probeRead.calls.map((call) => call.at)).toContain(probe(8));
    expect(
      harnessVerdict(
        {
          calls: probeRead.calls.filter((call) => call.at === probe(8)),
          unread: [],
        },
        new Set(),
        census.places,
        GROUPS,
      ),
    ).toStrictEqual([`${probe(8)}: its package's run leaves the file out`]);
  });

  it("a package whose tests import the harness names it in the inputs of each task that reads them, beside the inputs the task inherits", () => {
    expect(inputProblems).toStrictEqual([]);
  });

  it("CONTROL — the input check reports a task that does not name the harness, one that drops the inherited inputs, and a package with no turbo.json", () => {
    const input = "../core/tests/helpers/handedPromiseCells.ts";

    expect(
      harnessInputsOf(
        "packages/probe",
        {
          tasks: {
            lint: { inputs: ["$TURBO_EXTENDS$", input] },
            test: { inputs: [input] },
            "type-check": { inputs: ["$TURBO_EXTENDS$"] },
            "type-check:tests": { inputs: ["$TURBO_EXTENDS$"] },
          },
        },
        { "type-check:tests": "tsc --noEmit" },
      ),
    ).toStrictEqual([
      `packages/probe/turbo.json: task "test" does not list ${input} beside $TURBO_EXTENDS$`,
      `packages/probe/turbo.json: task "type-check" does not list ${input} beside $TURBO_EXTENDS$`,
      `packages/probe/turbo.json: task "type-check:tests" does not list ${input} beside $TURBO_EXTENDS$`,
    ]);
    expect(harnessInputsOf("packages/probe", undefined, {})).toStrictEqual(
      HARNESS_TASKS.map(
        (task) =>
          `packages/probe/turbo.json: task "${task}" does not list ${input} beside $TURBO_EXTENDS$`,
      ),
    );
  });

  it("CONTROL — the harness's control drives the promise core hands out and six defective forms of it", () => {
    expect(HARNESS_CONTROLS).toHaveLength(7);
    expect(
      HARNESS_CONTROLS.filter(({ fails }) => fails.length === 0).map(
        ({ form }) => form,
      ),
    ).toStrictEqual(["the promise as core hands it out"]);
  });

  it.each(HARNESS_CONTROLS)(
    "CONTROL — $form: the harness fails the cells the form breaks, and no other",
    async ({ call, outcomes, fails }) => {
      const failed: string[] = [];

      // One after another: a cell replaces the process's rejection listeners
      // for its window.
      for (const cell of policyCells<Env>({
        place: "router.navigate()",
        call,
        outcomes,
      })) {
        await cell.run().catch(() => {
          failed.push(cell.title);
        });
      }

      expect(failed).toStrictEqual(fails);
    },
  );

  it("each method of Router and member of PluginApi that hands out a promise returns it through core's net, on every return", () => {
    expect(net.problems).toStrictEqual([]);
  });

  it("each driver of core's battery calls a place of its own group, and none of another", () => {
    expect(driverProblems).toStrictEqual([]);
  });

  it("CONTROL — the net reader follows a return into the namespace and a member into its implementation, and refuses a promise outside the net", () => {
    expect(nettedKeys).toStrictEqual(
      expect.arrayContaining([
        "packages/core/src/Router.ts#Router.navigate",
        "packages/core/src/Router.ts#Router.start",
        "packages/core/src/types/api.ts#PluginApi.navigateToState",
      ]),
    );
    expect(net.reached).toStrictEqual(
      expect.arrayContaining([
        "packages/core/src/api/getPluginApi.ts#{…}.navigateToState",
        "packages/core/src/Router.ts#{…}.navigateToState",
        "packages/core/src/namespaces/NavigationNamespace/NavigationNamespace.ts#NavigationNamespace.navigate",
        "packages/core/src/namespaces/NavigationNamespace/NavigationNamespace.ts#NavigationNamespace.settleRejection",
      ]),
    );
    expect(probeNet(ownProgram)).toStrictEqual([
      probeAt(16, 'returns Promise.reject(new Error("bare"))'),
      probeAt(18, "is async"),
      probeAt(23, "returns source"),
    ]);
  });

  it("CONTROL — the binding reports a driver that calls a place of another group, and one that calls none", () => {
    expect(
      bindingOf(
        new Map([
          ["a", ["P1"]],
          ["b", ["P2", "P1"]],
          ["c", ["Q"]],
        ]),
        { a: { group: "G1" }, b: { group: "G1" }, c: { group: "G1" } },
        new Set(["P1", "P2"]),
        { G1: ["P1"], G2: ["P2"] },
      ),
    ).toStrictEqual([
      "b: its call reaches P2, outside its group",
      "c: its call reaches no place",
    ]);
  });

  it("CONTROL — each reason's read reports the shape that breaks it", () => {
    const sink = (program: ts.Program): ts.Expression[] =>
      nodesOf(fileOf(program, repoPath(NET_PROBE))).flatMap((node) =>
        ts.isCallExpression(node) &&
        ts.isIdentifier(node.expression) &&
        node.expression.text === "sink"
          ? [...node.arguments]
          : [],
      );

    expect(handlersOnly(probeFound(ownProgram, "leave"))).toStrictEqual([
      probeAt(31, "returns Promise.resolve(handler())"),
    ]);
    expect(
      outsideLeave(`${repoPath(NET_PROBE)}#Gate.onProbe`, [ownProgram]),
    ).toStrictEqual([probeAt(56, "reads gate.onProbe")]);
    expect(
      outsideLeave(`${repoPath(NET_PROBE)}#Gate.onNobody`, [ownProgram]),
    ).toStrictEqual(["nobody reads it"]);
    expect(platformMade(probeFound(ownProgram, "stream"))).toStrictEqual([
      probeAt(37, "returns new OwnStream()"),
    ]);
    expect(libraryTyped(probeFound(ownProgram, "shaped"))).toStrictEqual([
      expect.stringContaining(probeAt(40, "is typed ")),
    ]);
    expect(passedOn(probeFound(ownProgram, "write"), sink)).toStrictEqual([
      probeAt(46, "writes Promise.resolve(value)"),
    ]);
    expect(promisingFields([ownProgram])).toStrictEqual([
      probeAt(49, "raises pending"),
    ]);
    expect(
      coreCalls(
        probeFound(ownProgram, "write"),
        "packages/core/src/types/router.ts#Plugin.onProbe",
      ),
    ).toStrictEqual(["core neither dispatches nor calls onProbe"]);
    expect(handedBack("defaultParams", { id: "1" })).not.toStrictEqual([]);
  });

  it("CONTROL — a driver's reach is found through the router, a factory's member and a local", () => {
    expect(reach.get("router.navigate()")).toContain(
      "packages/core/src/Router.ts#Router.navigate",
    );
    expect(reach.get("getNavigator(router).navigate()")).toContain(
      "packages/core/src/types/router.ts#Navigator.navigate",
    );
    expect(reach.get("PluginApi.navigateToState()")).toContain(
      "packages/core/src/types/api.ts#PluginApi.navigateToState",
    );
    expect([...reach.keys()]).toStrictEqual(Object.keys(DRIVERS));
  });

  it("every battery cell a verdict names runs in its package, and V4′ is the cell of thenable-layout-authority-3110", () => {
    expect(refs.length).toBeGreaterThan(Object.keys(BATTERIES).length);
    expect(missingRefs).toStrictEqual([]);
  });

  it.each(EXCEPTIONS)(
    "a named exception, $group: what holds it still holds",
    ({ broken }) => {
      expect(broken).toStrictEqual([]);
    },
  );

  it("CONTROL — the scans an exception rests on read the calls they judge", () => {
    expect(
      scan.calls.filter((at) =>
        at.startsWith(
          "examples/web/angular/ssr-examples/ssg/scripts/ssg-build.ts:",
        ),
      ),
    ).not.toHaveLength(0);
    expect(
      scan.calls.filter((at) =>
        at.startsWith(
          "examples/web/react/ssr-examples/ssr-store/src/entry-server.tsx:",
        ),
      ),
    ).not.toHaveLength(0);
    // The renamed form: `getStaticPaths as getStaticPathsFromRouter`.
    expect(
      scan.calls.filter((at) =>
        at.startsWith(
          "examples/web/react/ssr-examples/ssg/src/entry-server.tsx:",
        ),
      ),
    ).not.toHaveLength(0);
    expect(scan.iterators).toContain(
      "packages/rx/src/RxObservable.ts › RxObservable.[Symbol.asyncIterator]",
    );
    expect(
      interceptorCalls
        .map(({ call }) => repoPath(call.getSourceFile().fileName))
        .toSorted(byText),
    ).toStrictEqual([
      "packages/rsc-server-plugin/src/actionFactory.ts",
      "packages/ssr-utils/src/createRequestScope.ts",
      "packages/validation-plugin/src/validationPlugin.ts",
      "shared/browser-env/plugin-utils.ts",
      "shared/ssr/createSsrLoaderPlugin.ts",
    ]);
  });

  it("CONTROL — the census finds the places the class's issues found", () => {
    expect(placeKeys).toStrictEqual(
      expect.arrayContaining([
        "packages/core/src/Router.ts#Router.navigate",
        "packages/core/src/Router.ts#Router.start",
        "packages/navigation-plugin/src/index.ts#Router.traverseToLast",
        "packages/ssr-utils/src/hydrateRouter.ts#hydrateRouter",
        "packages/ssr-data-plugin/src/index.ts#StateContext.ssrDataDeferred",
      ]),
    );
  });

  it("CONTROL — a fixture is found in each spelling of a place and in each form of the four rules, and a comment or a parameter is none", () => {
    expect(fixture.places.toSorted(byText)).toStrictEqual(
      [
        "packages/core/src/handed-promise-fixture.ts#Relay.go",
        "packages/core/src/handed-promise-fixture.ts#relay",
        "packages/core/src/handed-promise-fixture.ts#chained",
        "packages/core/src/handed-promise-fixture.ts#{…}.done",
        "packages/core/src/handed-promise-fixture.ts#each arg callback arg pending",
        "packages/core/src/handed-promise-fixture.ts#table",
        "packages/core/src/handed-promise-fixture.ts#Scope.[Symbol.asyncDispose]",
        "packages/core/src/handed-promise-fixture.ts#accessor()",
        "packages/core/src/handed-promise-fixture.ts#states → AsyncGenerator.[Symbol.asyncDispose]",
        "packages/core/src/handed-promise-fixture.ts#states → AsyncGenerator.next",
        "packages/core/src/handed-promise-fixture.ts#states → AsyncGenerator.return",
        "packages/core/src/handed-promise-fixture.ts#states → AsyncGenerator.throw",
      ].toSorted(byText),
    );
  });

  it("CONTROL — the extendRouter search finds a fixture's call through the member, a local and a destructured binding", () => {
    expect(fixture.extensions).toStrictEqual([
      {
        key: "packages/core/src/handed-promise-fixture.ts › jump",
        declared: [],
      },
      {
        key: "packages/core/src/handed-promise-fixture.ts › leap",
        declared: [],
      },
      {
        key: "packages/core/src/handed-promise-fixture.ts › hop",
        declared: [],
      },
    ]);
  });

  it("CONTROL — a cell is an it or a test call that runs, under blocks that run, and its rows are the literals of the table it.each is handed", () => {
    const cells = cellsIn(
      "probe.test.ts",
      [
        "const ROWS = [{ name: 'a row' }];",
        "describe('a describe', () => {",
        "  it.each(ROWS)('$name', () => {});",
        "  test.each([['an inline row']] as const)('%s', () => {});",
        "  it('a plain cell', () => {});",
        "  it.skipIf(true).each(ROWS)('skipped by a condition', () => {});",
        "  it.skip('skipped', () => {});",
        "  test.todo('a todo');",
        "  it.fails('expected to fail', () => {});",
        "  describe.skip('a skipped block', () => { it('under a skipped block', () => {}); });",
        "  describe.each([1])('a block per row', () => { it('under a block per row', () => {}); });",
        "});",
      ].join("\n"),
    );

    expect([...cells].map(([title, rows]) => [title, [...rows]])).toStrictEqual(
      [
        ["$name", ["a row"]],
        ["%s", ["an inline row"]],
        ["a plain cell", []],
        ["under a block per row", []],
      ],
    );
    expect(
      cellsIn(
        "focused.test.ts",
        "describe.only('a focused block', () => {});\nit('a plain cell', () => {});",
      ).size,
    ).toBe(0);
  });

  it("CONTROL — a package's run lists the battery file it runs, under a project's name too, and leaves out a tracked file it does not run", () => {
    expect(leftOutTracked).toStrictEqual([LEFT_OUT]);
    expect(listed.has(LEFT_OUT)).toBe(false);
    expect(listed.has(TRAVERSE)).toBe(true);
    expect(listed.has(IN_PROJECT)).toBe(true);
  });

  it("CONTROL — the modules a kept helper comes through are found by symbol", () => {
    const exportsOf = (
      sources: ReadonlyMap<string, HelperExports>,
    ): [string, [string, string][]][] =>
      [...sources]
        .map(([at, exports]): [string, [string, string][]] => [
          at,
          [...exports].toSorted(([left], [right]) => byText(left, right)),
        ])
        .toSorted(([left], [right]) => byText(left, right));

    expect(exportsOf(helperSources.bySpecifier)).toStrictEqual([
      [
        "@real-router/rsc-server-plugin/errors",
        [["withTimeout", "withTimeout()"]],
      ],
      [
        "@real-router/ssr-data-plugin/errors",
        [["withTimeout", "withTimeout()"]],
      ],
      [
        "@real-router/ssr-utils",
        [
          ["getStaticPaths", "getStaticPaths()"],
          ["withTimeout", "withTimeout()"],
        ],
      ],
    ]);
    expect([...helperSources.byFile.keys()].toSorted(byText)).toStrictEqual([
      "packages/rsc-server-plugin/src/errors.ts",
      "packages/ssr-data-plugin/src/errors.ts",
      "packages/ssr-utils/src/errors.ts",
      "packages/ssr-utils/src/getStaticPaths.ts",
      "packages/ssr-utils/src/index.ts",
    ]);
  });

  it("CONTROL — the scans find a helper by the import it comes through, tell a kept call from a dropped one, and read a component's script", () => {
    const probe: Scan = {
      dropped: [],
      calls: [],
      unread: [],
      iterators: [],
      droppedNext: [],
    };
    const code = [
      "import { getStaticPaths, withTimeout as within } from '@real-router/ssr-utils';",
      "import * as errors from '@real-router/ssr-data-plugin/errors';",
      "import { withTimeout as nearby } from '../packages/ssr-utils/src/errors.js';",
      "async function a() { await getStaticPaths(router); }",
      "function b() { return within('r', 1, load); }",
      "const c = () => errors.withTimeout('r', 1, load);",
      "function d() { void getStaticPaths(router); }",
      "function e() { within('r', 1, load).then(use); }",
      "async function f() { const { withTimeout: late } = await import('@real-router/rsc-server-plugin/errors'); void late('r', 1, load); }",
      "async function g() { const ssr = await import('@real-router/ssr-utils'); return ssr.getStaticPaths(router); }",
      "function h() { return [within].map((fn) => fn('r', 1, load)); }",
      "export { getStaticPaths as paths } from '@real-router/ssr-utils';",
      "function i() { void own.getStaticPaths(router); return nearby('r', 1, load); }",
      "api.addInterceptor('start', (next, path) => { next(path); });",
      "api.addInterceptor('start', async (next, path) => { await next(path); });",
      "api.addInterceptor('start', interceptor);",
      "const it = source[Symbol.asyncIterator]();",
    ].join("\n");

    scanFile(
      "examples/probe.js",
      parseCode("examples/probe.js", code),
      probe,
      helperSources,
    );

    expect(probe).toStrictEqual({
      calls: [
        "examples/probe.js:4 getStaticPaths()",
        "examples/probe.js:5 withTimeout()",
        "examples/probe.js:6 withTimeout()",
        "examples/probe.js:7 getStaticPaths()",
        "examples/probe.js:8 withTimeout()",
        "examples/probe.js:9 withTimeout()",
        "examples/probe.js:10 getStaticPaths()",
        "examples/probe.js:13 withTimeout()",
      ],
      dropped: [
        "examples/probe.js:7 getStaticPaths()",
        "examples/probe.js:8 withTimeout()",
        "examples/probe.js:9 withTimeout()",
      ],
      unread: [
        "examples/probe.js:12 getStaticPaths()",
        "examples/probe.js:11 withTimeout()",
      ],
      droppedNext: ["examples/probe.js:14", "examples/probe.js:16"],
      iterators: ["examples/probe.js › it"],
    });
    expect(
      scriptExports(
        "probe.svelte",
        "<p>export const shown = true;</p>\n<script>\n  export function open() {}\n  let shown = $state(false);\n</script>\n<p>{shown}</p>",
      ),
    ).toStrictEqual(["probe.svelte: export function open() {}"]);
    expect(
      [
        "a.ts",
        "a.tsx",
        "a.mts",
        "a.js",
        "a.jsx",
        "a.svelte",
        "a.vue",
        "a.d.ts",
        "a.d.mts",
        "a.json",
        "a.md",
      ].filter((file) => isScanned(file)),
    ).toStrictEqual([
      "a.ts",
      "a.tsx",
      "a.mts",
      "a.js",
      "a.jsx",
      "a.svelte",
      "a.vue",
    ]);
  });

  describe("a place of core's keeps core's policy (#3200)", () => {
    it.each(CORE_CELLS)(
      "$place: $name — dropped, it leaves $left and no unhandled rejection",
      async ({ driver, outcome }) => {
        const env = createEnv();

        await outcome.arrange(env.router);
        env.lines.length = 0;

        const left = await leftBehind(env, () => {
          void (outcome.call ?? driver.call)(env.router);
        });

        expect(left).toStrictEqual(allowedLeft(outcome));
      },
    );

    it.each(CORE_CELLS)(
      "$place: $name — an awaiting caller gets the rejection, which core expects exactly when no line is named",
      async ({ driver, outcome }) => {
        const env = createEnv();

        await outcome.arrange(env.router);

        await expect(
          settledOf((outcome.call ?? driver.call)(env.router)),
        ).resolves.toStrictEqual(allowedSettled(outcome));
      },
    );

    it("CONTROL — the window sees a rejection nobody handles and a line the router writes", async () => {
      const env = createEnv();
      const left = await leftBehind(env, () => {
        void Promise.reject(new Error("dropped"));
        getPluginApi(env.router).logger.error("census", "a line");
      });

      expect(left).toStrictEqual({
        unhandled: ["Error: dropped"],
        lines: ["error [census] a line"],
      });
    });
  });
});
