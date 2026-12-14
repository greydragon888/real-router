import { execFileSync } from "node:child_process";
import { readFileSync, realpathSync } from "node:fs";
import path from "node:path";

import * as ts from "typescript";
import { describe, expect, it, vi } from "vitest";

import {
  createRouter,
  errorCodes,
  getNavigator,
  RouterError,
} from "@real-router/core";
import { getLifecycleApi, getPluginApi } from "@real-router/core/api";
import { reportUnawaited } from "@real-router/core/utils";

import type { Router } from "@real-router/core";

/**
 * Class D′ (#3195): a promise a router package hands to the application keeps
 * core's policy. Unawaited, an expected rejection is silent and an unexpected
 * one is one line of the router's logger; neither is left unhandled. An
 * awaiting caller gets the rejection (#3200).
 *
 * The places are DERIVED by the type checker — over every entry a package's
 * `exports` names, and over every `extendRouter` call, by symbol — and pinned
 * by equality. Each group of them takes a verdict: a battery that drives it
 * (here for core's, in its own package for the others), or a named exception
 * whose cell holds its reason.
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

  return {
    name: json.name,
    directory,
    entries: [...new Set(sourceEntriesOf(json.exports))].map((entry) =>
      path.join(directory, entry),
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
}

const emptyCensus = (): Census => ({
  places: new Map(),
  libAlias: new Set(),
  blind: new Set(),
  ambient: new Map(),
  read: new Set(),
});

/** One program's walk. */
interface Walk {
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
  }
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
    walk.census.blind.add(key);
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
    walk.census.blind.add(keyOf(declaration));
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
    walk.census.blind.add(keyOf(declaration));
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
    walk.census.blind.add(keyOf(declaration));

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
  // One async generator hands out all three.
  "an rx observable's async iterator": [
    "packages/rx/src/RxObservable.ts#RxObservable.[Symbol.asyncIterator] → AsyncIterableIterator.next",
    "packages/rx/src/RxObservable.ts#RxObservable.[Symbol.asyncIterator] → AsyncIterableIterator.return",
    "packages/rx/src/RxObservable.ts#RxObservable.[Symbol.asyncIterator] → AsyncIterableIterator.throw",
  ],
};

/** Declarations the walk finds that hand the application no promise of the router's. */
const NOT_HANDED_OUT: Readonly<Record<string, string>> = {
  "packages/core/src/types/router.ts#Route.canActivate()":
    "the application's own guard, read back from its route definition (class D's direction)",
  "packages/core/src/types/router.ts#Route.canDeactivate()":
    "the application's own guard, read back from its route definition (class D's direction)",
  "packages/core/src/utils/thenable.ts#adoptThenable":
    "it adopts a thenable its caller hands in, for that caller to await",
  "packages/lifecycle-plugin/src/index.ts#Route.onEnter()":
    "the application's own hook, read back from its route definition",
  "packages/lifecycle-plugin/src/index.ts#Route.onLeave()":
    "the application's own hook, read back from its route definition",
  "packages/lifecycle-plugin/src/index.ts#Route.onNavigate()":
    "the application's own hook, read back from its route definition",
  "packages/lifecycle-plugin/src/index.ts#Route.onStay()":
    "the application's own hook, read back from its route definition",
  "packages/preload-plugin/src/index.ts#Route.preload()":
    "the application's own function, read back from its route definition",
  "packages/search-schema-plugin/src/types.ts#{…}.validate":
    "the application's schema library's own method",
  "packages/sources/src/guardLeaveListener.ts#guardLeaveListener()":
    "it passes the application handler's promise on to core's subscribeLeave (class D's direction)",
  "packages/ssr-data-plugin/src/server.ts#injectDeferredScripts → ReadableStream.cancel":
    "the platform's stream: the platform makes the promise its method returns",
  "packages/ssr-data-plugin/src/server.ts#injectDeferredScripts → ReadableStream.pipeTo":
    "the platform's stream: the platform makes the promise its method returns",
};

