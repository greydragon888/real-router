// The machinery of the census of core's calls into application code:
// its file set, its derivation of kinds and places, and the result walk.

import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, realpathSync } from "node:fs";
import path from "node:path";

import * as ts from "typescript";

export const CORE = path.resolve(__dirname, "../../..");

export const SRC = path.join(CORE, "src");

export const byText = (a: string, b: string): number => a.localeCompare(b);

// ---------------------------------------------------------------------------
// The code
// ---------------------------------------------------------------------------

/** Every file git tracks under `src`, whatever its extension. */
export function trackedSources(): string[] {
  // The set is what is TRACKED, and asking the version control tool through
  // PATH is how the other tracked-file censuses here learn it.
  // eslint-disable-next-line sonarjs/no-os-command-from-path -- see the two lines above
  return execFileSync("git", ["ls-files", "-z", "src"], {
    cwd: CORE,
    encoding: "utf8",
  })
    .split("\0")
    .filter((file) => file !== "")
    .map((file) => path.join(CORE, file));
}

export function trackedFiles(): string[] {
  return trackedSources().filter(
    (file) => file.endsWith(".ts") && !file.endsWith(".d.ts"),
  );
}

/** The modules of the export map, by the condition that names their source. */
export function exportEntries(): string[] {
  const manifest = JSON.parse(
    readFileSync(path.join(CORE, "package.json"), "utf8"),
  ) as { exports: Record<string, Record<string, string>> };

  return Object.values(manifest.exports).map((conditions) =>
    relativeTo(
      SRC,
      path.join(CORE, conditions["@real-router/internal-source"]),
    ),
  );
}

/**
 * A language service over `files`, under the tsconfig of `project`. Its host
 * resolves symlinks, so a dependency pnpm links resolves its own dependencies.
 */