/** What the checker types `any` or `unknown`, and why each holds no promise of the router's. */
const BLIND: Readonly<Record<string, string>> = {
  "packages/core/src/RouterError.ts#RouterError.getField":
    "a field of the error, whatever the code that raised it stored",
  "packages/core/src/types/router.ts#Plugin.onStart":
    "a hook of a plugin object: core calls it, not the application",
  "packages/core/src/types/router.ts#Plugin.onStop":
    "a hook of a plugin object: core calls it, not the application",
  "packages/core/src/types/router.ts#Plugin.onTransitionCancel":
    "a hook of a plugin object: core calls it, not the application",
  "packages/core/src/types/router.ts#Plugin.onTransitionError":
    "a hook of a plugin object: core calls it, not the application",
  "packages/core/src/types/router.ts#Plugin.onTransitionLeaveApprove":
    "a hook of a plugin object: core calls it, not the application",
  "packages/core/src/types/router.ts#Plugin.onTransitionStart":
    "a hook of a plugin object: core calls it, not the application",
  "packages/core/src/types/router.ts#Plugin.onTransitionSuccess":
    "a hook of a plugin object: core calls it, not the application",
  "packages/core/src/types/router.ts#Plugin.teardown":
    "a hook of a plugin object: core calls it, not the application",
  "packages/navigation-plugin/src/types.ts#NavigationMeta.info":
    "the `info` the application passed to the Navigation API",
  "packages/rsc-server-plugin/src/types.ts#RscActionResult.formState":
    "React's form state of the application's server action",
  "packages/ssr-data-plugin/src/index.ts#StateContext.data":
    "what the application's loader returned",
  "packages/ssr-data-plugin/src/server.ts#InjectDeferredScriptsOptions.serializeError arg error":
    "the rejection of the application's own deferred promise",
  "packages/ssr-data-plugin/src/server.ts#Serializer arg value":
    "the value of the application's own deferred promise",
  "packages/vue/src/components/RouteView/RouteView.ts#{…}.Self":
    "`Self` is a `FunctionalComponent`, whose result Vue types `any`",
  "packages/vue/src/createRouterPlugin.ts#createRouterPlugin()":
    "Vue's `Plugin` admits a function plugin, whose result Vue types `any`",
};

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
 * A battery in the place's own package. `silent` drops the promise of an
 * expected outcome and sees nothing; `logged` drops one of an unexpected error
 * and sees one line and no unhandled rejection; `awaited` holds the promise and
 * gets the rejection.
 */
interface Battery {
  readonly silent: readonly CellRef[];
  readonly logged: readonly CellRef[] | { readonly none: string };
  readonly awaited: readonly CellRef[];
}

const TRAVERSE =
  "packages/navigation-plugin/tests/functional/traverse-to-last-unawaited-2848.test.ts";
const HYDRATE =
  "packages/ssr-utils/tests/functional/hydrate-router-unawaited-3198.test.ts";
const DEFERRED =
  "packages/ssr-data-plugin/tests/functional/deferred-error-unhandled-3197.test.ts";
const COMPLETE =
  "packages/ssr-utils/tests/functional/complete-hydration-unawaited-3234.test.ts";