export function languageService(
  files: readonly string[],
  overrides: ReadonlyMap<string, string>,
  project: string = CORE,
): ts.LanguageService {
  const config = ts.getParsedCommandLineOfConfigFile(
    path.join(project, "tsconfig.json"),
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

  if (config === undefined) {
    throw new Error(`${project}/tsconfig.json did not parse`);
  }

  const text = (file: string): string | undefined =>
    overrides.get(file) ??
    (ts.sys.fileExists(file) ? readFileSync(file, "utf8") : undefined);

  return ts.createLanguageService(
    {
      getScriptFileNames: () => [...files],
      getScriptVersion: () => "0",
      getScriptSnapshot: (file) => {
        const content = text(file);

        return content === undefined
          ? undefined
          : ts.ScriptSnapshot.fromString(content);
      },
      getCurrentDirectory: () => project,
      getCompilationSettings: () => config.options,
      getDefaultLibFileName: (options) => ts.getDefaultLibFilePath(options),
      fileExists: (file) => overrides.has(file) || ts.sys.fileExists(file),
      readFile: text,
      readDirectory: ts.sys.readDirectory,
      directoryExists: (directory) =>
        [...overrides.keys()].some((file) =>
          file.startsWith(`${directory}${path.sep}`),
        ) || ts.sys.directoryExists(directory),
      getDirectories: ts.sys.getDirectories,
      realpath: (file) => (existsSync(file) ? realpathSync(file) : file),
    },
    ts.createDocumentRegistry(),
  );
}

/** A path relative to `root`, with forward slashes. */
export function relativeTo(root: string, file: string): string {
  return path
    .relative(root, existsSync(file) ? realpathSync(file) : file)
    .split(path.sep)
    .join("/");
}

// ---------------------------------------------------------------------------
// Owners and declarations
// ---------------------------------------------------------------------------

const isFunctionLike = (node: ts.Node): node is ts.FunctionLikeDeclaration =>
  ts.isFunctionDeclaration(node) ||
  ts.isMethodDeclaration(node) ||
  ts.isGetAccessorDeclaration(node) ||
  ts.isSetAccessorDeclaration(node) ||
  ts.isConstructorDeclaration(node) ||
  ts.isFunctionExpression(node) ||
  ts.isArrowFunction(node);

/** The name a function-like `node` is known by, when it has one. */
function nameOf(node: ts.Node): string | undefined {
  if (
    ts.isFunctionDeclaration(node) ||
    ts.isMethodDeclaration(node) ||
    ts.isGetAccessorDeclaration(node) ||
    ts.isSetAccessorDeclaration(node)
  ) {
    return node.name?.getText();
  }

  if (ts.isConstructorDeclaration(node)) {
    return "constructor";
  }

  if (!ts.isFunctionExpression(node) && !ts.isArrowFunction(node)) {
    return undefined;
  }

  if (node.name !== undefined) {
    return node.name.getText();
  }

  const holder = node.parent;

  if (
    ts.isVariableDeclaration(holder) ||
    ts.isPropertyDeclaration(holder) ||
    ts.isPropertyAssignment(holder)
  ) {
    return holder.name.getText();
  }

  return undefined;
}

/** The name of the nearest named function-like around `node`. */
export function ownerOf(node: ts.Node): string {
  for (
    let current = node.parent;
    current !== undefined;
    current = current.parent
  ) {
    const name = nameOf(current);

    if (name !== undefined) {
      return name;
    }
  }

  return "<module>";
}

function nearestFunction(
  node: ts.Node,
): ts.FunctionLikeDeclaration | undefined {
  for (
    let current = node.parent;
    current !== undefined;
    current = current.parent
  ) {
    if (isFunctionLike(current)) {
      return current;
    }
  }

  return undefined;
}

function nodeAt(sourceFile: ts.SourceFile, position: number): ts.Node {
  let found: ts.Node = sourceFile;

  const visit = (node: ts.Node): void => {
    if (position >= node.getStart(sourceFile) && position < node.getEnd()) {
      found = node;
      ts.forEachChild(node, visit);
    }
  };

  visit(sourceFile);

  return found;
}

export function walk(node: ts.Node, visit: (node: ts.Node) => void): void {
  visit(node);
  ts.forEachChild(node, (child) => {
    walk(child, visit);
  });
}

/**
 * Where a declaration stands: its file, then the names from the nearest
 * interface, type or class down to it. A function or a method contributes
 * `name()`, so a parameter's type reads `runChecks().checks`.
 */
function declarationSite(declaration: ts.Node, root: string): string {
  const parts: string[] = [];

  for (
    let current: ts.Node | undefined = declaration;
    current !== undefined && !ts.isSourceFile(current);
    current = current.parent
  ) {
    if (
      ts.isPropertySignature(current) ||
      ts.isMethodSignature(current) ||
      ts.isPropertyDeclaration(current) ||
      ts.isParameter(current) ||
      ts.isVariableDeclaration(current) ||
      ts.isPropertyAssignment(current)
    ) {
      parts.unshift(current.name.getText());
    } else if (
      ts.isInterfaceDeclaration(current) ||
      ts.isTypeAliasDeclaration(current) ||
      ts.isClassDeclaration(current)
    ) {
      parts.unshift(current.name?.getText() ?? "<class>");

      break;
    } else if (
      ts.isFunctionDeclaration(current) ||
      ts.isMethodDeclaration(current)
    ) {
      parts.unshift(`${current.name?.getText() ?? "<function>"}()`);
    }
  }

  return `${relativeTo(root, declaration.getSourceFile().fileName)} › ${parts.join(".")}`;
}

/** `file › rest`, without its file. */
export const short = (site: string): string =>
  site.slice(site.indexOf(" › ") + 3);

/** A site with the path up to the package it lies in cut, when that is a dependency. */
export function librarySite(site: string): string {
  const at = site.lastIndexOf("node_modules/");

  return at === -1 ? site : site.slice(at + "node_modules/".length);
}

/** Does `site` start with `prefix` at the boundary of a name or a directory? */
function matchesPrefix(site: string, prefix: string): boolean {
  const next = site.charAt(prefix.length);

  return site.startsWith(prefix) && ["", ".", "(", " ", "/"].includes(next);
}

// ---------------------------------------------------------------------------
// What the census is told: the shape of the code it reads
// ---------------------------------------------------------------------------

export interface Layout {
  readonly root: string;
  /** The directory whose tsconfig the program is built under. */
  readonly project: string;
  /** The modules of the export map, relative to `root`. */
  readonly entries: readonly string[];
  /** The handed-out surfaces, by the module that exports the type. */
  readonly surfaces: ReadonlyMap<string, string>;
  /** Declaration containers whose members fold into one kind. */
  readonly families: readonly string[];
  /**
   * Declarations a value of the application travels through: internal ones,
   * and a library's as `librarySite` prints them.
   */
  readonly transports: ReadonlySet<string>;
  /** Internal declarations whose values are core's own, by prefix. */
  readonly hops: ReadonlySet<string>;
  /** The ban, as `declarationSite` prints the method; none outside core. */
  readonly ban: string | undefined;
  /** The emitter class, as `file › Class`. */
  readonly emitter: string;
  /** The function that adopts a thenable, as `declarationSite` prints it. */
  readonly adopter: string;
  /**
   * The calls that hold what a function handed to them returns, as
   * `librarySite` prints the callee and `#` the argument's index, each with
   * its verdict.
   */
  readonly holders: ReadonlyMap<string, string>;
  /**
   * The calls that give what a function handed to them returns, printed as the
   * holders are.
   */
  readonly runners: ReadonlySet<string>;
}

const LIB = /[/\\]node_modules[/\\]/u;

const isLibrary = (node: ts.Node): boolean =>
  LIB.test(node.getSourceFile().fileName);

const CONTAINERS = new Set([
  "Array",
  "ReadonlyArray",
  "Map",
  "ReadonlyMap",
  "Set",
  "ReadonlySet",
  "Promise",
  "PromiseLike",
]);

const SCALARS =
  ts.TypeFlags.StringLike |
  ts.TypeFlags.NumberLike |
  ts.TypeFlags.BigIntLike |
  ts.TypeFlags.BooleanLike |
  ts.TypeFlags.EnumLike |
  ts.TypeFlags.ESSymbolLike |
  ts.TypeFlags.VoidLike |
  ts.TypeFlags.Null |
  ts.TypeFlags.Never |
  ts.TypeFlags.Any |
  ts.TypeFlags.Unknown;

const isReadonly = (declaration: ts.Declaration): boolean =>
  (ts.getCombinedModifierFlags(declaration) & ts.ModifierFlags.Readonly) !== 0;

/** A member the application cannot reach: `private`, `protected` or `#`-named. */
const isHidden = (declaration: ts.Declaration): boolean =>
  (ts.getCombinedModifierFlags(declaration) &
    (ts.ModifierFlags.Private | ts.ModifierFlags.Protected)) !==
    0 ||
  (ts.isPropertyDeclaration(declaration) &&
    ts.isPrivateIdentifier(declaration.name));

const typeName = (type: ts.Type): string | undefined =>
  (type.aliasSymbol ?? type.getSymbol())?.getName();

/** The router a factory receives, and the errors core builds, are core's own. */
const CORE_TYPES = new Set(["Router", "RouterError"]);

const CONSTRAINED =
  ts.TypeFlags.TypeParameter |
  ts.TypeFlags.IndexedAccess |
  ts.TypeFlags.Conditional;

/** A type's members that are not the library's, with their declarations. */
function ownMembers(type: ts.Type): [ts.Symbol, ts.Declaration][] {
  return type.getProperties().flatMap((property) => {
    const declaration = property.valueDeclaration ?? property.declarations?.[0];

    return declaration === undefined || isLibrary(declaration)
      ? []
      : [[property, declaration] as [ts.Symbol, ts.Declaration]];
  });
}

// ---------------------------------------------------------------------------
// KINDS — the callable positions of what the application hands core
// ---------------------------------------------------------------------------

export class KindWalker {
  readonly kinds = new Map<string, string[]>();

  constructor(
    private readonly checker: ts.TypeChecker,
    private readonly layout: Layout,
  ) {}

  /** The kind a call-signature declaration belongs to, families folded. */
  kindOf(declaration: ts.Node): string {
    const site = declarationSite(declaration, this.layout.root);
    const family = this.layout.families.find((container) =>
      site.startsWith(`${container}.`),
    );

    return family === undefined ? site : `${family}.*`;
  }

  /** Every callable inside a type the APPLICATION provides. */
  walkIn(type: ts.Type, at: string, seen: ReadonlySet<ts.Type>): void {
    if (seen.has(type) || seen.size > 7 || type.flags & SCALARS) {
      return;
    }

    const inner = new Set(seen).add(type);

    if (type.isUnion() || type.isIntersection()) {
      for (const member of type.types) {
        this.walkIn(member, at, inner);
      }
    } else if (type.flags & CONSTRAINED) {
      const constraint = this.checker.getBaseConstraintOfType(type);

      if (constraint !== undefined && constraint !== type) {
        this.walkIn(constraint, at, inner);
      }
    } else if (!CORE_TYPES.has(typeName(type) ?? "")) {
      this.walkObject(type, at, inner);
    }
  }

  /** What a signature takes is the application's. */
  walkParameters(signature: ts.Signature, at: string): void {
    for (const parameter of signature.getParameters()) {
      this.walkIn(
        this.checker.getTypeOfSymbol(parameter),
        `${at}(${parameter.getName()})`,
        new Set(),
      );
    }
  }

  /** A surface core HANDS OUT: what the application passes or writes into it. */
  walkOut(type: ts.Type, at: string, depth = 0): void {
    for (const [property, declaration] of ownMembers(type).filter(
      ([, member]) => !isHidden(member),
    )) {
      const memberType = this.checker.getTypeOfSymbol(property);
      const member = `${at}.${property.getName()}`;
      const signatures = memberType.getCallSignatures();

      if (signatures.length > 0) {
        for (const signature of signatures) {
          this.walkParameters(signature, member);
        }
      } else if (
        !isReadonly(declaration) ||
        CONTAINERS.has(typeName(memberType) ?? "")
      ) {
        this.walkIn(memberType, member, new Set());
      } else {
        // A readonly slot: its writable callables are the application's, and
        // what its methods take is handed in like a surface's.
        this.recordWritable(memberType, member);

        if (depth < 2) {
          this.walkOut(memberType, member, depth + 1);
        }
      }
    }
  }

  private walkObject(
    type: ts.Type,
    at: string,
    seen: ReadonlySet<ts.Type>,
  ): void {
    const signatures = type.getCallSignatures();

    if (signatures.length === 0 && this.isLibraryType(type)) {
      this.walkContainer(type, at, seen);

      return;
    }

    this.record(at, type);

    // A factory's RESULT is the application's too.
    for (const signature of signatures) {
      this.walkIn(signature.getReturnType(), `${at}()=>`, seen);
    }

    for (const [property] of ownMembers(type)) {
      this.walkIn(
        this.checker.getTypeOfSymbol(property),
        `${at}.${property.getName()}`,
        seen,
      );
    }

    const index = type.getStringIndexType();

    if (index !== undefined) {
      this.walkIn(index, `${at}[string]`, seen);
    }
  }

  private record(at: string, type: ts.Type): void {
    for (const signature of type.getCallSignatures()) {
      // The checker synthesizes signatures with no declaration of their own,
      // for a union or an intersection; their parts are walked on their own.
      const declaration: ts.Declaration | undefined =
        signature.getDeclaration();

      if (declaration === undefined) {
        continue;
      }

      const kind = this.kindOf(declaration);

      this.kinds.set(kind, [...(this.kinds.get(kind) ?? []), at]);
    }
  }

  private recordWritable(type: ts.Type, at: string): void {
    for (const [property, declaration] of ownMembers(type)) {
      if (!isReadonly(declaration)) {
        this.record(
          `${at}.${property.getName()}`,
          this.checker.getTypeOfSymbol(property),
        );
      }
    }
  }

  private walkContainer(
    type: ts.Type,
    at: string,
    seen: ReadonlySet<ts.Type>,
  ): void {
    const name = typeName(type);

    if (name === undefined || !CONTAINERS.has(name)) {
      return;
    }

    const parameters =
      type.aliasTypeArguments ??
      this.checker.getTypeArguments(type as ts.TypeReference);

    for (const [index, argument] of parameters.entries()) {
      this.walkIn(argument, `${at}<${name}#${index}>`, seen);
    }
  }

  private isLibraryType(type: ts.Type): boolean {
    const declaration = type.getSymbol()?.declarations?.[0];

    return (
      ((type as ts.ObjectType).objectFlags & ts.ObjectFlags.Mapped) === 0 &&
      declaration !== undefined &&
      isLibrary(declaration)
    );
  }
}

function exportsOf(
  checker: ts.TypeChecker,
  sourceFile: ts.SourceFile,
): [string, ts.Symbol][] {
  const module = checker.getSymbolAtLocation(sourceFile);

  return (module === undefined ? [] : checker.getExportsOfModule(module)).map(
    (symbol) => [
      symbol.getName(),
      symbol.flags & ts.SymbolFlags.Alias
        ? checker.getAliasedSymbol(symbol)
        : symbol,
    ],
  );
}

export interface Kinds {
  /** Kind → the positions it was found at. */
  readonly kinds: ReadonlyMap<string, readonly string[]>;
  /** The object types the export map's functions and classes hand back. */
  readonly returned: ReadonlyMap<string, ts.Type>;
  readonly walker: KindWalker;
}

/** What an exported value can be called or constructed with. */
function signaturesOf(
  checker: ts.TypeChecker,
  symbol: ts.Symbol,
): ts.Signature[] {
  if (!(symbol.flags & ts.SymbolFlags.Value)) {
    return [];
  }

  const type = checker.getTypeOfSymbol(symbol);

  return [...type.getCallSignatures(), ...type.getConstructSignatures()];
}

function sourceOf(
  program: ts.Program,
  layout: Layout,
  file: string,
): ts.SourceFile {
  const sourceFile = program.getSourceFile(path.join(layout.root, file));

  if (sourceFile === undefined) {
    throw new Error(`not in the program: ${file}`);
  }

  return sourceFile;
}

export function deriveKinds(program: ts.Program, layout: Layout): Kinds {
  const checker = program.getTypeChecker();
  const walker = new KindWalker(checker, layout);
  const returned = new Map<string, ts.Type>();
  const exported = layout.entries.flatMap((entry) =>
    exportsOf(checker, sourceOf(program, layout, entry)),
  );

  for (const [name, symbol] of exported) {
    for (const signature of signaturesOf(checker, symbol)) {
      const result = signature.getReturnType();
      const resultName = typeName(result);

      walker.walkParameters(signature, name);

      if (resultName !== undefined && result.flags & ts.TypeFlags.Object) {
        returned.set(resultName, result);
      }
    }
  }

  for (const [surface, file] of layout.surfaces) {
    const found = exportsOf(checker, sourceOf(program, layout, file)).find(
      ([name]) => name === surface,
    );

    if (found === undefined) {
      throw new Error(`${file} exports no ${surface}`);
    }

    walker.walkOut(checker.getDeclaredTypeOfSymbol(found[1]), surface);
  }

  return { kinds: walker.kinds, returned, walker };
}

// ---------------------------------------------------------------------------
// PLACES — every call of the application's code
// ---------------------------------------------------------------------------

/**
 * The library members through which a call runs a value's own code: what
 * reads a thenable's `then`, and the invokers of a function.
 */
const PROTOCOL = new Set([
  "then",
  "catch",
  "finally",
  "call",
  "apply",
  "Reflect.apply",
  "Promise.resolve",
  "Promise.all",
  "Promise.allSettled",
  "Promise.race",
  "Promise.any",
]);

/** `Promise` or a capitalised name ending in it (`IntrinsicPromise`). */
const PROMISE_NAME = /^(?:[A-Z]\w*)?Promise$/u;

/**
 * `a.b.then` → `then`; `Reflect.apply` keeps its host, and a promise
 * constructor's static is keyed `Promise.x` whatever the constructor's name.
 */
function protocolMember(callee: ts.Expression): string | undefined {
  let expression = callee;

  while (
    ts.isParenthesizedExpression(expression) ||
    ts.isAsExpression(expression) ||
    ts.isNonNullExpression(expression)
  ) {
    expression = expression.expression;
  }

  if (!ts.isPropertyAccessExpression(expression)) {
    return undefined;
  }

  const host = expression.expression;
  const member = expression.name.text;

  if (!ts.isIdentifier(host)) {
    return member;
  }

  if (host.text === "Reflect") {
    return `Reflect.${member}`;
  }

  return PROMISE_NAME.test(host.text) ? `Promise.${member}` : member;
}

/** A call of `then`: `value.then(…)`, or `Reflect.apply(then, …)` of a `then` read before. */
export function callsThen(call: ts.Node): boolean {
  if (!ts.isCallExpression(call)) {
    return false;
  }

  const member = protocolMember(call.expression);

  if (member === "then") {
    return true;
  }

  const [target] = call.arguments;

  if (member !== "Reflect.apply" || target === undefined) {
    return false;
  }

  return ts.isPropertyAccessExpression(target)
    ? target.name.text === "then"
    : ts.isIdentifier(target) && target.text === "then";
}

const hasBody = (declaration: ts.Node): boolean =>
  isFunctionLike(declaration) && declaration.body !== undefined;

/** An overload signature of a function or method core implements. */
function isOverload(declaration: ts.Node, checker: ts.TypeChecker): boolean {
  if (
    !(
      ts.isFunctionDeclaration(declaration) ||
      ts.isMethodDeclaration(declaration)
    ) ||
    declaration.name === undefined
  ) {
    return false;
  }

  return (
    checker
      .getSymbolAtLocation(declaration.name)
      ?.declarations?.some((each) => hasBody(each)) ?? false
  );
}

type CallNode =
  ts.CallExpression | ts.NewExpression | ts.TaggedTemplateExpression;

const calleeOf = (call: CallNode): ts.Expression =>
  ts.isTaggedTemplateExpression(call) ? call.tag : call.expression;

export const isCall = (node: ts.Node): node is CallNode =>
  ts.isCallExpression(node) ||
  ts.isNewExpression(node) ||
  ts.isTaggedTemplateExpression(node);

export class PlaceCollector {
  readonly places = new Map<string, ts.Node[]>();
  readonly dispatched = new Map<string, ts.Node[]>();
  readonly ownProtocol = new Set<string>();
  readonly reached = new Set<string>();
  readonly transported = new Map<string, number>();
  readonly hopped = new Map<string, number>();
  readonly unclassified = new Set<string>();
  readonly unresolved: string[] = [];

  constructor(
    private readonly checker: ts.TypeChecker,
    private readonly layout: Layout,
    private readonly kinds: Kinds,
    private readonly ownProtocolKeys: ReadonlySet<string>,
  ) {}

  visit(call: CallNode): void {
    const declaration = this.checker
      .getResolvedSignature(call)
      ?.getDeclaration();
    const callee = calleeOf(call);

    if (declaration === undefined) {
      this.visitUnresolved(call);
    } else if (isLibrary(declaration)) {
      // A library's function type a kind is declared with, or a transport
      // names, is the application's; any other library call is protocol.
      if (
        this.kindsOfCallee(callee).length > 0 ||
        this.layout.transports.has(
          librarySite(declarationSite(declaration, this.layout.root)),
        )
      ) {
        this.visitDeclared(call, callee, declaration);
      } else {
        this.visitProtocol(call, callee);
      }
    } else if (hasBody(declaration) || isOverload(declaration, this.checker)) {
      this.visitOwn(call, declaration);
    } else {
      this.visitDeclared(call, callee, declaration);
    }
  }

  private keyOf(node: ts.Node, sign: string): string {
    const file = relativeTo(this.layout.root, node.getSourceFile().fileName);

    return `${file} › ${ownerOf(node)} › ${sign}`;
  }

  private add(key: string, call: ts.Node): void {
    this.places.set(key, [...(this.places.get(key) ?? []), call]);
  }

  private visitDeclared(
    call: CallNode,
    callee: ts.Expression,
    declaration: ts.Node,
  ): void {
    const site = librarySite(declarationSite(declaration, this.layout.root));
    const reached = this.kindsOfCallee(callee);
    const family = reached.find((kind) => kind.endsWith(".*"));

    for (const kind of reached) {
      this.reached.add(kind);
    }

    if (family !== undefined) {
      this.add(`${family.slice(0, -2)} › family`, call);
    } else if (reached.length > 0) {
      this.leaf(
        call,
        `call:${reached
          .map((kind) => short(kind))
          .toSorted(byText)
          .join(" | ")}`,
      );
    } else if (this.layout.transports.has(site)) {
      this.transported.set(site, (this.transported.get(site) ?? 0) + 1);
      this.leaf(call, `call:${short(site)}`);
    } else {
      const hop = [...this.layout.hops].find((prefix) =>
        matchesPrefix(site, prefix),
      );

      if (hop === undefined) {
        this.unclassified.add(site);
      } else {
        this.hopped.set(hop, (this.hopped.get(hop) ?? 0) + 1);
      }
    }
  }

  /** The kinds a callee's TYPE carries, every member of a union included. */
  private kindsOfCallee(callee: ts.Expression): string[] {
    const type = this.checker.getTypeAtLocation(callee);
    const kinds = new Set<string>();

    for (const member of type.isUnion() ? type.types : [type]) {
      for (const signature of member.getCallSignatures()) {
        const declaration: ts.Declaration | undefined =
          signature.getDeclaration();
        const kind =
          declaration === undefined
            ? undefined
            : this.kinds.walker.kindOf(declaration);

        if (kind !== undefined && this.kinds.kinds.has(kind)) {
          kinds.add(kind);
        }
      }
    }

    return [...kinds];
  }

  /** A leaf the emitter dispatches is not a place: its `emit` is. */
  private leaf(call: ts.Node, sign: string): void {
    const key = this.keyOf(call, sign);

    if (this.isDispatched(call)) {
      this.dispatched.set(key, [...(this.dispatched.get(key) ?? []), call]);
    } else {
      this.add(key, call);
    }
  }

  /** Inside the emitter's module, or inside a function handed to its `on`. */
  private isDispatched(call: ts.Node): boolean {
    const [file] = this.layout.emitter.split(" › ", 1);

    if (relativeTo(this.layout.root, call.getSourceFile().fileName) === file) {
      return true;
    }

    const holder = nearestFunction(call)?.parent;
    const registration =
      holder !== undefined && ts.isCallExpression(holder)
        ? this.checker.getResolvedSignature(holder)?.getDeclaration()
        : undefined;

    return (
      registration !== undefined &&
      declarationSite(registration, this.layout.root) ===
        `${this.layout.emitter}.on()`
    );
  }

  private visitUnresolved(call: CallNode): void {
    const callee = calleeOf(call);
    // A class with no constructor of its own has no signature to resolve to,
    // for a `new` of it or for the `super()` of a class that extends it.
    const created =
      ts.isNewExpression(call) || callee.kind === ts.SyntaxKind.SuperKeyword
        ? this.checker.getTypeAtLocation(callee).getSymbol()
        : undefined;
    const declaredHere = created?.declarations?.some(
      (declaration) => ts.isClassLike(declaration) && !isLibrary(declaration),
    );

    if (declaredHere !== true) {
      this.unresolved.push(this.keyOf(call, callee.getText()));
    }
  }

  private visitProtocol(call: CallNode, callee: ts.Expression): void {
    const member = protocolMember(callee);

    if (member === undefined || !PROTOCOL.has(member)) {
      return;
    }

    const key = this.keyOf(call, `then:${member}`);

    if (this.ownProtocolKeys.has(key)) {
      this.ownProtocol.add(key);
    } else {
      this.leaf(call, `then:${member}`);
    }
  }

  private visitOwn(call: CallNode, declaration: ts.Node): void {
    if (
      ts.isCallExpression(call) &&
      declarationSite(declaration, this.layout.root) ===
        `${this.layout.emitter}.emit()`
    ) {
      this.add(
        this.keyOf(call, `emit:${call.arguments[0]?.getText() ?? ""}`),
        call,
      );
    }
  }
}

// ---------------------------------------------------------------------------
// WINDOWS — the regions whose counters the ban reads
// ---------------------------------------------------------------------------

export interface Window {
  /** `file › owner [counter]`. */
  readonly key: string;
  readonly region: ts.TryStatement;
}

/** The member an expression reads: `this.#depth > 0` → `#depth`. */
function readMember(expression: ts.Expression): string | undefined {
  const read = ts.isBinaryExpression(expression) ? expression.left : expression;

  return ts.isPropertyAccessExpression(read) ? read.name.text : undefined;
}

/**
 * The counters the ban reads: each predicate it calls is a method whose body
 * is one `return` of a member.
 */
function banCounters(program: ts.Program, layout: Layout): Set<string> {
  const { ban } = layout;
  const counters = new Set<string>();

  if (ban === undefined) {
    return counters;
  }

  const checker = program.getTypeChecker();
  const sourceFile = program.getSourceFile(
    path.join(layout.root, ban.split(" › ", 1)[0]),
  );

  if (sourceFile === undefined) {
    throw new Error(`not in the program: ${ban}`);
  }

  walk(sourceFile, (node) => {
    if (
      !ts.isMethodDeclaration(node) ||
      declarationSite(node, layout.root) !== ban
    ) {
      return;
    }

    walk(node, (inner) => {
      const predicate = ts.isCallExpression(inner)
        ? checker.getResolvedSignature(inner)?.getDeclaration()
        : undefined;
      const statements =
        predicate !== undefined && ts.isMethodDeclaration(predicate)
          ? (predicate.body?.statements ?? [])
          : [];
      const [only] = statements;
      const counter =
        statements.length === 1 &&
        only !== undefined &&
        ts.isReturnStatement(only) &&
        only.expression !== undefined
          ? readMember(only.expression)
          : undefined;

      if (counter !== undefined) {
        counters.add(counter);
      }
    });
  });

  return counters;
}

/** `x.c++`, `++x.c` or `x.c = true` raise `c`; `--` and `= false` lower it. */
function stepOf(node: ts.Node): { counter: string; up: boolean } | undefined {
  if (
    (ts.isPostfixUnaryExpression(node) || ts.isPrefixUnaryExpression(node)) &&
    ts.isPropertyAccessExpression(node.operand) &&
    (node.operator === ts.SyntaxKind.PlusPlusToken ||
      node.operator === ts.SyntaxKind.MinusMinusToken)
  ) {
    return {
      counter: node.operand.name.text,
      up: node.operator === ts.SyntaxKind.PlusPlusToken,
    };
  }

  if (
    ts.isBinaryExpression(node) &&
    node.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
    ts.isPropertyAccessExpression(node.left) &&
    (node.right.kind === ts.SyntaxKind.TrueKeyword ||
      node.right.kind === ts.SyntaxKind.FalseKeyword)
  ) {
    return {
      counter: node.left.name.text,
      up: node.right.kind === ts.SyntaxKind.TrueKeyword,
    };
  }

  return undefined;
}

/** The steps of `counter` in `node` itself, nested functions left out. */
function stepsIn(node: ts.Node, counter: string, up: boolean): ts.Node[] {
  const steps: ts.Node[] = [];

  const visit = (child: ts.Node): void => {
    const step = stepOf(child);

    if (step?.counter === counter && step.up === up) {
      steps.push(child);
    }

    if (!isFunctionLike(child)) {
      ts.forEachChild(child, visit);
    }
  };

  ts.forEachChild(node, visit);

  return steps;
}

/**
 * A window: a `try` whose `finally` lowers a counter the ban reads, in a
 * function that raises it before the `try`.
 */
function deriveWindows(
  sourceFiles: readonly ts.SourceFile[],
  counters: ReadonlySet<string>,
  root: string,
): Window[] {
  const windows: Window[] = [];

  for (const sourceFile of sourceFiles) {
    walk(sourceFile, (node) => {
      const fn = nearestFunction(node);

      if (
        !ts.isTryStatement(node) ||
        node.finallyBlock === undefined ||
        fn === undefined
      ) {
        return;
      }

      for (const counter of counters) {
        if (
          stepsIn(node.finallyBlock, counter, false).length > 0 &&
          stepsIn(fn, counter, true).some(
            (step) => step.getStart() < node.getStart(),
          )
        ) {
          windows.push({
            key: `${relativeTo(root, sourceFile.fileName)} › ${ownerOf(node)} [${counter}]`,
            region: node,
          });
        }
      }
    });
  }

  return windows;
}

/** Inside the `try` of `window`, in the function that opens it. */
const inWindow = (node: ts.Node, window: Window): boolean =>
  node.getSourceFile() === window.region.getSourceFile() &&
  node.getStart() >= window.region.tryBlock.getStart() &&
  node.getEnd() <= window.region.tryBlock.getEnd() &&
  nearestFunction(node) === nearestFunction(window.region);

/**
 * `x`, `a.x` or `this.x`: the expression a reference stands in, or nothing
 * for a mention in a comment.
 */
function referenceExpression(
  sourceFile: ts.SourceFile,
  start: number,
): ts.Node | undefined {
  let expression = nodeAt(sourceFile, start);

  if (
    !(ts.isIdentifier(expression) || ts.isPrivateIdentifier(expression)) ||
    expression.getStart() !== start
  ) {
    return undefined;
  }

  while (
    ts.isPropertyAccessExpression(expression.parent) &&
    expression.parent.name === expression
  ) {
    expression = expression.parent;
  }

  return expression;
}

/** The name a function is called by: its own, or what it is assigned to. */
function leadOf(fn: ts.Node): ts.Node | undefined {
  if (ts.isFunctionDeclaration(fn) || ts.isMethodDeclaration(fn)) {
    return fn.name;
  }

  const holder = fn.parent;

  return (ts.isArrowFunction(fn) || ts.isFunctionExpression(fn)) &&
    (ts.isVariableDeclaration(holder) ||
      ts.isPropertyAssignment(holder) ||
      ts.isPropertyDeclaration(holder))
    ? holder.name
    : undefined;
}

const isModuleSpecifier = (node: ts.Node): boolean =>
  ts.findAncestor(
    node,
    (ancestor) =>
      ts.isImportDeclaration(ancestor) || ts.isExportDeclaration(ancestor),
  ) !== undefined;

/**
 * The name of a member another type declares: a bag's interface answers for
 * its object literal, and the calls through that interface are references of
 * their own.
 */
const isMemberName = (node: ts.Node): boolean =>
  (ts.isPropertySignature(node.parent) ||
    ts.isMethodSignature(node.parent) ||
    ts.isPropertyDeclaration(node.parent) ||
    ts.isMethodDeclaration(node.parent) ||
    ts.isPropertyAssignment(node.parent)) &&
  node.parent.name === node;

interface Reach {
  readonly service: ts.LanguageService;
  readonly program: ts.Program;
}

/**
 * Does every path of callers reach `name` through one of `windows`? A
 * reference that hands the function on as a value is a path the census
 * cannot follow, so it answers no.
 */
function reachedOnlyThrough(
  name: ts.Node,
  windows: readonly Window[],
  reach: Reach,
  seen: Set<string>,
): boolean {
  const id = `${name.getSourceFile().fileName}:${name.getStart()}`;

  if (seen.has(id)) {
    return true;
  }

  if (seen.size > 8) {
    return false;
  }

  seen.add(id);

  const references = (
    reach.service.findReferences(
      name.getSourceFile().fileName,
      name.getStart(),
    ) ?? []
  )
    .flatMap((group) => group.references)
    .filter((reference) => !reference.isDefinition);

  return (
    references.length > 0 &&
    references.every((reference) => {
      const sourceFile = reach.program.getSourceFile(reference.fileName);

      if (sourceFile === undefined) {
        return false;
      }

      const expression = referenceExpression(
        sourceFile,
        reference.textSpan.start,
      );

      if (
        expression === undefined ||
        isModuleSpecifier(expression) ||
        isMemberName(expression)
      ) {
        return true;
      }

      const { parent } = expression;

      if (ts.isCallExpression(parent) && parent.expression === expression) {
        const caller = nearestFunction(parent);
        const lead = caller === undefined ? undefined : leadOf(caller);

        return (
          windows.some((window) => inWindow(parent, window)) ||
          (lead !== undefined && reachedOnlyThrough(lead, windows, reach, seen))
        );
      }

      // An alias in a wiring bag: `X: ctx.X`.
      return (
        ts.isPropertyAssignment(parent) &&
        parent.initializer === expression &&
        reachedOnlyThrough(parent.name, windows, reach, seen)
      );
    })
  );
}

/** Inside one of `windows`, or reached only through them. */
export function heldBy(
  call: ts.Node,
  windows: readonly Window[],
  reach: Reach,
): boolean {
  const fn = nearestFunction(call);
  const lead = fn === undefined ? undefined : leadOf(fn);

  return (
    windows.some((window) => inWindow(call, window)) ||
    (lead !== undefined && reachedOnlyThrough(lead, windows, reach, new Set()))
  );
}

// ---------------------------------------------------------------------------
// RESULTS — what becomes of the value a call of the application's code returns
// ---------------------------------------------------------------------------

/** A path's states: the binding holds nothing yet, holds the value, let it go. */
const UNBORN = 1;
const LIVE = 2;
const DONE = 4;

/** Path states at a normal completion, at a `break` and at a `continue`. */
interface Flow {
  readonly next: number;
  readonly brk: number;
  readonly cont: number;
}

const flowOf = (next: number, brk = 0, cont = 0): Flow => ({ next, brk, cont });

const join = (a: Flow, b: Flow): Flow =>
  flowOf(a.next | b.next, a.brk | b.brk, a.cont | b.cont);

/** The paths that held the value let it go. */
export const settle = (state: number): number =>
  state & LIVE ? (state & ~LIVE) | DONE : state;

const HELD = ["consumed:", "awaited:", "returned:"];

export const isHeld = (end: string): boolean =>
  HELD.some((kind) => end.startsWith(kind));

const COMBINATORS = new Set(["Promise.all", "Promise.race", "Promise.any"]);

const FLOW = new Set([
  ts.SyntaxKind.QuestionQuestionToken,
  ts.SyntaxKind.BarBarToken,
  ts.SyntaxKind.AmpersandAmpersandToken,
]);

const EQUALITY = new Set([
  ts.SyntaxKind.EqualsEqualsEqualsToken,
  ts.SyntaxKind.ExclamationEqualsEqualsToken,
  ts.SyntaxKind.EqualsEqualsToken,
  ts.SyntaxKind.ExclamationEqualsToken,
]);

const COMPARISON = new Set([
  ...EQUALITY,
  ts.SyntaxKind.InstanceOfKeyword,
  ts.SyntaxKind.InKeyword,
]);

/**
 * `typeof x === "<one of these>"`: the walk takes such a value for no
 * thenable. A function with a `then` is one only to a contrived caller, and
 * core calls a function rather than awaiting it.
 */
const NOT_OBJECT = new Set([
  "bigint",
  "boolean",
  "function",
  "number",
  "string",
  "symbol",
  "undefined",
]);

const isWrapper = (
  node: ts.Node,
): node is
  | ts.ParenthesizedExpression
  | ts.AsExpression
  | ts.NonNullExpression
  | ts.SatisfiesExpression
  | ts.TypeAssertion =>
  ts.isParenthesizedExpression(node) ||
  ts.isAsExpression(node) ||
  ts.isNonNullExpression(node) ||
  ts.isSatisfiesExpression(node) ||
  ts.isTypeAssertionExpression(node);

/** The outermost parenthesis, `as`, `!` or `satisfies` around `node`. */
function outerOf(node: ts.Expression): ts.Expression {
  let current = node;

  while (isWrapper(current.parent)) {
    current = current.parent;
  }

  return current;
}

/** Is `node` the argument `layout.adopter` takes, parentheses and casts aside? */
export function isAdopted(
  checker: ts.TypeChecker,
  node: ts.Node,
  layout: Layout,
): boolean {
  if (!ts.isExpression(node)) {
    return false;
  }

  const outer = outerOf(node);
  const { parent } = outer;
  const declaration =
    ts.isCallExpression(parent) && parent.arguments[0] === outer
      ? checker.getResolvedSignature(parent)?.getDeclaration()
      : undefined;

  return (
    declaration !== undefined &&
    declarationSite(declaration, layout.root) === layout.adopter
  );
}

/** What parentheses, `as`, `!` and `satisfies` wrap. */
function innerOf(node: ts.Expression): ts.Expression {
  let current = node;

  while (isWrapper(current)) {
    current = current.expression;
  }

  return current;
}

const isAssignment = (node: ts.Node): node is ts.BinaryExpression =>
  ts.isBinaryExpression(node) &&
  node.operatorToken.kind >= ts.SyntaxKind.FirstAssignment &&
  node.operatorToken.kind <= ts.SyntaxKind.LastAssignment;

/** An expression statement or a `void` discards the value. */
function isDropped(node: ts.Expression): boolean {
  const { parent } = outerOf(node);

  return ts.isExpressionStatement(parent) || ts.isVoidExpression(parent);
}

const isUndefinedLiteral = (node: ts.Expression): boolean => {
  const inner = innerOf(node);

  return (
    (ts.isIdentifier(inner) && inner.text === "undefined") ||
    ts.isVoidExpression(inner)
  );
};

const isPrimitiveLiteral = (node: ts.Expression): boolean => {
  const inner = innerOf(node);

  return (
    isUndefinedLiteral(inner) ||
    inner.kind === ts.SyntaxKind.NullKeyword ||
    inner.kind === ts.SyntaxKind.TrueKeyword ||
    inner.kind === ts.SyntaxKind.FalseKeyword ||
    ts.isStringLiteralLike(inner) ||
    ts.isNumericLiteral(inner) ||
    ts.isBigIntLiteral(inner)
  );
};

const isLoop = (node: ts.Node): node is ts.IterationStatement =>
  ts.isForStatement(node) ||
  ts.isForOfStatement(node) ||
  ts.isForInStatement(node) ||
  ts.isWhileStatement(node) ||
  ts.isDoStatement(node);

/** A read that asks about the value and lets it be. */
function isTest(parent: ts.Node, outer: ts.Expression): boolean {
  if (ts.isTypeOfExpression(parent)) {
    return true;
  }

  if (ts.isBinaryExpression(parent)) {
    const kind = parent.operatorToken.kind;

    return (
      COMPARISON.has(kind) ||
      (kind === ts.SyntaxKind.AmpersandAmpersandToken && parent.left === outer)
    );
  }

  if (ts.isPrefixUnaryExpression(parent)) {
    return parent.operator === ts.SyntaxKind.ExclamationToken;
  }

  if (ts.isCallExpression(parent) && parent.expression !== outer) {
    return protocolMember(parent.expression) === "isArray";
  }

  return (
    ((ts.isIfStatement(parent) ||
      ts.isWhileStatement(parent) ||
      ts.isDoStatement(parent)) &&
      parent.expression === outer) ||
    ((ts.isConditionalExpression(parent) || ts.isForStatement(parent)) &&
      parent.condition === outer)
  );
}

/** Where a binding's value is lost at the end: its block, or its function. */
function scopeOf(declaration: ts.Node): ts.Node {
  if (ts.isParameter(declaration)) {
    return declaration.parent;
  }

  const list = declaration.parent;
  const blockScoped =
    ts.isVariableDeclarationList(list) &&
    (list.flags & ts.NodeFlags.BlockScoped) !== 0;

  for (
    let current: ts.Node | undefined = declaration.parent;
    current !== undefined;
    current = current.parent
  ) {
    if (isFunctionLike(current) || (blockScoped && ts.isBlock(current))) {
      return current;
    }
  }

  return declaration.getSourceFile();
}

/** A node's identity: a call and its callee start at the same offset. */
export const position = (node: ts.Node): string =>
  `${node.getSourceFile().fileName}:${node.getStart()}-${node.getEnd()}:${node.kind}`;

const addAll = (target: Set<string>, ends: Iterable<string>): void => {
  for (const end of ends) {
    target.add(end);
  }
};

const printed = (ends: Iterable<string>): string =>
  [...ends].toSorted(byText).join(" | ");

/** Mode of a binding: it holds the value, or an array the value was pushed to. */
type Mode = "value" | "array";

/** The value is no thenable on that branch of a test. */
interface Vacuity {
  readonly onTrue: boolean;
  readonly onFalse: boolean;
}

const NO_VACUITY: Vacuity = { onTrue: false, onFalse: false };

type Item =
  | { readonly kind: "birth" }
  | { readonly kind: "capture" }
  | { readonly kind: "ref"; readonly ref: ts.Identifier }
  | {
      readonly kind: "executor";
      readonly fn: ts.ArrowFunction | ts.FunctionExpression;
    };

/**
 * One binding through the statements of its function, path by path. A path
 * that leaves the function, or the block that declares the binding, while
 * the binding still holds the value drops it.
 */
class PathWalk {
  readonly ends = new Set<string>();
  readonly #catches: number[] = [];
  readonly #executors: { fn: ts.Node; state: number }[] = [];
  readonly #at: string;

  constructor(
    private readonly walker: ResultWalker,
    private readonly symbol: ts.Symbol,
    private readonly birth: ts.Node | undefined,
    private readonly scope: ts.Node,
    private readonly mode: Mode,
    fn: ts.Node,
  ) {
    this.#at = nameOf(fn) ?? ownerOf(fn);
  }

  run(fn: ts.FunctionLikeDeclaration): void {
    const { body } = fn;

    if (body === undefined) {
      return;
    }

    const entry = this.birth === undefined ? LIVE : UNBORN;
    const result = ts.isBlock(body)
      ? this.#block(body, entry)
      : flowOf(this.#simple(body, entry));

    this.#exit(result.next | result.brk | result.cont);
  }

  #exit(state: number): void {
    if (state & LIVE) {
      this.ends.add(`dropped:${this.#at}`);
    }
  }

  #statements(list: readonly ts.Statement[], entry: number): Flow {
    let next = entry;
    let brk = 0;
    let cont = 0;

    for (const statement of list) {
      if (next === 0) {
        break;
      }

      const result = this.#statement(statement, next);

      next = result.next;
      brk |= result.brk;
      cont |= result.cont;
    }

    return flowOf(next, brk, cont);
  }

  #block(block: ts.Block, entry: number): Flow {
    const result = this.#statements(block.statements, entry);

    if (block !== this.scope) {
      return result;
    }

    // The block that declares the binding ends: its value is lost.
    this.#exit(result.next | result.brk | result.cont);

    const out = (state: number): number => (state === 0 ? 0 : UNBORN);

    return flowOf(out(result.next), out(result.brk), out(result.cont));
  }

  #statement(statement: ts.Statement, state: number): Flow {
    if (ts.isBlock(statement)) {
      return this.#block(statement, state);
    }

    if (ts.isReturnStatement(statement) || ts.isThrowStatement(statement)) {
      const after =
        statement.expression === undefined
          ? state
          : this.#simple(statement.expression, state);

      this.#leave(statement, after, ts.isThrowStatement(statement));

      return flowOf(0);
    }

    if (ts.isIfStatement(statement)) {
      return this.#if(statement, state);
    }

    if (ts.isTryStatement(statement)) {
      return this.#try(statement, state);
    }

    if (ts.isSwitchStatement(statement)) {
      return this.#switch(statement, state);
    }

    if (isLoop(statement)) {
      return this.#loop(statement, state);
    }

    if (ts.isBreakStatement(statement)) {
      return flowOf(0, state);
    }

    if (ts.isContinueStatement(statement)) {
      return flowOf(0, 0, state);
    }

    if (ts.isLabeledStatement(statement)) {
      return this.#statement(statement.statement, state);
    }

    if (
      ts.isFunctionDeclaration(statement) ||
      ts.isClassDeclaration(statement) ||
      ts.isInterfaceDeclaration(statement) ||
      ts.isTypeAliasDeclaration(statement) ||
      ts.isEnumDeclaration(statement) ||
      ts.isEmptyStatement(statement)
    ) {
      return flowOf(state);
    }

    return flowOf(this.#simple(statement, state));
  }

  /** A `return` or a `throw`: to a `catch`, out of an executor, or out. */
  #leave(statement: ts.Node, state: number, thrown: boolean): void {
    const catches = this.#catches.length;

    if (thrown && catches > 0) {
      this.#catches[catches - 1] |= state;

      return;
    }

    const executor = this.#executors.at(-1);

    if (executor !== undefined && nearestFunction(statement) === executor.fn) {
      executor.state |= state;

      return;
    }

    this.#exit(state);
  }

  #if(statement: ts.IfStatement, entry: number): Flow {
    const state = this.#simple(statement.expression, entry);
    const decided = this.walker.decide(statement.expression);
    const vacuity = this.#vacuity(statement.expression);

    if (state & LIVE && (vacuity.onTrue || vacuity.onFalse)) {
      this.walker.discard("narrowing");
    }

    const onTrue = vacuity.onTrue ? settle(state) : state;
    const onFalse = vacuity.onFalse ? settle(state) : state;
    const yes =
      decided === false
        ? flowOf(0)
        : this.#statement(statement.thenStatement, onTrue);
    let no = flowOf(onFalse);

    if (decided === true) {
      no = flowOf(0);
    } else if (statement.elseStatement !== undefined) {
      no = this.#statement(statement.elseStatement, onFalse);
    }

    return join(yes, no);
  }

  #try(statement: ts.TryStatement, entry: number): Flow {
    const { catchClause, finallyBlock } = statement;

    if (catchClause !== undefined) {
      this.#catches.push(0);
    }

    let result = this.#block(statement.tryBlock, entry);

    if (catchClause !== undefined) {
      const caught = this.#catches.pop() ?? 0;

      if (caught !== 0) {
        result = join(result, this.#block(catchClause.block, caught));
      }
    }

    if (finallyBlock !== undefined) {
      const after = this.#block(finallyBlock, result.next);

      result = flowOf(
        after.next,
        result.brk | after.brk,
        result.cont | after.cont,
      );
    }

    return result;
  }

  #switch(statement: ts.SwitchStatement, entry: number): Flow {
    const state = this.#simple(statement.expression, entry);
    let fall = 0;
    let next = 0;
    let cont = 0;
    let hasDefault = false;

    for (const clause of statement.caseBlock.clauses) {
      hasDefault ||= ts.isDefaultClause(clause);

      const result = this.#statements(clause.statements, state | fall);

      fall = result.next;
      next |= result.brk;
      cont |= result.cont;
    }

    return flowOf(next | fall | (hasDefault ? 0 : state), 0, cont);
  }

  #loop(statement: ts.IterationStatement, entry: number): Flow {
    let head = entry;

    if (ts.isForStatement(statement) && statement.initializer !== undefined) {
      head = this.#simple(statement.initializer, head);
    }

    if (ts.isForOfStatement(statement) || ts.isForInStatement(statement)) {
      head = this.#simple(statement.expression, head);
    }

    let brk = 0;

    // The lattice has three states, so the loop's paths settle in as many rounds.
    for (let round = 0; round < 4; round++) {
      let tested = head;

      if (ts.isForStatement(statement) && statement.condition !== undefined) {
        tested = this.#simple(statement.condition, tested);
      } else if (ts.isWhileStatement(statement)) {
        tested = this.#simple(statement.expression, tested);
      }

      const body = this.#statement(statement.statement, tested);
      let back = body.next | body.cont;

      brk |= body.brk;

      if (ts.isForStatement(statement) && statement.incrementor !== undefined) {
        back = this.#simple(statement.incrementor, back);
      } else if (ts.isDoStatement(statement)) {
        back = this.#simple(statement.expression, back);
      }

      if ((head | back) === head) {
        break;
      }

      head |= back;
    }

    return flowOf(head | brk);
  }

  /** The uses of the binding inside `node`, in the order they run. */
  #simple(node: ts.Node, entry: number): number {
    let state = entry;

    for (const item of this.#items(node)) {
      if (state === 0) {
        break;
      }

      switch (item.kind) {
        case "birth": {
          state = (state & ~(UNBORN | DONE)) | LIVE;

          break;
        }
        case "executor": {
          state = this.#executor(item.fn, state);

          break;
        }
        case "capture": {
          if (state & LIVE) {
            this.ends.add(`escaped:${this.#at} (a closure captures it)`);
            state = settle(state);
          }

          break;
        }
        default: {
          state = this.#use(item.ref, state);
        }
      }
    }

    return state;
  }

  #items(node: ts.Node): Item[] {
    const items: Item[] = [];

    const visit = (current: ts.Node): void => {
      const executor = this.walker.executorOf(current);

      if (executor !== undefined) {
        items.push({ kind: "executor", fn: executor });
      } else if (current !== node && isFunctionLike(current)) {
        if (this.#mentions(current)) {
          items.push({ kind: "capture" });
        }

        return;
      } else if (this.#isRef(current)) {
        items.push({ kind: "ref", ref: current as ts.Identifier });
      } else {
        ts.forEachChild(current, visit);
      }

      if (current === this.birth) {
        items.push({ kind: "birth" });
      }
    };

    visit(node);

    return items;
  }

  #mentions(node: ts.Node): boolean {
    return (
      this.#isRef(node) ||
      ts.forEachChild(node, (child) => this.#mentions(child)) === true
    );
  }

  #isRef(node: ts.Node): boolean {
    if (!ts.isIdentifier(node)) {
      return false;
    }

    const { parent } = node;

    if (ts.isShorthandPropertyAssignment(parent) && parent.name === node) {
      return (
        this.walker.checker.getShorthandAssignmentValueSymbol(parent) ===
        this.symbol
      );
    }

    if (
      (ts.isVariableDeclaration(parent) ||
        ts.isParameter(parent) ||
        ts.isBindingElement(parent)) &&
      parent.name === node
    ) {
      return false;
    }

    return this.walker.checker.getSymbolAtLocation(node) === this.symbol;
  }

  #use(ref: ts.Identifier, state: number): number {
    if (!this.walker.reachable(ref)) {
      this.walker.discard("seam");

      return state;
    }

    if (!(state & LIVE)) {
      if (state & DONE) {
        this.walker.discard("after-hold");
      }

      return state;
    }

    const outer = outerOf(ref);
    const { parent } = outer;

    if (isAssignment(parent) && parent.left === outer) {
      // `??=` keeps a value the binding holds; `=` replaces it.
      if (parent.operatorToken.kind !== ts.SyntaxKind.EqualsToken) {
        return state;
      }

      this.ends.add(`dropped:${this.#at}`);

      return (state & ~LIVE) | UNBORN;
    }

    if (
      isTest(parent, outer) ||
      ts.isExpressionStatement(parent) ||
      ts.isVoidExpression(parent)
    ) {
      this.walker.discard("test");

      return state;
    }

    if (this.mode === "array") {
      return this.#arrayUse(outer, state);
    }

    addAll(this.ends, this.walker.valueFate(outer));

    return settle(state);
  }

  #arrayUse(outer: ts.Expression, state: number): number {
    const { parent } = outer;

    if (
      ts.isPropertyAccessExpression(parent) &&
      parent.expression === outer &&
      ["length", "push"].includes(parent.name.text)
    ) {
      return state;
    }

    if (ts.isCallExpression(parent) && parent.expression !== outer) {
      addAll(
        this.ends,
        this.walker.arrayFate(parent, parent.arguments.indexOf(outer)),
      );
    } else {
      this.ends.add(`escaped:${this.#at} (${ts.SyntaxKind[parent.kind]})`);
    }

    return settle(state);
  }

  /** `new Promise(executor)` runs its executor in place. */
  #executor(
    fn: ts.ArrowFunction | ts.FunctionExpression,
    entry: number,
  ): number {
    const outer = this.#catches.splice(0);

    this.#executors.push({ fn, state: 0 });

    const result = ts.isBlock(fn.body)
      ? this.#statements(fn.body.statements, entry)
      : flowOf(this.#simple(fn.body, entry));
    const completed = this.#executors.pop()?.state ?? 0;

    this.#catches.push(...outer);

    return result.next | result.brk | completed;
  }

  #vacuity(test: ts.Expression): Vacuity {
    const expression = innerOf(test);

    if (
      ts.isPrefixUnaryExpression(expression) &&
      expression.operator === ts.SyntaxKind.ExclamationToken
    ) {
      const inner = this.#vacuity(expression.operand);

      return { onTrue: inner.onFalse, onFalse: inner.onTrue };
    }

    if (ts.isBinaryExpression(expression)) {
      return this.#binaryVacuity(expression);
    }

    if (this.#isSubject(expression)) {
      return { onTrue: false, onFalse: true };
    }

    const [argument] = ts.isCallExpression(expression)
      ? expression.arguments
      : [];

    return argument !== undefined &&
      ts.isCallExpression(expression) &&
      expression.expression.getText() === "Array.isArray" &&
      this.#isSubject(argument)
      ? { onTrue: true, onFalse: false }
      : NO_VACUITY;
  }

  #binaryVacuity(expression: ts.BinaryExpression): Vacuity {
    const kind = expression.operatorToken.kind;

    if (
      kind === ts.SyntaxKind.AmpersandAmpersandToken ||
      kind === ts.SyntaxKind.BarBarToken
    ) {
      const left = this.#vacuity(expression.left);
      const right = this.#vacuity(expression.right);

      return kind === ts.SyntaxKind.AmpersandAmpersandToken
        ? {
            onTrue: left.onTrue || right.onTrue,
            onFalse: left.onFalse && right.onFalse,
          }
        : {
            onTrue: left.onTrue && right.onTrue,
            onFalse: left.onFalse || right.onFalse,
          };
    }

    if (!EQUALITY.has(kind)) {
      return NO_VACUITY;
    }

    const known =
      this.#equalityVacuity(expression.left, expression.right) ??
      this.#equalityVacuity(expression.right, expression.left);
    const equal =
      kind === ts.SyntaxKind.EqualsEqualsEqualsToken ||
      kind === ts.SyntaxKind.EqualsEqualsToken;

    if (known === undefined) {
      return NO_VACUITY;
    }

    return equal ? known : { onTrue: known.onFalse, onFalse: known.onTrue };
  }

  /** `subject === other`, read as if the operator were `===`. */
  #equalityVacuity(
    subject: ts.Expression,
    other: ts.Expression,
  ): Vacuity | undefined {
    const inner = innerOf(subject);
    const literal = innerOf(other);

    if (this.#isSubject(inner) && isPrimitiveLiteral(literal)) {
      return { onTrue: true, onFalse: false };
    }

    if (
      !ts.isTypeOfExpression(inner) ||
      !this.#isSubject(inner.expression) ||
      !ts.isStringLiteralLike(literal)
    ) {
      return undefined;
    }

    if (NOT_OBJECT.has(literal.text)) {
      return { onTrue: true, onFalse: false };
    }

    return literal.text === "object"
      ? { onTrue: false, onFalse: true }
      : undefined;
  }

  #isSubject(node: ts.Expression): boolean {
    return this.#isRef(innerOf(node));
  }
}