const BATTERIES: Readonly<Record<string, Battery>> = {
  "router.traverseToLast()": {
    silent: [
      {
        file: TRAVERSE,
        title: "$name",
        rows: ["a canDeactivate guard refuses", "the router has not started"],
      },
    ],
    logged: [
      {
        file: TRAVERSE,
        title: "$name",
        rows: ["a leave listener rejects (an unexpected error)"],
      },
      {
        file: TRAVERSE,
        title: "$name: dropped, it is logged once and is not unhandled",
        rows: ["no history entry for the route"],
      },
    ],
    awaited: [
      {
        file: TRAVERSE,
        title:
          "an awaiting caller gets the navigation's refusal and its unexpected error",
      },
      {
        file: TRAVERSE,
        title: "an awaiting caller gets the plugin's refusal as a plain Error",
      },
    ],
  },
  "hydrateRouter()": {
    silent: [
      {
        file: HYDRATE,
        title: "$name",
        rows: ["a canActivate guard refuses", "the router has started already"],
      },
    ],
    logged: [
      {
        file: HYDRATE,
        title: "$name",
        rows: ["a start interceptor throws before next()"],
      },
      {
        file: HYDRATE,
        title: "$name: dropped, it is logged once and is not unhandled",
        rows: ["the deserializer throws"],
      },
    ],
    awaited: [
      {
        file: HYDRATE,
        title:
          "an awaiting caller gets the refusal and the failure, and nothing is logged",
      },
    ],
  },
  "router.completeHydration()": {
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
        rows: ["a leave listener rejects at the step (an unexpected error)"],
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
 * router expects is one line of the router's logger, because the router then
 * stays on a state the address does not show (#3234).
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

/** `it` / `test`, `.each(table)` included: the callee of a cell. */
function isCellCallee(node: ts.Expression): boolean {
  const callee = unwrap(node);

  if (ts.isIdentifier(callee)) {
    return callee.text === "it" || callee.text === "test";
  }

  return (
    (ts.isPropertyAccessExpression(callee) || ts.isCallExpression(callee)) &&
    isCellCallee(callee.expression)
  );
}

/** The string literals under `node`. */
const literalsUnder = (node: ts.Node): string[] =>
  nodesOf(node)
    .filter((each): each is ts.StringLiteralLike =>
      ts.isStringLiteralLike(each),
    )
    .map((each) => each.text);

/**
 * The cells of a test file, by title, each with the literals of its table: the
 * array `it.each` is handed, or the one a `const` of the file holds.
 */
function cellsIn(file: string, text: string): Map<string, Set<string>> {
  const source = parseCode(file, text);
  const tables = new Map<string, ts.Expression>();

  for (const node of nodesOf(source)) {
    if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.initializer !== undefined
    ) {
      tables.set(node.name.text, node.initializer);
    }
  }

  const cells = new Map<string, Set<string>>();

  for (const node of nodesOf(source)) {
    const cell = ts.isCallExpression(node) ? cellOf(node, tables) : undefined;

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
  /** `file:line name` of a call of a build-time helper that is neither returned nor awaited. */
  readonly dropped: string[];
  /** `file:line name` of every call of such a helper. */
  readonly calls: string[];
  /** `file › holder` of every read of `Symbol.asyncIterator`. */
  readonly iterators: string[];
  /** `file:line` of a start interceptor whose `next()` is neither returned nor awaited. */
  readonly droppedNext: string[];
}

/** The helpers an application awaits or returns, by name: the unsupported list's premise. */
const KEPT_HELPERS = new Set(["getStaticPaths", "withTimeout"]);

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

function scanFile(file: string, source: ts.SourceFile, scan: Scan): void {
  for (const node of nodesOf(source)) {
    if (ts.isCallExpression(node)) {
      scanCall(file, node, scan);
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

function scanCall(file: string, call: ts.CallExpression, scan: Scan): void {
  const name = calleeName(call);

  if (name !== undefined && KEPT_HELPERS.has(name)) {
    const at = `${lineIn(file, call)} ${name}`;

    scan.calls.push(at);

    if (!isKept(call)) {
      scan.dropped.push(at);
    }
  }

  if (isStartInterceptor(call) && file.startsWith("examples/")) {
    scan.droppedNext.push(
      ...droppedNextOf(call).map((each) => lineIn(file, each)),
    );
  }
}

const SCANNED_TOKENS =
  /getStaticPaths|withTimeout|addInterceptor|asyncIterator/u;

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
function scanTree(): Scan {
  const scan: Scan = { dropped: [], calls: [], iterators: [], droppedNext: [] };

  const files = tracked(
    ":(glob)packages/*/src/**",
    ":(glob)shared/**",
    ":(glob)examples/**",
  ).filter((file) => isScanned(file));

  for (const file of files) {
    const text = readFileSync(path.join(REPO_ROOT, file), "utf8");

    if (SCANNED_TOKENS.test(text)) {
      scanFile(file, parseCode(file, text), scan);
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

interface Env {
  readonly router: Router;
  readonly lines: string[];
}

/** A rejection or a logged detail, as a cell prints it. */
function describeValue(value: unknown): string {
  if (value instanceof RouterError) {
    return value.code;
  }

  return value instanceof Error
    ? `${value.name}: ${value.message}`
    : String(value);
}

function createEnv(): Env {
  const lines: string[] = [];
  const router = createRouter(
    [
      { name: "home", path: "/" },
      { name: "admin", path: "/admin" },
    ],
    {
      defaultRoute: "admin",
      logger: {
        level: "none",
        callbackIgnoresLevel: true,
        callback: (level, context, message, detail?: unknown) => {
          lines.push(
            `${level} [${context}] ${message} — ${describeValue(detail)}`,
          );
        },
      },
    },
  );

  return { router, lines };
}

interface Left {
  readonly unhandled: readonly string[];
  readonly lines: readonly string[];
}

/**
 * Runs `act` and reports what is left 20 ms later: the rejections the platform
 * saw unhandled — vitest's listener is detached meanwhile, so one is a value
 * here rather than a failed run — and the lines the router's logger and the
 * console wrote.
 */
async function leftBehind(env: Env, act: () => void): Promise<Left> {
  const unhandled: string[] = [];
  const printed: string[] = [];
  const previous = process.listeners("unhandledRejection");
  const consoles = (["error", "warn"] as const).map((method) =>
    vi.spyOn(console, method).mockImplementation((...args: unknown[]) => {
      printed.push(
        `console.${method} ${args.map((arg) => describeValue(arg)).join(" ")}`,
      );
    }),
  );
  const onUnhandled = (reason: unknown): void => {
    unhandled.push(describeValue(reason));
  };

  process.removeAllListeners("unhandledRejection");
  process.on("unhandledRejection", onUnhandled);

  try {
    act();
    await new Promise((resolve) => setTimeout(resolve, 20));
  } finally {
    process.off("unhandledRejection", onUnhandled);

    for (const listener of previous) {
      process.on("unhandledRejection", listener);
    }

    for (const spy of consoles) {
      spy.mockRestore();
    }
  }

  return { unhandled, lines: [...env.lines, ...printed] };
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
  const scan = scanTree();
  const svelte = tracked(
    ":(glob)packages/*/src/**/*.svelte",
    ":(glob)shared/**/*.svelte",
  );
  const svelteExports = svelte.flatMap((file) =>
    scriptExports(file, readFileSync(path.join(REPO_ROOT, file), "utf8")),
  );
  const ssrUtils = programOf("@real-router/ssr-utils");

  const fixture = fixtureCensusOf(core, anchorIn("extendRouter"));

  const refs = [
    ...Object.values(BATTERIES).flatMap((battery) => [
      ...battery.silent,
      ...("none" in battery.logged ? [] : battery.logged),
      ...battery.awaited,
    ]),
    V4_CELL,
    COMPLETE_REFUSAL_CELL,
  ];
  const cellFiles = new Map(
    [...new Set(refs.map((ref) => ref.file))].map((file) => [
      file,
      cellsIn(file, readFileSync(path.join(REPO_ROOT, file), "utf8")),
    ]),
  );
  /** The cells of `ref` its file lacks, as a verdict names them. */
  const missingIn = (ref: CellRef): string[] => {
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
        "an expected refusal or cancel is one line of the router's logger: the router then stays on a state the address does not show (#3234)",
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
      broken: scan.dropped.filter((at) => at.endsWith(" getStaticPaths")),
    },
    {
      group: "withTimeout()",
      reason:
        "unsupported: a loader returns it, and returned there it goes through start()'s net",
      broken: scan.dropped.filter((at) => at.endsWith(" withTimeout")),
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
    expect(CORE_CELLS).toHaveLength(18);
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

  it("CONTROL — a cell is an it or a test call, and its rows are the literals of the table it.each is handed", () => {
    const cells = cellsIn(
      "probe.test.ts",
      [
        "const ROWS = [{ name: 'a row' }];",
        "describe('a describe', () => {",
        "  it.each(ROWS)('$name', () => {});",
        "  test.each([['an inline row']] as const)('%s', () => {});",
        "  it('a plain cell', () => {});",
        "});",
      ].join("\n"),
    );

    expect([...cells].map(([title, rows]) => [title, [...rows]])).toStrictEqual(
      [
        ["$name", ["a row"]],
        ["%s", ["an inline row"]],
        ["a plain cell", []],
      ],
    );
  });

  it("CONTROL — the scans tell a kept call from a dropped one, and read a component's script", () => {
    const probe: Scan = {
      dropped: [],
      calls: [],
      iterators: [],
      droppedNext: [],
    };
    const code = [
      "async function a() { await getStaticPaths(router); }",
      "function b() { return withTimeout('r', 1, load); }",
      "const c = () => withTimeout('r', 1, load);",
      "function d() { void getStaticPaths(router); }",
      "function e() { withTimeout('r', 1, load).then(use); }",
      "api.addInterceptor('start', (next, path) => { next(path); });",
      "api.addInterceptor('start', async (next, path) => { await next(path); });",
      "api.addInterceptor('start', interceptor);",
      "const it = source[Symbol.asyncIterator]();",
    ].join("\n");

    scanFile("examples/probe.js", parseCode("examples/probe.js", code), probe);

    expect(probe).toStrictEqual({
      calls: [
        "examples/probe.js:1 getStaticPaths",
        "examples/probe.js:2 withTimeout",
        "examples/probe.js:3 withTimeout",
        "examples/probe.js:4 getStaticPaths",
        "examples/probe.js:5 withTimeout",
      ],
      dropped: [
        "examples/probe.js:4 getStaticPaths",
        "examples/probe.js:5 withTimeout",
      ],
      droppedNext: ["examples/probe.js:6", "examples/probe.js:8"],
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

        expect(left).toStrictEqual({
          unhandled: [],
          lines: outcome.line === undefined ? [] : [outcome.line],
        });
      },
    );

    it.each(CORE_CELLS)(
      "$place: $name — an awaiting caller gets the rejection",
      async ({ driver, outcome }) => {
        const env = createEnv();

        await outcome.arrange(env.router);

        await expect(
          (outcome.call ?? driver.call)(env.router).then(
            () => "fulfilled",
            (error: unknown) => describeValue(error),
          ),
        ).resolves.toBe(outcome.rejection);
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
        lines: ["error [census] a line — undefined"],
      });
    });
  });
});