/** The call sites a function value reaches, and where else it goes. */
interface Flowed {
  readonly calls: readonly ts.Expression[];
  readonly ends: ReadonlySet<string>;
}

const merged = (parts: readonly Flowed[]): Flowed => ({
  calls: parts.flatMap((part) => part.calls),
  ends: new Set(parts.flatMap((part) => [...part.ends])),
});

export const lost = (why: string): Flowed => ({
  calls: [],
  ends: new Set([why]),
});

/** One call of a function whose parameters decide the walk. */
interface Seam {
  readonly fn: ts.Node;
  readonly call: ts.CallExpression;
}

/**
 * The walk of a value: each path to its first holder — a `catch` it reaches
 * (`consumed`), an `await` of it (`awaited`), a hand-off to the application
 * (`returned`) — or to where it is lost (`dropped`, `escaped`).
 */
class ResultWalker {
  readonly checker: ts.TypeChecker;
  /** A promise core builds around a held value → the ends of its own walk. */
  readonly derived = new Map<string, Set<string>>();
  /** The calls through which the emitter runs its listeners. */
  readonly dispatch: readonly ts.Node[];
  /** Filter → how many candidates it set aside. */
  readonly discarded = new Map<string, number>();
  /** `file:line` of each adoption, `allSettled` and `catch` the walks reached. */
  readonly reached = new Set<string>();
  /** The holders and the runners a hand-off reached, as `Layout` names them. */
  readonly held = new Set<string>();
  #seam: Seam | undefined;
  #enclosing: ReadonlySet<ts.Node> = new Set();
  #consulted: ts.Node | undefined;
  #memo = new Map<string, Set<string>>();
  readonly #flows = new Map<string, Flowed>();
  readonly #active = new Set<string>();
  readonly #reads = new Map<string, ts.Expression[]>();
  readonly #placeCalls: ReadonlySet<ts.Node>;

  constructor(
    private readonly found: Walked,
    private readonly layout: Layout,
  ) {
    this.checker = found.program.getTypeChecker();
    this.#placeCalls = new Set(
      [...found.places.values(), ...found.dispatched.values()].flat(),
    );

    const [emitterFile] = layout.emitter.split(" › ", 1);

    this.dispatch = [...found.dispatched]
      .filter(
        ([key]) =>
          key.startsWith(`${emitterFile} › `) &&
          key.slice(key.lastIndexOf(" › ") + 3).startsWith("call:"),
      )
      .flatMap(([, calls]) => calls);
  }

  /**
   * What becomes of the value each of `calls` returns. Where a test or a call
   * of a parameter of a function around the call decides the walk, the walk
   * runs once per call of that function, and the verdict names each.
   */
  resultOf(calls: readonly ts.Node[]): string {
    const plain = new Set<string>();
    const bySeam = new Map<string, Set<string>>();

    for (const call of calls) {
      this.#begin(call, undefined);

      const ends = this.valueFate(call as ts.Expression);
      const decider = this.#consulted;
      const seams = (
        decider === undefined ? [] : this.#callsOf(decider).calls
      ).filter((seam) => ts.isCallExpression(seam));

      if (decider === undefined || seams.length < 2) {
        addAll(plain, ends);
        continue;
      }

      for (const seam of seams) {
        this.#begin(call, { fn: decider, call: seam });

        const label = ownerOf(seam);
        const atSeam = bySeam.get(label) ?? new Set<string>();

        addAll(atSeam, this.valueFate(call as ts.Expression));
        bySeam.set(label, atSeam);
      }
    }

    const seams = [...bySeam]
      .toSorted(([a], [b]) => byText(a, b))
      .map(([label, ends]) => [label, printed([...plain, ...ends])] as const);

    return new Set(seams.map(([, ends]) => ends)).size > 1
      ? seams.map(([label, ends]) => `${label}: ${ends}`).join("; ")
      : (seams[0]?.[1] ?? printed(plain));
  }

  discard(filter: string): void {
    this.discarded.set(filter, (this.discarded.get(filter) ?? 0) + 1);
  }

  /** The ends of a value that no binding holds besides the expression itself. */
  valueFate(expression: ts.Expression): Set<string> {
    const outer = outerOf(expression);
    const { parent } = outer;
    const at = ownerOf(outer);

    if (
      ts.isExpressionStatement(parent) ||
      ts.isVoidExpression(parent) ||
      isTest(parent, outer)
    ) {
      return new Set([`dropped:${at}`]);
    }

    if (ts.isAwaitExpression(parent)) {
      return this.#awaited(parent);
    }

    if (ts.isReturnStatement(parent)) {
      return this.#returned(nearestFunction(parent));
    }

    if (ts.isArrowFunction(parent) && parent.body === outer) {
      return this.#returned(parent);
    }

    if (ts.isVariableDeclaration(parent) && parent.initializer === outer) {
      return ts.isIdentifier(parent.name)
        ? this.bindingFate(parent.name, parent, "value")
        : new Set([`escaped:${at} (destructured)`]);
    }

    if (isAssignment(parent) && parent.right === outer) {
      return this.#assigned(parent);
    }

    return this.#carried(outer, at);
  }

  /** A binding from `birth` on, or a parameter, through its function. */
  bindingFate(
    name: ts.Identifier,
    birth: ts.Node | undefined,
    mode: Mode,
  ): Set<string> {
    const key = `binding:${mode}:${position(name)}:${birth === undefined ? "" : position(birth)}`;

    return this.#remember(key, () => {
      const symbol = this.checker.getSymbolAtLocation(name);
      const declaration = name.parent;
      const fn = ts.isParameter(declaration)
        ? declaration.parent
        : nearestFunction(declaration);

      if (symbol === undefined || fn === undefined || !isFunctionLike(fn)) {
        return new Set([`escaped:${ownerOf(name)} (not a local)`]);
      }

      const walk = new PathWalk(
        this,
        symbol,
        birth,
        scopeOf(declaration),
        mode,
        fn,
      );

      walk.run(fn);

      return walk.ends;
    });
  }

  /** An argument whose value is an array the value was pushed to. */
  arrayFate(call: ts.CallExpression, index: number): Set<string> {
    const member = protocolMember(call.expression);

    if (member === "Promise.allSettled") {
      return this.#settled(call);
    }

    if (member !== undefined && COMBINATORS.has(member)) {
      return this.valueFate(call);
    }

    return this.#intoParameters(call, index, "array");
  }

  /** `new Promise(executor)`, a subclass's included: the executor runs inline. */
  executorOf(
    node: ts.Node,
  ): ts.ArrowFunction | ts.FunctionExpression | undefined {
    if (!ts.isNewExpression(node)) {
      return undefined;
    }

    const [executor] = node.arguments ?? [];

    return executor !== undefined &&
      (ts.isArrowFunction(executor) || ts.isFunctionExpression(executor)) &&
      this.checker.getTypeAtLocation(node).getProperty("then") !== undefined
      ? executor
      : undefined;
  }

  /**
   * A test that compares a parameter of a function around the place with
   * `undefined`, answered for the seam the walk runs for.
   */
  decide(test: ts.Expression): boolean | undefined {
    const inner = innerOf(test);

    if (
      !ts.isBinaryExpression(inner) ||
      !EQUALITY.has(inner.operatorToken.kind)
    ) {
      return undefined;
    }

    let subject: ts.Expression | undefined;

    if (isUndefinedLiteral(inner.right)) {
      subject = inner.left;
    } else if (isUndefinedLiteral(inner.left)) {
      subject = inner.right;
    }

    const parameter =
      subject === undefined ? undefined : this.#enclosingParameter(subject);

    if (parameter === undefined) {
      return undefined;
    }

    this.#consulted ??= parameter.fn;

    if (this.#seam?.fn !== parameter.fn) {
      return undefined;
    }

    const absent = this.#isAbsent(this.#seam.call.arguments[parameter.index]);
    const kind = inner.operatorToken.kind;

    return absent === undefined
      ? undefined
      : (kind === ts.SyntaxKind.EqualsEqualsEqualsToken ||
          kind === ts.SyntaxKind.EqualsEqualsToken) === absent;
  }

  /** Under the seam, does no ruled-out branch hold `node`? */
  reachable(node: ts.Node): boolean {
    for (
      let child: ts.Node = node, current = node.parent;
      !ts.isSourceFile(current);
      child = current, current = current.parent
    ) {
      if (
        ts.isConditionalExpression(current) &&
        this.#excluded(current, child)
      ) {
        return false;
      }

      if (ts.isIfStatement(current) && child !== current.expression) {
        const decided = this.decide(current.expression);

        if (
          (decided === true && child === current.elseStatement) ||
          (decided === false && child === current.thenStatement)
        ) {
          return false;
        }
      }
    }

    return true;
  }

  #begin(call: ts.Node, seam: Seam | undefined): void {
    const enclosing = new Set<ts.Node>();

    for (
      let current = nearestFunction(call);
      current !== undefined;
      current = nearestFunction(current)
    ) {
      enclosing.add(current);
    }

    this.#seam = seam;
    this.#enclosing = enclosing;
    this.#consulted = undefined;
    this.#memo = new Map();
    this.#flows.clear();
  }

  /** Records the line of the name `call` calls, where a text scan finds it. */
  #reach(call: ts.CallExpression): void {
    const callee = innerOf(call.expression);
    const name = ts.isPropertyAccessExpression(callee) ? callee.name : callee;
    const sourceFile = call.getSourceFile();
    const { line } = sourceFile.getLineAndCharacterOfPosition(name.getStart());

    this.reached.add(
      `${relativeTo(this.layout.root, sourceFile.fileName)}:${line + 1}`,
    );
  }

  #remember(key: string, compute: () => Set<string>): Set<string> {
    const known = this.#memo.get(key);

    if (known !== undefined) {
      return known;
    }

    if (this.#active.has(key)) {
      return new Set();
    }

    this.#active.add(key);

    try {
      const ends = compute();

      this.#memo.set(key, ends);

      return ends;
    } finally {
      this.#active.delete(key);
    }
  }

  /** The ends of a value an enclosing expression carries on or hands on. */
  #carried(outer: ts.Expression, at: string): Set<string> {
    const { parent } = outer;

    if (ts.isConditionalExpression(parent) && parent.condition !== outer) {
      if (this.#excluded(parent, outer)) {
        this.discard("seam");

        return new Set();
      }

      return this.valueFate(parent);
    }

    if (ts.isBinaryExpression(parent) && FLOW.has(parent.operatorToken.kind)) {
      return this.valueFate(parent);
    }

    if (ts.isCallExpression(parent) && parent.expression !== outer) {
      return this.#argument(parent, parent.arguments.indexOf(outer));
    }

    if (ts.isPropertyAccessExpression(parent) && parent.expression === outer) {
      return this.#receiver(parent);
    }

    if (ts.isArrayLiteralExpression(parent)) {
      return this.#element(parent);
    }

    if (
      (ts.isPropertyAssignment(parent) && parent.initializer === outer) ||
      ts.isShorthandPropertyAssignment(parent)
    ) {
      return this.#reached(this.#storedReads(parent), at);
    }

    return new Set([`escaped:${at} (${ts.SyntaxKind[parent.kind]})`]);
  }

  /** An argument known to be `undefined`, known not to be, or neither. */
  #isAbsent(argument: ts.Expression | undefined): boolean | undefined {
    if (argument === undefined || isUndefinedLiteral(argument)) {
      return true;
    }

    const type = this.checker.getTypeAtLocation(argument);
    const parts = type.isUnion() ? type.types : [type];
    const maybe =
      ts.TypeFlags.Any |
      ts.TypeFlags.Unknown |
      ts.TypeFlags.Undefined |
      ts.TypeFlags.Void;

    return parts.some((part) => part.flags & maybe) ? undefined : false;
  }

  #enclosingParameter(
    expression: ts.Expression,
  ): { fn: ts.SignatureDeclaration; index: number } | undefined {
    const inner = innerOf(expression);
    const declaration = ts.isIdentifier(inner)
      ? this.checker.getSymbolAtLocation(inner)?.valueDeclaration
      : undefined;

    if (
      declaration === undefined ||
      !ts.isParameter(declaration) ||
      !this.#enclosing.has(declaration.parent)
    ) {
      return undefined;
    }

    return {
      fn: declaration.parent,
      index: declaration.parent.parameters.indexOf(declaration),
    };
  }

  /** A branch of `conditional` the seam rules out. */
  #excluded(conditional: ts.ConditionalExpression, branch: ts.Node): boolean {
    const decided = this.decide(conditional.condition);

    return (
      (decided === true && branch === conditional.whenFalse) ||
      (decided === false && branch === conditional.whenTrue)
    );
  }

  #awaited(node: ts.AwaitExpression): Set<string> {
    const fn = nearestFunction(node);
    const at = ownerOf(node);

    if (fn !== undefined) {
      this.#derive(`${at} › async`, () => this.#returned(fn));
    }

    return new Set([`awaited:${at}`]);
  }

  #derive(key: string, compute: () => Set<string>): void {
    const ends = this.#remember(`derived:${key}`, compute);
    const known = this.derived.get(key) ?? new Set<string>();

    addAll(known, ends);
    this.derived.set(key, known);
  }

  /** What becomes of a value `fn` returns: the fate of each of its calls. */
  #returned(fn: ts.Node | undefined): Set<string> {
    if (fn === undefined) {
      return new Set(["escaped:<module> (a return outside a function)"]);
    }

    const seam = this.#seam?.fn === fn ? this.#seam.call : undefined;

    return this.#remember(`calls:${position(fn)}`, () => {
      const { calls, ends } =
        seam === undefined
          ? this.#callsOf(fn)
          : { calls: [seam], ends: new Set<string>() };
      const out = new Set(ends);

      for (const call of calls) {
        addAll(out, this.valueFate(call));
      }

      return out;
    });
  }

  #assigned(assignment: ts.BinaryExpression): Set<string> {
    const target = innerOf(assignment.left);
    const at = ownerOf(assignment);

    if (assignment.operatorToken.kind !== ts.SyntaxKind.EqualsToken) {
      return new Set([`escaped:${at} (a compound assignment)`]);
    }

    if (ts.isIdentifier(target)) {
      const declaration =
        this.checker.getSymbolAtLocation(target)?.valueDeclaration;

      return declaration !== undefined &&
        (ts.isVariableDeclaration(declaration) ||
          ts.isParameter(declaration)) &&
        ts.isIdentifier(declaration.name)
        ? this.bindingFate(declaration.name, assignment, "value")
        : new Set([`escaped:${at} (not a local)`]);
    }

    return ts.isPropertyAccessExpression(target)
      ? this.#reached(this.#propertyReads(target.name), at)
      : new Set([`escaped:${at} (${ts.SyntaxKind[target.kind]})`]);
  }

  /** The fate of a stored value: the union of what each read does with it. */
  #reached(
    reads: readonly ts.Expression[] | undefined,
    at: string,
  ): Set<string> {
    if (reads === undefined) {
      return new Set([`escaped:${at} (an object no type of core's describes)`]);
    }

    if (reads.length === 0) {
      return new Set([`dropped:${at}`]);
    }

    const ends = new Set<string>();

    for (const read of reads) {
      addAll(ends, this.valueFate(read));
    }

    return ends;
  }

  #argument(call: ts.CallExpression, index: number): Set<string> {
    if (this.#isAdoption(call)) {
      this.#reach(call);

      return this.valueFate(call);
    }

    const member = protocolMember(call.expression);

    if (member === "Promise.allSettled") {
      return this.#settled(call);
    }

    if (member !== undefined && COMBINATORS.has(member)) {
      return this.valueFate(call);
    }

    const holder = member === "push" ? this.#pushedTo(call) : undefined;

    if (holder !== undefined) {
      return this.bindingFate(holder, call, "array");
    }

    if (this.#placeCalls.has(call)) {
      return new Set([`returned:${this.#parameterName(call, index)}`]);
    }

    return this.#intoParameters(call, index, "value");
  }

  #intoParameters(
    call: ts.CallExpression,
    index: number,
    mode: Mode,
  ): Set<string> {
    const targets = this.#targetsOf(call);
    const at = ownerOf(call);

    if (targets === undefined || targets.length === 0) {
      return new Set([
        `escaped:${at} (an argument of ${call.expression.getText()})`,
      ]);
    }

    const ends = new Set<string>();

    for (const target of targets) {
      const parameter = target.parameters[index];

      if (
        parameter === undefined ||
        parameter.dotDotDotToken !== undefined ||
        !ts.isIdentifier(parameter.name)
      ) {
        ends.add(`escaped:${at} (a rest or destructured parameter)`);
      } else {
        addAll(ends, this.bindingFate(parameter.name, undefined, mode));
      }
    }

    return ends;
  }

  /** `arr.push(value)` on a local array: the array holds the value now. */
  #pushedTo(call: ts.CallExpression): ts.Identifier | undefined {
    const callee = innerOf(call.expression);
    const receiver = ts.isPropertyAccessExpression(callee)
      ? innerOf(callee.expression)
      : undefined;
    const declaration =
      receiver !== undefined && ts.isIdentifier(receiver)
        ? this.checker.getSymbolAtLocation(receiver)?.valueDeclaration
        : undefined;

    return declaration !== undefined &&
      (ts.isVariableDeclaration(declaration) || ts.isParameter(declaration)) &&
      ts.isIdentifier(declaration.name) &&
      this.checker.isArrayType(
        this.checker.getNonNullableType(
          this.checker.getTypeAtLocation(declaration.name),
        ),
      )
      ? declaration.name
      : undefined;
  }

  #receiver(access: ts.PropertyAccessExpression): Set<string> {
    const call = access.parent;
    const member = access.name.text;
    const at = ownerOf(access);

    if (!ts.isCallExpression(call) || call.expression !== access) {
      return new Set([`escaped:${at} (reads .${member})`]);
    }

    if (
      member === "catch" ||
      (member === "then" && call.arguments.length > 1)
    ) {
      this.#reach(call);

      if (isDropped(call)) {
        return new Set([`consumed:${at}`]);
      }

      this.#derive(`${at} › then`, () => this.valueFate(call));

      return new Set([`awaited:${at}`]);
    }

    return member === "then" || member === "finally"
      ? this.valueFate(call)
      : new Set([`escaped:${at} (.${member}())`]);
  }

  #element(array: ts.ArrayLiteralExpression): Set<string> {
    const { parent } = outerOf(array);
    const member = ts.isCallExpression(parent)
      ? protocolMember(parent.expression)
      : undefined;

    if (ts.isCallExpression(parent) && member === "Promise.allSettled") {
      return this.#settled(parent);
    }

    return ts.isCallExpression(parent) &&
      member !== undefined &&
      COMBINATORS.has(member)
      ? this.valueFate(parent)
      : new Set([`escaped:${ownerOf(array)} (an array element)`]);
  }

  /** `allSettled` never rejects: kept, its results are read; dropped, they are not. */
  #settled(call: ts.CallExpression): Set<string> {
    this.#reach(call);

    return new Set([
      `${isDropped(call) ? "consumed" : "awaited"}:${ownerOf(call)}`,
    ]);
  }

  #isAdoption(call: ts.CallExpression): boolean {
    const declaration = this.checker
      .getResolvedSignature(call)
      ?.getDeclaration();

    return (
      declaration !== undefined &&
      declarationSite(declaration, this.layout.root) === this.layout.adopter
    );
  }

  #parameterName(call: ts.CallExpression, index: number): string {
    return (
      this.checker
        .getResolvedSignature(call)
        ?.getParameters()
        [index]?.getName() ?? String(index)
    );
  }

  /** The functions with a body a call can run. */
  #targetsOf(
    call: ts.CallExpression,
  ): ts.FunctionLikeDeclaration[] | undefined {
    const declaration = this.checker
      .getResolvedSignature(call)
      ?.getDeclaration();

    if (declaration !== undefined && hasBody(declaration)) {
      return [declaration as ts.FunctionLikeDeclaration];
    }

    if (
      declaration !== undefined &&
      (ts.isFunctionDeclaration(declaration) ||
        ts.isMethodDeclaration(declaration)) &&
      declaration.name !== undefined &&
      isOverload(declaration, this.checker)
    ) {
      const implementation = this.checker
        .getSymbolAtLocation(declaration.name)
        ?.declarations?.find((each) => hasBody(each));

      return implementation === undefined
        ? undefined
        : [implementation as ts.FunctionLikeDeclaration];
    }

    return this.#resolveCallee(call.expression);
  }

  /** What a callee expression holds: a function, a local holding one, a parameter's arguments. */
  #resolveCallee(
    expression: ts.Expression,
  ): ts.FunctionLikeDeclaration[] | undefined {
    const inner = innerOf(expression);

    if (ts.isArrowFunction(inner) || ts.isFunctionExpression(inner)) {
      return [inner];
    }

    if (!ts.isIdentifier(inner)) {
      return undefined;
    }

    const symbol = this.checker.getSymbolAtLocation(inner);
    const resolved =
      symbol !== undefined && symbol.flags & ts.SymbolFlags.Alias
        ? this.checker.getAliasedSymbol(symbol)
        : symbol;
    const declaration = resolved?.valueDeclaration;

    if (declaration === undefined) {
      return undefined;
    }

    if (hasBody(declaration)) {
      return [declaration as ts.FunctionLikeDeclaration];
    }

    if (ts.isVariableDeclaration(declaration)) {
      return declaration.initializer === undefined
        ? undefined
        : this.#resolveCallee(declaration.initializer);
    }

    if (!ts.isParameter(declaration)) {
      return undefined;
    }

    const fn = declaration.parent;
    const index = fn.parameters.indexOf(declaration);

    if (this.#enclosing.has(fn)) {
      this.#consulted ??= fn;
    }

    const sites =
      this.#seam?.fn === fn ? [this.#seam.call] : this.#callsOf(fn).calls;

    return sites.flatMap((site) => {
      const argument = ts.isCallExpression(site)
        ? site.arguments[index]
        : undefined;

      return argument === undefined
        ? []
        : (this.#resolveCallee(argument) ?? []);
    });
  }

  /** Where the calls of a function are, following the function as a value. */
  #callsOf(fn: ts.Node): Flowed {
    if (
      (ts.isFunctionDeclaration(fn) || ts.isMethodDeclaration(fn)) &&
      fn.name !== undefined
    ) {
      const reads = this.#readsOf(fn.name, "binding");

      // No caller in core: the application calls it.
      return reads.length === 0
        ? lost(`returned:${nameOf(fn) ?? ""}`)
        : merged(reads.map((read) => this.#functionFlow(read)));
    }

    return ts.isArrowFunction(fn) || ts.isFunctionExpression(fn)
      ? this.#functionFlow(fn)
      : lost(`escaped:${ownerOf(fn)} (${ts.SyntaxKind[fn.kind]})`);
  }

  /** Where a function value goes: the calls of it, and what else it reaches. */
  #functionFlow(expression: ts.Expression): Flowed {
    const key = `${position(expression)}:${this.#seam === undefined ? "" : position(this.#seam.call)}`;
    const known = this.#flows.get(key);

    if (known !== undefined) {
      return known;
    }

    this.#flows.set(key, { calls: [], ends: new Set() });

    const reachable = this.reachable(expression);

    if (!reachable) {
      this.discard("seam");
    }

    const result = reachable
      ? this.#functionStep(expression)
      : { calls: [], ends: new Set<string>() };

    this.#flows.set(key, result);

    return result;
  }

  #functionStep(expression: ts.Expression): Flowed {
    const outer = outerOf(expression);
    const { parent } = outer;
    const at = ownerOf(outer);

    if (ts.isCallExpression(parent)) {
      return parent.expression === outer
        ? { calls: [parent], ends: new Set() }
        : this.#handed(parent, parent.arguments.indexOf(outer));
    }

    if (ts.isVariableDeclaration(parent) && parent.initializer === outer) {
      return ts.isIdentifier(parent.name)
        ? this.#readsFlow(this.#readsOf(parent.name, "binding"))
        : lost(`escaped:${at} (destructured)`);
    }

    if (isAssignment(parent) && parent.right === outer) {
      return this.#assignedFlow(parent, at);
    }

    if (
      ts.isReturnStatement(parent) ||
      (ts.isArrowFunction(parent) && parent.body === outer)
    ) {
      return this.#returnedFlow(
        ts.isReturnStatement(parent) ? nearestFunction(parent) : parent,
        at,
      );
    }

    return this.#carriedFlow(outer, at);
  }

  /** Where a function value an enclosing expression or object carries goes. */
  #carriedFlow(outer: ts.Expression, at: string): Flowed {
    const { parent } = outer;

    if (
      (ts.isConditionalExpression(parent) && parent.condition !== outer) ||
      (ts.isBinaryExpression(parent) && FLOW.has(parent.operatorToken.kind))
    ) {
      return this.#functionFlow(parent);
    }

    if (
      (ts.isPropertyAssignment(parent) && parent.initializer === outer) ||
      ts.isShorthandPropertyAssignment(parent)
    ) {
      const reads = this.#storedReads(parent);

      if (reads === undefined) {
        return lost(`escaped:${at} (an object no type of core's describes)`);
      }

      // No reader here: whoever is handed the object calls it.
      return reads.length === 0
        ? this.#functionFlow(parent.parent)
        : this.#readsFlow(reads);
    }

    if (ts.isBindingElement(parent) && ts.isIdentifier(parent.name)) {
      return this.#readsFlow(this.#readsOf(parent.name, "binding"));
    }

    return lost(`escaped:${at} (${ts.SyntaxKind[parent.kind]})`);
  }

  /** Where a function value goes from the local or the property it is assigned to. */
  #assignedFlow(assignment: ts.BinaryExpression, at: string): Flowed {
    const target = innerOf(assignment.left);
    const declaration = ts.isIdentifier(target)
      ? this.checker.getSymbolAtLocation(target)?.valueDeclaration
      : undefined;

    if (
      declaration !== undefined &&
      ts.isVariableDeclaration(declaration) &&
      ts.isIdentifier(declaration.name)
    ) {
      return this.#readsFlow(this.#readsOf(declaration.name, "binding"));
    }

    const reads = ts.isPropertyAccessExpression(target)
      ? this.#propertyReads(target.name)
      : undefined;

    return reads === undefined
      ? lost(`escaped:${at} (assigned)`)
      : this.#readsFlow(reads);
  }

  /** Where a function value a function returns goes: through its callers. */
  #returnedFlow(fn: ts.Node | undefined, at: string): Flowed {
    const callers =
      fn === undefined
        ? lost(`escaped:${at} (a return outside a function)`)
        : this.#callsOf(fn);

    return merged([
      { calls: [], ends: callers.ends },
      ...callers.calls.map((call) => this.#functionFlow(call)),
    ]);
  }

  #readsFlow(reads: readonly ts.Expression[]): Flowed {
    return merged(reads.map((read) => this.#functionFlow(read)));
  }

  /** A function value handed to a call. */
  #handed(call: ts.CallExpression, index: number): Flowed {
    const declaration = this.checker
      .getResolvedSignature(call)
      ?.getDeclaration();

    if (
      declaration !== undefined &&
      declarationSite(declaration, this.layout.root) ===
        `${this.layout.emitter}.on()`
    ) {
      return {
        calls: this.dispatch as readonly ts.Expression[],
        ends: new Set(),
      };
    }

    const holder =
      declaration === undefined
        ? undefined
        : `${librarySite(declarationSite(declaration, this.layout.root))}#${index}`;
    const held =
      holder === undefined ? undefined : this.layout.holders.get(holder);

    if (holder !== undefined && held !== undefined) {
      this.held.add(holder);

      return lost(held);
    }

    if (holder !== undefined && this.layout.runners.has(holder)) {
      this.held.add(holder);

      return { calls: [call], ends: new Set() };
    }

    if (this.#placeCalls.has(call)) {
      return lost(`returned:${this.#parameterName(call, index)}`);
    }

    const targets = this.#targetsOf(call);
    const at = ownerOf(call);

    if (targets === undefined || targets.length === 0) {
      return lost(
        `escaped:${at} (an argument of ${call.expression.getText()})`,
      );
    }

    return merged(
      targets.map((target) => {
        const parameter = target.parameters[index];

        return parameter !== undefined &&
          parameter.dotDotDotToken === undefined &&
          ts.isIdentifier(parameter.name)
          ? this.#readsFlow(this.#readsOf(parameter.name, "binding"))
          : lost(`escaped:${at} (a rest or destructured parameter)`);
      }),
    );
  }

  /** The reads of the property an object literal's member writes. */
  #storedReads(
    member: ts.PropertyAssignment | ts.ShorthandPropertyAssignment,
  ): ts.Expression[] | undefined {
    const literal = member.parent;
    const contextual = this.checker.getContextualType(literal);
    const property =
      contextual === undefined
        ? undefined
        : this.checker
            .getNonNullableType(contextual)
            .getProperty(member.name.getText());
    const declaration =
      property?.valueDeclaration ?? property?.declarations?.[0];

    return declaration === undefined ||
      declaration === member ||
      !(
        ts.isPropertySignature(declaration) ||
        ts.isPropertyDeclaration(declaration)
      )
      ? undefined
      : this.#readsOf(declaration.name, "property");
  }

  #propertyReads(name: ts.MemberName): ts.Expression[] | undefined {
    const symbol = this.checker.getSymbolAtLocation(name);
    const declaration = symbol?.valueDeclaration ?? symbol?.declarations?.[0];

    return declaration !== undefined &&
      (ts.isPropertySignature(declaration) ||
        ts.isPropertyDeclaration(declaration))
      ? this.#readsOf(declaration.name, "property")
      : undefined;
  }

  /**
   * The expressions that read a declaration: a local's, from its function; a
   * module's function, a method's or a property's, from the language service.
   */
  #readsOf(name: ts.Node, kind: "binding" | "property"): ts.Expression[] {
    const key = `${kind}:${position(name)}`;
    const known = this.#reads.get(key);

    if (known !== undefined) {
      return known;
    }

    const reads = (
      this.found.service.findReferences(
        name.getSourceFile().fileName,
        name.getStart(),
      ) ?? []
    )
      .flatMap((group) => group.references)
      .flatMap((reference) => {
        const sourceFile = this.found.program.getSourceFile(reference.fileName);
        const expression =
          sourceFile === undefined
            ? undefined
            : referenceExpression(sourceFile, reference.textSpan.start);

        if (
          expression === undefined ||
          (sourceFile === name.getSourceFile() &&
            reference.textSpan.start === name.getStart()) ||
          isModuleSpecifier(expression) ||
          isMemberName(expression) ||
          (kind === "property" &&
            ts.isShorthandPropertyAssignment(expression.parent)) ||
          (ts.isBindingElement(expression.parent) &&
            expression.parent.name === expression &&
            kind === "binding")
        ) {
          return [];
        }

        const outer = outerOf(expression as ts.Expression);

        return isAssignment(outer.parent) && outer.parent.left === outer
          ? []
          : [expression as ts.Expression];
      });

    this.#reads.set(key, reads);

    return reads;
  }
}

interface Results {
  /** Place key → what becomes of the value its calls return. */
  readonly verdicts: ReadonlyMap<string, string>;
  /** A promise core builds around a held value → the ends of its own walk. */
  readonly derived: ReadonlyMap<string, string>;
  /** Filter → how many candidates it set aside. */
  readonly discarded: ReadonlyMap<string, number>;
  /** `file:line` of each adoption, `allSettled` and `catch` the walks reached. */
  readonly reached: ReadonlySet<string>;
  /** The holders a hand-off reached, as `Layout.holders` names them. */
  readonly held: ReadonlySet<string>;
}

export const signOf = (key: string): string =>
  key.slice(key.lastIndexOf(" › ") + 3);

/**
 * The verdict of every place and dispatched leaf. An `emit` place stands for
 * the listeners the emitter runs, so its verdict is that of the emitter's own
 * calls of them.
 */
export function deriveResults(found: Walked, layout: Layout): Results {
  const walker = new ResultWalker(found, layout);
  const verdicts = new Map<string, string>();

  for (const [key, calls] of [...found.places, ...found.dispatched]) {
    verdicts.set(
      key,
      walker.resultOf(
        signOf(key).startsWith("emit:") ? walker.dispatch : calls,
      ),
    );
  }

  return {
    verdicts,
    derived: new Map(
      [...walker.derived].map(([key, ends]) => [key, printed(ends)]),
    ),
    discarded: walker.discarded,
    reached: walker.reached,
    held: walker.held,
  };
}

/** The ends of a verdict, its seams' labels aside. */
export const endsOf = (verdict: string): string[] =>
  verdict
    .split("; ")
    .flatMap((part) =>
      part.slice(part.includes(": ") ? part.indexOf(": ") + 2 : 0).split(" | "),
    );

// ---------------------------------------------------------------------------
// The census
// ---------------------------------------------------------------------------

/** What the result walk reads of a census. */
export interface Walked extends Reach {
  /** Place key → the calls it stands for. */
  readonly places: ReadonlyMap<string, readonly ts.Node[]>;
  /** Leaves the emitter dispatches, with their calls: their `emit` is the place. */
  readonly dispatched: ReadonlyMap<string, readonly ts.Node[]>;
}

interface Census extends Walked {
  readonly kinds: Kinds;
  /** Protocol calls on values core owns, as the ledger names them. */
  readonly ownProtocol: ReadonlySet<string>;
  /** The kinds a leaf of their own type calls. */
  readonly reached: ReadonlySet<string>;
  /** Transport → how many calls go through it. */
  readonly transported: ReadonlyMap<string, number>;
  /** Hop prefix → how many calls it accounts for. */
  readonly hopped: ReadonlyMap<string, number>;
  /** Internal declarations no ledger names. */
  readonly unclassified: ReadonlySet<string>;
  /** Calls the checker resolves to no declaration. */
  readonly unresolved: readonly string[];
  readonly counters: ReadonlySet<string>;
  readonly windows: readonly Window[];
}

export function census(
  layout: Layout,
  files: readonly string[],
  ownProtocolKeys: ReadonlySet<string>,
  overrides: ReadonlyMap<string, string> = new Map(),
): Census {
  const service = languageService(files, overrides, layout.project);
  const program = service.getProgram();

  if (program === undefined) {
    throw new Error("no program");
  }

  const sourceFiles = files.map((file) => {
    const sourceFile = program.getSourceFile(file);

    if (sourceFile === undefined) {
      throw new Error(`not in the program: ${file}`);
    }

    return sourceFile;
  });
  const kinds = deriveKinds(program, layout);
  const collector = new PlaceCollector(
    program.getTypeChecker(),
    layout,
    kinds,
    ownProtocolKeys,
  );

  for (const sourceFile of sourceFiles) {
    walk(sourceFile, (node) => {
      if (isCall(node)) {
        collector.visit(node);
      }
    });
  }

  const counters = banCounters(program, layout);

  return {
    kinds,
    places: collector.places,
    dispatched: collector.dispatched,
    ownProtocol: collector.ownProtocol,
    reached: collector.reached,
    transported: collector.transported,
    hopped: collector.hopped,
    unclassified: collector.unclassified,
    unresolved: collector.unresolved,
    counters,
    windows: deriveWindows(sourceFiles, counters, layout.root),
    service,
    program,
  };
}
