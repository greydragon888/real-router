// The census sees LEAVES, not stacks: a new stack to an existing leaf outside
// a window is invisible to it, and the behavioural cells of that window hold it.
//
// Where core calls the application's code (#2786). Core runs that code in the
// middle of its own operations, and a navigation started there is refused only
// where `Router.#assertNotReentrant` counts the moment. The census derives
// three sets and pins each by equality:
// - KINDS — the callable positions of what the application hands core, read
//   from the published types;
// - PLACES — every call of one, keyed by declaration; where the event emitter
//   dispatches the call, the `emit` is the place;
// - WINDOWS — the try/finally regions whose counters the ban reads.
//
// Every place carries a verdict. `counted` is held by the code: the place
// stands inside its window, or every path of callers reaches it through that
// window. Any other verdict says why the place may run outside every window,
// and lapses when no call of the place does. A leaf that stacks of different
// verdicts share carries the strongest: `unsupported`, then `by-design`, then
// `harmless`, then `inherits`.
//
// Every place, and every leaf the emitter dispatches, carries a second verdict
// (#3112): what becomes of the value its call returns. A walk follows that
// value through the code, path by path, to the function that holds it, and a
// path where nothing holds it is red. `RESULTS` gives the vocabulary, and a
// promise core builds around a held value is followed the same way
// (`DERIVED`).
//
// ⚠ A path of the result walk is a path of the statements: an exception a call
// raises is not one, so a `catch` is entered from an explicit `throw` of its
// `try` alone.
//
// ⚠ The result walk takes a value for no thenable once a test narrows it to a
// primitive, a function or an array: a function or an array carrying a `then`
// of its own is out of its reach.
//
// ⚠ The result walk follows a stored value to the reads of the property its
// store's type declares: a read of that object through another type is out of
// its reach.
//
// ⚠ A path of the result walk ends at its first holder: a rejection core
// raises again after it, into a promise of its own, is out of its reach.
//
// ⚠ The result walk takes a `catch`, or a `then` with a rejection handler, for
// a holder: a handler that throws starts a rejection the walk does not see.
//
// ⚠ The census follows the TYPE a call resolves to. A value typed as core's
// own and replaced at run time — a stubbed member of `getInternals(router)` —
// is out of its reach, and so is code that runs with no call of its own: an
// iterator, a conversion (`String(x)`, a template, `toJSON`), a getter read by
// a property access.
//
// ⚠ A protocol call is seen through the property access that names it: an
// invoker captured into a binding (`const apply = Reflect.apply`) and called
// through it is out of reach.
//
// ⚠ A platform `abort()` dispatches listeners of its own;
// `abort-dispatch-authority-2778.test.ts` holds those.

import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

import * as ts from "typescript";
import { describe, expect, it } from "vitest";

import { cellTitlesOf } from "./helpers";

const CORE = path.resolve(__dirname, "../..");
const SRC = path.join(CORE, "src");

const byText = (a: string, b: string): number => a.localeCompare(b);

// ---------------------------------------------------------------------------
// The code
// ---------------------------------------------------------------------------

/** Every file git tracks under `src`, whatever its extension. */
function trackedSources(): string[] {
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

function trackedFiles(): string[] {
  return trackedSources().filter(
    (file) => file.endsWith(".ts") && !file.endsWith(".d.ts"),
  );
}

/** The modules of the export map, by the condition that names their source. */
function exportEntries(): string[] {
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

function languageService(
  files: readonly string[],
  overrides: ReadonlyMap<string, string>,
): ts.LanguageService {
  const config = ts.getParsedCommandLineOfConfigFile(
    path.join(CORE, "tsconfig.json"),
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
    throw new Error("packages/core/tsconfig.json did not parse");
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
      getCurrentDirectory: () => CORE,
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
    },
    ts.createDocumentRegistry(),
  );
}

/** A path relative to `root`, with forward slashes. */
function relativeTo(root: string, file: string): string {
  return path.relative(root, file).split(path.sep).join("/");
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
function ownerOf(node: ts.Node): string {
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

function walk(node: ts.Node, visit: (node: ts.Node) => void): void {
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
const short = (site: string): string => site.slice(site.indexOf(" › ") + 3);

/** Does `site` start with `prefix` at the boundary of a name or a directory? */
function matchesPrefix(site: string, prefix: string): boolean {
  const next = site.charAt(prefix.length);

  return site.startsWith(prefix) && ["", ".", "(", " ", "/"].includes(next);
}

// ---------------------------------------------------------------------------
// What the census is told: the shape of the code it reads
// ---------------------------------------------------------------------------

interface Layout {
  readonly root: string;
  /** The modules of the export map, relative to `root`. */
  readonly entries: readonly string[];
  /** The handed-out surfaces, by the module that exports the type. */
  readonly surfaces: ReadonlyMap<string, string>;
  /** Declaration containers whose members fold into one kind. */
  readonly families: readonly string[];
  /** Internal declarations a value of the application travels through. */
  readonly transports: ReadonlySet<string>;
  /** Internal declarations whose values are core's own, by prefix. */
  readonly hops: ReadonlySet<string>;
  /** The ban, as `declarationSite` prints the method. */
  readonly ban: string;
  /** The emitter class, as `file › Class`. */
  readonly emitter: string;
  /** The function that adopts a thenable, as `declarationSite` prints it. */
  readonly adopter: string;
}

const LIB = /[/\\]node_modules[/\\](?:typescript|@types)[/\\]/u;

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

class KindWalker {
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
    for (const [property, declaration] of ownMembers(type)) {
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

interface Kinds {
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

function deriveKinds(program: ts.Program, layout: Layout): Kinds {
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

/** `a.b.then` → `then`; `Reflect.apply` and `Promise.x` keep their host. */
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

  return ts.isIdentifier(host) &&
    (host.text === "Promise" || host.text === "Reflect")
    ? `${host.text}.${member}`
    : member;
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

const isCall = (node: ts.Node): node is CallNode =>
  ts.isCallExpression(node) ||
  ts.isNewExpression(node) ||
  ts.isTaggedTemplateExpression(node);

class PlaceCollector {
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
      this.visitProtocol(call, callee);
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
    const site = declarationSite(declaration, this.layout.root);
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
    // A class with no constructor of its own has no signature to resolve to.
    const created = ts.isNewExpression(call)
      ? this.checker.getTypeAtLocation(call.expression).getSymbol()
      : undefined;
    const declaredHere = created?.declarations?.some(
      (declaration) =>
        ts.isClassDeclaration(declaration) && !isLibrary(declaration),
    );

    if (declaredHere !== true) {
      this.unresolved.push(this.keyOf(call, calleeOf(call).getText()));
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

interface Window {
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
  const checker = program.getTypeChecker();
  const sourceFile = program.getSourceFile(
    path.join(layout.root, layout.ban.split(" › ", 1)[0]),
  );
  const counters = new Set<string>();

  if (sourceFile === undefined) {
    throw new Error(`not in the program: ${layout.ban}`);
  }

  walk(sourceFile, (node) => {
    if (
      !ts.isMethodDeclaration(node) ||
      declarationSite(node, layout.root) !== layout.ban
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
function heldBy(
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
const settle = (state: number): number =>
  state & LIVE ? (state & ~LIVE) | DONE : state;

const HELD = ["consumed:", "awaited:", "returned:"];

const isHeld = (end: string): boolean =>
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
const position = (node: ts.Node): string =>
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

const lost = (why: string): Flowed => ({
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
  #seam: Seam | undefined;
  #enclosing: ReadonlySet<ts.Node> = new Set();
  #consulted: ts.Node | undefined;
  #memo = new Map<string, Set<string>>();
  readonly #flows = new Map<string, Flowed>();
  readonly #active = new Set<string>();
  readonly #reads = new Map<string, ts.Expression[]>();
  readonly #placeCalls: ReadonlySet<ts.Node>;

  constructor(
    private readonly found: Census,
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

      return reads === undefined
        ? lost(`escaped:${at} (an object no type of core's describes)`)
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
}

const signOf = (key: string): string => key.slice(key.lastIndexOf(" › ") + 3);

/**
 * The verdict of every place and dispatched leaf. An `emit` place stands for
 * the listeners the emitter runs, so its verdict is that of the emitter's own
 * calls of them.
 */
function deriveResults(found: Census, layout: Layout): Results {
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
  };
}

/** The ends of a verdict, its seams' labels aside. */
const endsOf = (verdict: string): string[] =>
  verdict
    .split("; ")
    .flatMap((part) =>
      part.slice(part.includes(": ") ? part.indexOf(": ") + 2 : 0).split(" | "),
    );

// ---------------------------------------------------------------------------
// The census
// ---------------------------------------------------------------------------

interface Census extends Reach {
  readonly kinds: Kinds;
  /** Place key → the calls it stands for. */
  readonly places: ReadonlyMap<string, readonly ts.Node[]>;
  /** Leaves the emitter dispatches, with their calls: their `emit` is the place. */
  readonly dispatched: ReadonlyMap<string, readonly ts.Node[]>;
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

function census(
  layout: Layout,
  files: readonly string[],
  ownProtocolKeys: ReadonlySet<string>,
  overrides: ReadonlyMap<string, string> = new Map(),
): Census {
  const service = languageService(files, overrides);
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

// ---------------------------------------------------------------------------
// The ledgers
// ---------------------------------------------------------------------------

const EBN = "namespaces/EventBusNamespace/EventBusNamespace.ts";
const NN = "namespaces/NavigationNamespace/NavigationNamespace.ts";
const RS = "namespaces/RoutesNamespace/routesStore.ts";
const RLN = "namespaces/RouteLifecycleNamespace/RouteLifecycleNamespace.ts";
const LOGGER = "utils/logger/RouterLogger.ts";

/** The objects core hands the application, by the module that exports the type. */
const SURFACES = new Map([
  ["Router", "types/index.ts"],
  ["Navigator", "types/index.ts"],
  ["PluginApi", "types/index.ts"],
  ["RoutesApi", "types/index.ts"],
  ["LifecycleApi", "types/index.ts"],
  ["DependenciesApi", "types/index.ts"],
]);

/** Kinds whose members fold into one: core calls them at too many places to list. */
const FAMILIES = ["types/router.ts › RouterLogger"];

const T_EMITTER =
  "utils/event-emitter/EventEmitter.ts › EventEmitter.#callListener()";
const T_DIAGNOSTIC = `${EBN} › EventBusNamespace.subscribeDiagnostic().handler`;
const T_TREE = `${EBN} › EventBusNamespace.subscribeTreeChanged().handler`;
const T_INTERCEPTORS = "internals.ts › executeInterceptorChain().interceptors";
const T_CHECKS = "internals.ts › runChecks().checks";
const T_FACTORY = "wiring/wireNamespaces.ts › createCompileFactory().factory";
const T_DECODE = `${RS} › commitScalarConfig().updates.decodeParams`;
const T_ENCODE = `${RS} › commitScalarConfig().updates.encodeParams`;

/** Internal types that hold the application's functions under a type of core's. */
const TRANSPORTS = new Map([
  [T_EMITTER, "the emitter holds every listener under one type"],
  [T_DIAGNOSTIC, "the diagnostic subscription wraps the handler it is given"],
  [T_TREE, "the tree-change subscription wraps the handler it is given"],
  [T_INTERCEPTORS, "a seam runs its interceptors under one type"],
  [T_CHECKS, "a position runs its checks under one type"],
  [T_FACTORY, "guard and plugin factories compile through one type"],
  [T_DECODE, "`update()` wraps a route's new decoder"],
  [T_ENCODE, "`update()` wraps a route's new encoder"],
]);

const LEAF = "leaf";
const UNCALLED = "uncalled";

/**
 * Every callable position the application fills, and how core calls it: at a
 * leaf of the kind's own type, through a transport, or not at all.
 */
const KINDS = new Map([
  ["types/api.ts › CheckFn", T_CHECKS],
  ["types/api.ts › InterceptorFn", T_INTERCEPTORS],
  ["types/api.ts › PluginApi.subscribeDiagnostic.handler", T_DIAGNOSTIC],
  ["types/api.ts › RoutesApi.subscribeChanges.handler", T_TREE],
  ["types/router.ts › DefaultParamsCallback", LEAF],
  ["types/router.ts › DefaultRouteCallback", LEAF],
  ["types/router.ts › DefaultSearchCallback", LEAF],
  ["types/router.ts › ForwardToCallback", LEAF],
  ["types/router.ts › GuardFn", LEAF],
  ["types/router.ts › GuardFnFactory", T_FACTORY],
  ["types/router.ts › LeaveFn", LEAF],
  ["types/router.ts › LogCallback", LEAF],
  ["types/router.ts › Plugin.onStart", T_EMITTER],
  ["types/router.ts › Plugin.onStop", T_EMITTER],
  ["types/router.ts › Plugin.onTransitionCancel", T_EMITTER],
  ["types/router.ts › Plugin.onTransitionError", T_EMITTER],
  ["types/router.ts › Plugin.onTransitionLeaveApprove", T_EMITTER],
  ["types/router.ts › Plugin.onTransitionStart", T_EMITTER],
  ["types/router.ts › Plugin.onTransitionSuccess", T_EMITTER],
  ["types/router.ts › Plugin.teardown", LEAF],
  ["types/router.ts › PluginFactory", T_FACTORY],
  ["types/router.ts › Route.decodeParams", LEAF],
  ["types/router.ts › Route.encodeParams", LEAF],
  ["types/router.ts › RouteConfigUpdate.decodeParams", T_DECODE],
  ["types/router.ts › RouteConfigUpdate.encodeParams", T_ENCODE],
  ["types/router.ts › RouterLogger.*", LEAF],
  ["types/router.ts › SubscribeFn", LEAF],
]);

/** Internal declarations whose values core writes itself, by prefix. */
const HOPS = new Map([
  [
    "api/getRoutesApi.ts › collectFlatRoutes()",
    "its `include` is a predicate written at each call",
  ],
  [
    "api/getRoutesApi.ts › replaceRoutes()",
    "`readState` and `onCommitted` are closures `replace` builds",
  ],
  [
    "api/helpers.ts › throwIfReentrantTreeMutation()",
    "its predicates read core's own state",
  ],
  [
    "channels/defaults.ts › assertRouteDefaultChannels()",
    "its lookup is the route table's",
  ],
  [
    "channels/guard.ts › assertChannelCorrect()",
    "its source is the route table's",
  ],
  [
    "channels/modeGate.ts › admittedSearch()",
    "its reporter is a closure of core's",
  ],
  [
    "dependenciesStore.ts › DependencyDiagnostics",
    "the reports `Router` builds over its bus",
  ],
  [
    "engine/path-matcher/encoding.ts",
    "the encoders `urlParamsEncoding` selects by name",
  ],
  [
    "engine/path-matcher/SegmentMatcher.ts › SegmentMatcher",
    "the decoder the matcher selects",
  ],
  [
    "engine/path-matcher/types.ts",
    "the matcher's codecs and query functions, core's own",
  ],
  [
    "engine/search-params/strategies",
    "the query-format strategies core selects by name",
  ],
  ["guards.ts › ingestDependencies()", "its installer is a closure of core's"],
  [
    "internals.ts › RouterInternals",
    "the members core implements; a run-time stub is out of reach (header)",
  ],
  ["internals.ts › createInterceptable()", "the method a seam wraps is core's"],
  [
    "internals.ts › createTernaryInterceptable()",
    "the method a seam wraps is core's",
  ],
  ["internals.ts › executeInterceptorChain().chain", "the chain's own step"],
  [
    "internals.ts › executeInterceptorChain().sanitiseNext",
    "the chain's own step",
  ],
  ["internals.ts › throwIfDisposed()", "its predicate reads core's own state"],
  [`${EBN} › bridgeSignal()`, "the bridge's own closures"],
  [
    "namespaces/NavigationNamespace/transition/errorHandling.ts › resolveAsyncGuard().warnNonBooleanGuard",
    "the report a dependency bag carries, a closure `wireNamespaces` fills",
  ],
  [
    "namespaces/NavigationNamespace/transition/guardPhase.ts › runStep().emitLeaveApprove",
    "the pipeline's own step",
  ],
  [
    "namespaces/NavigationNamespace/transition/guardPhase.ts › runStep().isLive",
    "the pipeline's own liveness read",
  ],
  [
    "namespaces/NavigationNamespace/transition/guardPhase.ts › runStep().warnNonBooleanGuard",
    "the report a dependency bag carries, a closure `wireNamespaces` fills",
  ],
  [
    "namespaces/NavigationNamespace/types.ts › NavigationDependencies",
    "a dependency bag `wireNamespaces` fills",
  ],
  [
    "namespaces/PluginsNamespace/types.ts › PluginsDependencies",
    "a dependency bag `wireNamespaces` fills",
  ],
  [
    "namespaces/RouteLifecycleNamespace/types.ts › RouteLifecycleDependencies",
    "a dependency bag `wireNamespaces` fills",
  ],
  [
    "namespaces/RouterLifecycleNamespace/types.ts › RouterLifecycleDependencies",
    "a dependency bag `wireNamespaces` fills",
  ],
  [
    "namespaces/RoutesNamespace/types.ts › RoutesDependencies",
    "a dependency bag `wireNamespaces` fills",
  ],
  [
    "namespaces/StateNamespace/types.ts › StateNamespaceDependencies",
    "a dependency bag `wireNamespaces` fills",
  ],
  [
    "namespaces/PluginsNamespace/PluginsNamespace.ts › Cleanup",
    "the cleanup core builds around a started plugin",
  ],
  [
    "namespaces/PluginsNamespace/PluginsNamespace.ts › runCleanup().report",
    "a report the namespace builds over its logger",
  ],
  [
    "namespaces/RoutesNamespace/helpers.ts › clearConfigEntries()",
    "its matcher is the route table's",
  ],
  [`${RS} › compilePendingGuards()`, "its compiler is core's"],
  [`${RS} › TreeChangedChannel`, "the channel `Router` builds over its bus"],
  [`${RS} › walkRouteNames()`, "its visitor is a closure of core's"],
  [
    "namespaces/RoutesNamespace/types.ts › RouteConfig",
    "core's wrappers around a route's codecs: the codec call is the place",
  ],
  [
    "pipeline/canonicalize.ts › diagnoseUndeclaredKeys()",
    "its reporter is a closure of core's",
  ],
  [
    "pipeline/port.ts › RouteResolver",
    "the pipeline's port, implemented by core",
  ],
  [
    "Router.ts › Router.#buildPathIntent",
    "a function core installs at construction",
  ],
  ["Router.ts › Router.#startChain", "the start seam core builds"],
  ["RouterError.ts › Raiser", "the raiser core hands out"],
  ["RouterError.ts › Tag", "the template tag core hands out"],
  ["RouterError.ts › raiser()", "the raiser's own builder"],
  ["routerFSM.ts › CancellabilityScope", "the scope's own closures"],
  ["transitionPath.ts › RouteMetaLookup", "the lookup core passes"],
  ["types/api.ts › LifecycleApi", "core's own surface, called by core"],
  ["types/base.ts › Unsubscribe", "an unsubscriber core minted"],
  [
    "types/router.ts › Router",
    "core's own router, called through its published type",
  ],
  [
    "utils/event-emitter/EventEmitter.ts › EventEmitter.#onListenerError",
    "a reporter core passes the emitter",
  ],
  [
    "utils/event-emitter/EventEmitter.ts › EventEmitter.#onListenerWarn",
    "a reporter core passes the emitter",
  ],
  ["utils/fsm/fsm.ts › FSM", "the machine's actions, from core's table"],
  [
    "utils/fsm/fsm.ts › NormEdge",
    "the machine's edge functions, from core's table",
  ],
  [
    "utils/fsm/types.ts › TransitionListener",
    "a listener core registers on the machine",
  ],
  [
    "utils/reportUnhandled.ts › WatchedPromise.reportUnsubscribed()",
    "its reporter is the suppressor `Router` builds",
  ],
  [
    "wiring/wireNamespaces.ts › GetDependency",
    "the dependency reader core builds",
  ],
]);

/** Protocol calls whose receiver core built, by place key. */
const OWN_PROTOCOL = new Map([
  [
    "internals.ts › runChecks › then:catch",
    "the promise `adoptThenable` returns",
  ],
  [
    "internals.ts › refuseAsyncInterceptor › then:catch",
    "the promise `adoptThenable` returns",
  ],
  [
    "helpers.ts › objectComparisonKey › then:catch",
    "the promise `adoptThenable` returns",
  ],
  [
    "helpers.ts › adoptForeignSegments › then:call",
    "`Array.prototype.slice` called on a bag",
  ],
  [
    "helpers.ts › timeKey › then:call",
    "`Date.prototype.getTime` called on a value",
  ],
  [
    `${EBN} › settleLeavePromises › then:Promise.allSettled`,
    "the promises `adoptThenable` returned for the leave listeners",
  ],
  [
    `${EBN} › settleLeavePromises › then:then`,
    "the promise `Promise.allSettled` returns",
  ],
  [
    "namespaces/NavigationNamespace/constants.ts › <module> › then:catch",
    "the cached rejections core builds",
  ],
  [`${NN} › #settle › then:catch`, "a navigation's own promise"],
  [
    "namespaces/NavigationNamespace/transition/executeNavigation.ts › finishAsyncNavigation › then:catch",
    "the guard walk's own promise",
  ],
  [
    "namespaces/NavigationNamespace/transition/executeNavigation.ts › finishAsyncNavigation › then:Promise.race",
    "the guard walk's promise against the abort's",
  ],
  [
    "namespaces/PluginsNamespace/PluginsNamespace.ts › runCleanup › then:catch",
    "the promise `adoptThenable` returns",
  ],
  [
    "namespaces/PluginsNamespace/validators.ts › validatePlugin › then:catch",
    "the promise `adoptThenable` returns",
  ],
  [
    "namespaces/OptionsNamespace/helpers.ts › resolveOption › then:catch",
    "the promise `adoptThenable` returns",
  ],
  [
    `${RLN} › compileGuardFactory › then:catch`,
    "the promise `adoptThenable` returns",
  ],
  [
    "namespaces/RoutesNamespace/RoutesNamespace.ts › refuseAsyncForward › then:catch",
    "the promise `adoptThenable` returns",
  ],
  [
    `${RS} › assertForwardToShape › then:call`,
    "`Function.prototype.toString` called on a `forwardTo` function",
  ],
  [`${RS} › settleCodec › then:catch`, "the promise `adoptThenable` returns"],
  [
    `${RLN} › warnWhenRejected › then:catch`,
    "the promise `adoptThenable` returns",
  ],
  [
    "Router.ts › #asPromise › then:Promise.resolve",
    "a state or a promise of navigation's own",
  ],
  [
    "Router.ts › #runStart › then:then",
    "the promise `adoptThenable` returns, or core's own rejection",
  ],
  [
    `${LOGGER} › #invokeCallback › then:catch`,
    "the promise `adoptThenable` returns",
  ],
  [
    "utils/event-emitter/EventEmitter.ts › #invokeIsolated › then:catch",
    "the promise core builds around a listener's thenable",
  ],
  [
    "utils/reportUnhandled.ts › reportUnsubscribed › then:then",
    "the promise core builds around `start()`'s, through its parent's `then`",
  ],
  [
    "utils/reportUnhandled.ts › then › then:then",
    "the promise core builds around `start()`'s, through its parent's `then`",
  ],
]);

/** Leaves the emitter dispatches: each is reached from an `emit` place. */
const DISPATCHED = [
  `${EBN} › subscribe › call:SubscribeFn`,
  `${EBN} › subscribeDiagnostic › call:${short(T_DIAGNOSTIC)}`,
  `${EBN} › subscribeTreeChanged › call:${short(T_TREE)}`,
  `utils/event-emitter/EventEmitter.ts › #callListener › call:${short(T_EMITTER)}`,
];

/** The windows, by `file › owner [counter]`. */
const WINDOWS = new Map([
  ["api/getRoutesApi.ts › replaceRoutes [revalidating]", "revalidation"],
  [`${EBN} › awaitLeaveListeners [#dispatchDepth]`, "leave-listeners"],
  [`${EBN} › dispatchAbort [#dispatchDepth]`, "abort"],
  [`${EBN} › emitRouterStart [#dispatchDepth]`, "$start"],
  [`${EBN} › emitTransitionCancel [#dispatchDepth]`, "$$cancel"],
  [`${EBN} › emitTransitionError [#dispatchDepth]`, "$$error"],
  [`${EBN} › emitTransitionLeaveApprove [#dispatchDepth]`, "$$leaveApprove"],
  [`${EBN} › emitTransitionStart [#dispatchDepth]`, "$$start"],
  [`${EBN} › emitTransitionSuccess [#dispatchDepth]`, "$$success"],
  [`${EBN} › sendStopForDispose [#dispatchDepth]`, "dispose-stop"],
  [`${NN} › #navigate [#preparingDepth]`, "navigate-prep"],
  [`${NN} › #navigateToDefault [#preparingDepth]`, "default-prep"],
  [`${NN} › navigateToNotFound [#notFoundDepth]`, "not-found"],
  [`${LOGGER} › #invokeCallback [#inCallback]`, "logger"],
]);

const SUPERSESSION = "by-design:supersession";
const STOP_RESTART = "by-design:stop-restart";
const DISPOSED = "harmless:disposed";
const INHERITS = "inherits";
const BOOT_RESTART = "unsupported:boot-restart";
const LOGGER_MEMBER = "unsupported:replaced-logger-member";
const VALUE_KEY = "unsupported:navigating-value-key";

/**
 * The verdict of every place.
 * - `counted:<window>` — the code holds it, see the header.
 * - `inherits` — core runs it only inside a call the application made, and a
 *   navigation started there is one the application could start right before
 *   or after that call.
 * - `by-design:<id>` — a navigation started there is supported: `HELD_BY`.
 * - `harmless:<id>` — a navigation started there is refused by state: `HELD_BY`.
 * - `unsupported:<id>` — a navigation started there is out of contract:
 *   `UNSUPPORTED`.
 */
const PLACES = new Map([
  [`${EBN} › awaitLeaveListeners › call:LeaveFn`, "counted:leave-listeners"],
  [`${EBN} › emitDiagnostic › emit:key`, INHERITS],
  [`${EBN} › emitRouterStart › emit:events.ROUTER_START`, "counted:$start"],
  [`${EBN} › emitRouterStop › emit:events.ROUTER_STOP`, STOP_RESTART],
  [
    `${EBN} › emitTransitionCancel › emit:events.TRANSITION_CANCEL`,
    "counted:$$cancel",
  ],
  [
    `${EBN} › emitTransitionError › emit:events.TRANSITION_ERROR`,
    "counted:$$error",
  ],
  [
    `${EBN} › emitTransitionLeaveApprove › emit:events.TRANSITION_LEAVE_APPROVE`,
    "counted:$$leaveApprove",
  ],
  [
    `${EBN} › emitTransitionStart › emit:events.TRANSITION_START`,
    "counted:$$start",
  ],
  [
    `${EBN} › emitTransitionSuccess › emit:events.TRANSITION_SUCCESS`,
    "counted:$$success",
  ],
  [`${EBN} › emitTreeChanged › emit:TREE_CHANGED`, INHERITS],
  ["helpers.ts › objectComparisonKey › then:Reflect.apply", VALUE_KEY],
  [
    `internals.ts › executeInterceptorChain › call:${short(T_INTERCEPTORS)}`,
    BOOT_RESTART,
  ],
  [`internals.ts › runChecks › call:${short(T_CHECKS)}`, INHERITS],
  [
    "namespaces/NavigationNamespace/transition/guardPhase.ts › runStep › call:GuardFn",
    SUPERSESSION,
  ],
  [
    "namespaces/OptionsNamespace/helpers.ts › resolveOption › call:DefaultParamsCallback | DefaultRouteCallback | DefaultSearchCallback",
    "counted:default-prep",
  ],
  [
    "namespaces/PluginsNamespace/PluginsNamespace.ts › cleanup › call:Plugin.teardown",
    DISPOSED,
  ],
  [`${RLN} › #checkGuardSync › call:GuardFn`, INHERITS],
  [
    "namespaces/RoutesNamespace/RoutesNamespace.ts › #resolveDynamicForward › call:ForwardToCallback",
    BOOT_RESTART,
  ],
  [`${RS} › commitScalarConfig › call:${short(T_DECODE)}`, BOOT_RESTART],
  [`${RS} › commitScalarConfig › call:${short(T_ENCODE)}`, BOOT_RESTART],
  [
    `${RS} › registerSingleRouteHandlers › call:Route.decodeParams`,
    BOOT_RESTART,
  ],
  [
    `${RS} › registerSingleRouteHandlers › call:Route.encodeParams`,
    BOOT_RESTART,
  ],
  ["types/router.ts › RouterLogger › family", LOGGER_MEMBER],
  [`${LOGGER} › #invokeCallback › call:LogCallback`, "counted:logger"],
  ["utils/reportUnhandled.ts › reportUnhandled › then:then", BOOT_RESTART],
  // The one call of an application's `then`: every adopting place reaches
  // it, and the `start` interceptor's stack carries the strongest verdict.
  ["utils/thenable.ts › settleThrough › then:Reflect.apply", BOOT_RESTART],
  [
    `wiring/wireNamespaces.ts › createCompileFactory › call:${short(T_FACTORY)}`,
    INHERITS,
  ],
]);

/** What makes each unsupported verdict out of contract. */
const UNSUPPORTED = new Map([
  [
    BOOT_RESTART,
    "a restart from a boot stage — the start interceptors, the thenable one returns, the boot's `matchPath` — needs a boot-liveness predicate core does not have (#2798)",
  ],
  [
    LOGGER_MEMBER,
    "a member replaced on core's own `RouterLogger` runs at every logging call; no published door hands that instance out — `PluginApi.logger` is a frozen view of it (#2386)",
  ],
  [
    VALUE_KEY,
    "a param value whose own `toString` navigates: its key is read wherever two values compare, the transition path among them (#2905)",
  ],
]);

/** The cell that holds each by-design and harmless verdict, as `tests/<file> › <title>`. */
const HELD_BY = new Map([
  [
    SUPERSESSION,
    "functional/navigation/pre-start-window-1610.test.ts › still allows the guard-redirect — a guard runs after the announce, not before it",
  ],
  [
    STOP_RESTART,
    "functional/navigation/reentrant-doors-2786.test.ts › control: a $stop listener of a top-level stop() still restarts the router",
  ],
  [
    DISPOSED,
    "functional/routerLifecycle/dispose.test.ts › a teardown dispose() runs can neither navigate nor restart the router",
  ],
]);

/**
 * CONTROL: the leaf of every place of the B1 census (#2786, README §4), by its
 * row ids. N12, N14, N15 and the abort half of S1 are aborts, which
 * `abort-dispatch-authority-2778.test.ts` holds.
 */
const B1_ROWS: readonly [string, string][] = [
  ["N5", "namespaces/OptionsNamespace/helpers.ts › resolveOption"],
  ["N6 N17 S5 F1 F3 R2", `${LOGGER} › #invokeCallback`],
  ["N7", `${EBN} › emitTransitionStart`],
  ["N8", "namespaces/NavigationNamespace/transition/guardPhase.ts › runStep"],
  ["N9", `${EBN} › emitTransitionLeaveApprove`],
  ["N10", `${EBN} › awaitLeaveListeners`],
  ["N11 R9", `${EBN} › emitTransitionSuccess`],
  ["N13 S1", `${EBN} › emitTransitionCancel`],
  ["N13 N16 F4", `${EBN} › emitTransitionError`],
  ["N1 B2 B4 B9 R7", "internals.ts › executeInterceptorChain"],
  [
    "N2 B5 B9 R7",
    "namespaces/RoutesNamespace/RoutesNamespace.ts › #resolveDynamicForward",
  ],
  ["N3 B3 B6 B9 R7", `${RS} › registerSingleRouteHandlers`],
  ["N3 B3 B6 B9 R7", `${RS} › commitScalarConfig`],
  ["N4 B1 B7 B9 R3 R5 R7", "internals.ts › runChecks"],
  ["N4 B7 B9 R5 R7", `${EBN} › emitDiagnostic`],
  ["B8", `${EBN} › emitRouterStart`],
  ["S2 S3 S4", `${EBN} › emitRouterStop`],
  ["S6", "namespaces/PluginsNamespace/PluginsNamespace.ts › cleanup"],
  ["F2 R8", `${RLN} › #checkGuardSync`],
  ["R1", "internals.ts › runChecks"],
  ["R4", "wiring/wireNamespaces.ts › createCompileFactory"],
  ["R6", `${EBN} › emitTreeChanged`],
];

const BY_EMITTER = "consumed:#invokeIsolated";
const BY_CODEC = "consumed:settleCodec";
const LOGGER_RESULT = "unsupported:logger-result";
const THEN_RESULT = "unsupported:then-return";

/**
 * What becomes of the value each place's calls return, derived by the walk
 * (#3112). Each verdict lists the holders the value's paths reach:
 * - `consumed:<function>` — a `catch` there takes the rejection, or an
 *   `allSettled` there whose results nothing reads;
 * - `awaited:<function>` — awaited there, or settled with its results read:
 *   `AWAITED` names the cell where the rejection refuses or rejects the
 *   navigation, and `DERIVED` follows the promise core builds around it;
 * - `returned:<name>` — handed to the application, as `next`'s result;
 * - `unsupported:<id>` — core reads nothing of it: `RESULT_UNSUPPORTED`.
 *
 * Where a parameter of a function around the call decides the walk — the
 * interceptor chain's `sanitiseNext` — the verdict names each call of that
 * function, which is one seam wrapper.
 */
const RESULTS = new Map([
  [
    `${EBN} › awaitLeaveListeners › call:LeaveFn`,
    "awaited:settleLeavePromises | consumed:settleLeavePromises",
  ],
  [`${EBN} › emitDiagnostic › emit:key`, BY_EMITTER],
  [`${EBN} › emitRouterStart › emit:events.ROUTER_START`, BY_EMITTER],
  [`${EBN} › emitRouterStop › emit:events.ROUTER_STOP`, BY_EMITTER],
  [`${EBN} › emitTransitionCancel › emit:events.TRANSITION_CANCEL`, BY_EMITTER],
  [`${EBN} › emitTransitionError › emit:events.TRANSITION_ERROR`, BY_EMITTER],
  [
    `${EBN} › emitTransitionLeaveApprove › emit:events.TRANSITION_LEAVE_APPROVE`,
    BY_EMITTER,
  ],
  [`${EBN} › emitTransitionStart › emit:events.TRANSITION_START`, BY_EMITTER],
  [
    `${EBN} › emitTransitionSuccess › emit:events.TRANSITION_SUCCESS`,
    BY_EMITTER,
  ],
  [`${EBN} › emitTreeChanged › emit:TREE_CHANGED`, BY_EMITTER],
  [`${EBN} › subscribe › call:SubscribeFn`, BY_EMITTER],
  [`${EBN} › subscribeDiagnostic › call:${short(T_DIAGNOSTIC)}`, BY_EMITTER],
  [`${EBN} › subscribeTreeChanged › call:${short(T_TREE)}`, BY_EMITTER],
  [
    `utils/event-emitter/EventEmitter.ts › #callListener › call:${short(T_EMITTER)}`,
    BY_EMITTER,
  ],
  [
    "helpers.ts › objectComparisonKey › then:Reflect.apply",
    "consumed:objectComparisonKey",
  ],
  [
    `internals.ts › executeInterceptorChain › call:${short(T_INTERCEPTORS)}`,
    "createInterceptable: awaited:#runStart | returned:next; createTernaryInterceptable: consumed:refuseAsyncInterceptor",
  ],
  [`internals.ts › runChecks › call:${short(T_CHECKS)}`, "consumed:runChecks"],
  [
    "namespaces/NavigationNamespace/transition/guardPhase.ts › runStep › call:GuardFn",
    "awaited:resolveAsyncGuard | awaited:resumeFrom",
  ],
  [
    "namespaces/OptionsNamespace/helpers.ts › resolveOption › call:DefaultParamsCallback | DefaultRouteCallback | DefaultSearchCallback",
    "consumed:resolveOption",
  ],
  [
    "namespaces/PluginsNamespace/PluginsNamespace.ts › cleanup › call:Plugin.teardown",
    "consumed:runCleanup",
  ],
  [`${RLN} › #checkGuardSync › call:GuardFn`, "consumed:warnWhenRejected"],
  [
    "namespaces/RoutesNamespace/RoutesNamespace.ts › #resolveDynamicForward › call:ForwardToCallback",
    "consumed:refuseAsyncForward",
  ],
  [`${RS} › commitScalarConfig › call:${short(T_DECODE)}`, BY_CODEC],
  [`${RS} › commitScalarConfig › call:${short(T_ENCODE)}`, BY_CODEC],
  [`${RS} › registerSingleRouteHandlers › call:Route.decodeParams`, BY_CODEC],
  [`${RS} › registerSingleRouteHandlers › call:Route.encodeParams`, BY_CODEC],
  ["types/router.ts › RouterLogger › family", LOGGER_RESULT],
  [
    `${LOGGER} › #invokeCallback › call:LogCallback`,
    "consumed:#invokeCallback",
  ],
  ["utils/reportUnhandled.ts › reportUnhandled › then:then", THEN_RESULT],
  ["utils/thenable.ts › settleThrough › then:Reflect.apply", THEN_RESULT],
  [
    `wiring/wireNamespaces.ts › createCompileFactory › call:${short(T_FACTORY)}`,
    "consumed:compileGuardFactory | consumed:validatePlugin",
  ],
]);

/** What puts each unsupported result outside the contract. */
const RESULT_UNSUPPORTED = new Map([
  [
    LOGGER_RESULT,
    "the family is a member replaced on core's own `RouterLogger`, an instance no published door hands out (#2386), and every logging call is a statement that reads nothing it returns (#3112)",
  ],
  [
    THEN_RESULT,
    "what a `then` returns when core calls it with its own `resolve` and `reject`: ignored, as the platform's promise resolution ignores it (#3112)",
  ],
]);

/** The cell where a rejection awaited there refuses or rejects the navigation, by consumer. */
const AWAITED = new Map([
  [
    "#runStart",
    "functional/routerLifecycle/start/error-handling.test.ts › recovers FSM after async-rejecting start interceptor — subsequent start() succeeds",
  ],
  [
    "resolveAsyncGuard",
    "functional/navigation/superseded-guard-rejection-1609.test.ts › still reports a genuine guard rejection when the navigation is the one in flight",
  ],
  [
    "resumeFrom",
    "functional/navigation/navigate/async-leave-listeners.test.ts › async rejection with guards path → TRANSITION_ERROR",
  ],
  [
    "settleLeavePromises",
    "functional/navigation/navigate/async-leave-listeners.test.ts › async rejection → TRANSITION_ERROR (no guards)",
  ],
]);

/**
 * The promises core builds around an awaited value — the promise of an
 * `async` function that awaits it, a `then` with a handler whose promise is
 * kept — by `function › async|then`, and what holds each.
 */
const DERIVED = new Map([
  ["#runStart › then", "consumed:reportUnhandled"],
  ["resolveAsyncGuard › async", "awaited:resumeFrom"],
  ["resumeFrom › async", "consumed:finishAsyncNavigation"],
]);

/**
 * CONTROL: the places class D's issues found (#3109, requirement 2), by their
 * ids. The census finds a place before any result walk runs, so a mutant that
 * takes a consumption away, or one of the walk's filters, leaves this green
 * while a verdict turns red. #2975 and #2851 are outside core.
 */
const KNOWN_D: readonly (readonly [string, string])[] = [
  ["#2797 L1 L2, X5", `${EBN} › awaitLeaveListeners › call:LeaveFn`],
  ["#2827 G1–G4, X3", `${RLN} › #checkGuardSync › call:GuardFn`],
  [
    "#2836 subscribeChanges",
    `${EBN} › subscribeTreeChanged › call:${short(T_TREE)}`,
  ],
  [
    "#2836 subscribeDiagnostic",
    `${EBN} › subscribeDiagnostic › call:${short(T_DIAGNOSTIC)}`,
  ],
  ["#2836 addCheck", `internals.ts › runChecks › call:${short(T_CHECKS)}`],
  [
    "#2836 teardown",
    "namespaces/PluginsNamespace/PluginsNamespace.ts › cleanup › call:Plugin.teardown",
  ],
  [
    "X1 X2",
    `wiring/wireNamespaces.ts › createCompileFactory › call:${short(T_FACTORY)}`,
  ],
  ["X4", `${LOGGER} › #invokeCallback › call:LogCallback`],
  [
    "the start interceptor, X7",
    `internals.ts › executeInterceptorChain › call:${short(T_INTERCEPTORS)}`,
  ],
];

/**
 * The fact's tokens — an adoption, a settle, a consumption — read as text:
 * the sample shares neither the census's types nor the walk.
 */
const TOKENS = [
  /(?<!function )\badoptThenable\(/u,
  /\bPromise\.allSettled\(/u,
  /\.catch\(ignoreRejection\)/u,
];

/** The files the token sample reads: code of any dialect, a declaration file too. */
const CODE_EXTENSION = /\.[cm]?[jt]sx?$/u;

/** The walk's filters: each sets a candidate aside. */
const FILTERS = ["after-hold", "narrowing", "seam", "test"];

const LAYOUT: Layout = {
  root: SRC,
  entries: exportEntries(),
  surfaces: SURFACES,
  families: FAMILIES,
  transports: new Set(TRANSPORTS.keys()),
  hops: new Set(HOPS.keys()),
  ban: "Router.ts › Router.#assertNotReentrant()",
  emitter: "utils/event-emitter/EventEmitter.ts › EventEmitter",
  adopter: "utils/thenable.ts › adoptThenable()",
};

// ---------------------------------------------------------------------------
// The census of core
// ---------------------------------------------------------------------------

describe("the census of core's calls into the application's code (#2786)", () => {
  const found = census(LAYOUT, trackedFiles(), new Set(OWN_PROTOCOL.keys()));
  const results = deriveResults(found, LAYOUT);
  const codeLines = trackedSources()
    .filter((file) => CODE_EXTENSION.test(file))
    .flatMap((file) =>
      readFileSync(file, "utf8")
        .split("\n")
        .map((line, index) => ({
          at: `${relativeTo(SRC, file)}:${index + 1}`,
          line,
        })),
    )
    .filter(({ line }) => !/^\s*(?:\/\/|\/\*|\*)/u.test(line));
  const tokenLines = TOKENS.map((token) =>
    codeLines.filter(({ line }) => token.test(line)).map(({ at }) => at),
  );

  const windowsOf = (id: string): Window[] =>
    found.windows.filter((window) => WINDOWS.get(window.key) === id);
  const titles = new Map(
    [...HELD_BY.values(), ...AWAITED.values()].map((cell) => {
      const file = path.join(CORE, "tests", cell.split(" › ", 1)[0]);

      return [
        file,
        existsSync(file)
          ? cellTitlesOf(readFileSync(file, "utf8"), file.endsWith(".tsx"))
          : new Set<string>(),
      ];
    }),
  );

  it("the surfaces are what the export map hands back, and the rest takes no function", () => {
    const walker = new KindWalker(found.program.getTypeChecker(), LAYOUT);

    for (const [name, type] of found.kinds.returned) {
      if (!SURFACES.has(name)) {
        walker.walkOut(type, name);
      }
    }

    expect([...walker.kinds.keys()]).toStrictEqual([]);
    expect(
      [...SURFACES.keys()].filter((name) => !found.kinds.returned.has(name)),
    ).toStrictEqual([]);
  });

  it("the kinds derived from the published types are the ledger's", () => {
    expect([...found.kinds.kinds.keys()].toSorted(byText)).toStrictEqual(
      [...KINDS.keys()].toSorted(byText),
    );
  });

  it("a kind is called at a leaf of its own type, through a transport, or not at all", () => {
    const leaves = [...KINDS].filter(([, how]) => how === LEAF);
    const carried = [...KINDS].filter(([, how]) => TRANSPORTS.has(how));

    expect([...found.reached].toSorted(byText)).toStrictEqual(
      leaves.map(([kind]) => kind).toSorted(byText),
    );
    expect(
      carried.filter(([, transport]) => !found.transported.has(transport)),
    ).toStrictEqual([]);
    expect(
      [...KINDS.values()].filter(
        (how) => how !== LEAF && how !== UNCALLED && !TRANSPORTS.has(how),
      ),
    ).toStrictEqual([]);
  });

  it("every call resolves to core, to the application's code or to a hop", () => {
    expect([...found.unclassified].toSorted(byText)).toStrictEqual([]);
    expect(found.unresolved).toStrictEqual([]);
  });

  it("every transport, hop and own protocol call accounts for a call", () => {
    expect(
      [...TRANSPORTS.keys()].filter((site) => !found.transported.has(site)),
    ).toStrictEqual([]);
    expect(
      [...HOPS.keys()].filter((prefix) => !found.hopped.has(prefix)),
    ).toStrictEqual([]);
    expect(
      [...OWN_PROTOCOL.keys()].filter((key) => !found.ownProtocol.has(key)),
    ).toStrictEqual([]);
  });

  it("the places found are the ledger", () => {
    expect([...found.places.keys()].toSorted(byText)).toStrictEqual(
      [...PLACES.keys()].toSorted(byText),
    );
    expect([...found.dispatched.keys()].toSorted(byText)).toStrictEqual(
      DISPATCHED.toSorted(byText),
    );
  });

  it("the windows are the regions whose counters the ban reads", () => {
    expect(
      found.windows.map((window) => window.key).toSorted(byText),
    ).toStrictEqual([...WINDOWS.keys()].toSorted(byText));
    expect(
      [...found.counters].filter((counter) =>
        found.windows.every((window) => !window.key.endsWith(` [${counter}]`)),
      ),
    ).toStrictEqual([]);
  });

  it("a counted place stands in its window, or every path of its callers does", () => {
    const unheld = [...PLACES]
      .filter(([, verdict]) => verdict.startsWith("counted:"))
      .filter(([key, verdict]) => {
        const windows = windowsOf(verdict.slice("counted:".length));

        return (
          windows.length === 0 ||
          (found.places.get(key) ?? []).some(
            (call) => !heldBy(call, windows, found),
          )
        );
      })
      .map(([key]) => key);

    expect(unheld).toStrictEqual([]);
  });

  it("a place with any other verdict runs outside every window", () => {
    const stale = [...PLACES]
      .filter(([, verdict]) => !verdict.startsWith("counted:"))
      .filter(([key]) => {
        const calls = found.places.get(key) ?? [];

        return (
          calls.length > 0 &&
          calls.every((call) => heldBy(call, found.windows, found))
        );
      })
      .map(([key]) => key);

    expect(stale).toStrictEqual([]);
  });

  it("every verdict is in the vocabulary, and an exception names what holds it", () => {
    const verdicts = new Set(PLACES.values());
    const outside = [...verdicts].filter(
      (verdict) =>
        verdict !== INHERITS &&
        !HELD_BY.has(verdict) &&
        !UNSUPPORTED.has(verdict) &&
        !(
          verdict.startsWith("counted:") &&
          [...WINDOWS.values()].includes(verdict.slice("counted:".length))
        ),
    );
    const unheld = [...HELD_BY].filter(([, cell]) => {
      const [file, title] = cell.split(" › ", 2);

      return !(
        titles.get(path.join(CORE, "tests", file))?.has(title ?? "") ?? false
      );
    });

    expect(outside).toStrictEqual([]);
    expect(unheld).toStrictEqual([]);
    expect(
      [...HELD_BY.keys(), ...UNSUPPORTED.keys()].filter(
        (verdict) => !verdicts.has(verdict),
      ),
    ).toStrictEqual([]);
  });

  it("CONTROL — the leaf of every place of the B1 census is found", () => {
    const owners = new Set(
      [...found.places.keys()].map((key) =>
        key.slice(0, key.lastIndexOf(" › ")),
      ),
    );
    const missing = B1_ROWS.filter(([, owner]) => !owners.has(owner)).map(
      ([rows, owner]) => `${rows}: ${owner}`,
    );

    expect(missing).toStrictEqual([]);
  });

  it("every place and dispatched leaf has a result verdict (#3112)", () => {
    expect([...results.verdicts.keys()].toSorted(byText)).toStrictEqual(
      [...RESULTS.keys()].toSorted(byText),
    );
  });

  it("each result is the walk's, path by path, and an unsupported one reaches no holder (#3112)", () => {
    const differing = [...RESULTS]
      .filter(([key, verdict]) => {
        const derived = results.verdicts.get(key) ?? "";

        return RESULT_UNSUPPORTED.has(verdict)
          ? endsOf(derived).some((end) => !end.startsWith("dropped:"))
          : derived !== verdict;
      })
      .map(([key]) => `${key} => ${results.verdicts.get(key) ?? ""}`);

    expect(differing).toStrictEqual([]);
  });

  it("a promise core builds around an awaited value reaches a holder on every path (#3112)", () => {
    expect(
      [...results.derived].toSorted(([a], [b]) => byText(a, b)),
    ).toStrictEqual([...DERIVED].toSorted(([a], [b]) => byText(a, b)));
  });

  it("every result is in the vocabulary, each kind has members, and an awaited one names its cell (#3112)", () => {
    const held = [...RESULTS.values(), ...DERIVED.values()]
      .filter((verdict) => !RESULT_UNSUPPORTED.has(verdict))
      .flatMap((verdict) => endsOf(verdict));
    const kinds = new Set([
      ...held.map((end) => end.slice(0, end.indexOf(":"))),
      ...[...RESULTS.values()]
        .filter((verdict) => RESULT_UNSUPPORTED.has(verdict))
        .map(() => "unsupported"),
    ]);
    const consumers = new Set(
      held
        .filter((end) => end.startsWith("awaited:"))
        .map((end) => end.slice("awaited:".length)),
    );
    const unheld = [...AWAITED.values()].filter((cell) => {
      const [file, title] = cell.split(" › ", 2);

      return !(
        titles.get(path.join(CORE, "tests", file))?.has(title ?? "") ?? false
      );
    });

    expect(held.filter((end) => !isHeld(end))).toStrictEqual([]);
    expect([...kinds].toSorted(byText)).toStrictEqual([
      "awaited",
      "consumed",
      "returned",
      "unsupported",
    ]);
    expect([...consumers].toSorted(byText)).toStrictEqual(
      [...AWAITED.keys()].toSorted(byText),
    );
    expect(unheld).toStrictEqual([]);
    expect(
      [...RESULT_UNSUPPORTED.keys()].filter(
        (verdict) => ![...RESULTS.values()].includes(verdict),
      ),
    ).toStrictEqual([]);
  });

  it("each filter of the walk sets a candidate aside, so none is vacuous (#3112)", () => {
    expect([...results.discarded.keys()].toSorted(byText)).toStrictEqual(
      FILTERS,
    );
  });

  it("CONTROL — the census finds the places class D's issues found (#3112)", () => {
    const missing = KNOWN_D.filter(
      ([, key]) => !found.places.has(key) && !found.dispatched.has(key),
    ).map(([ids, key]) => `${ids}: ${key}`);

    expect(missing).toStrictEqual([]);
  });

  it("the token sample: every adoption, settle and refusal's consumption a text scan finds is one a walk reaches (#3112)", () => {
    expect(tokenLines.map((lines) => lines.length > 0)).toStrictEqual(
      TOKENS.map(() => true),
    );
    expect(
      tokenLines.flat().filter((line) => !results.reached.has(line)),
    ).toStrictEqual([]);
  });
});

// ---------------------------------------------------------------------------
// Fixtures: each spelling the census reads, on a synthetic source
// ---------------------------------------------------------------------------

describe("the census reads every spelling (#2786)", () => {
  const SYNTHETIC = path.join(SRC, "__census_synthetic__");

  const TYPES = `
    export type Listener = (value: number) => void;
    export type StringListener = (value: string) => void;
    export type Later = () => void;
    export type Hook = () => void;
    export type Made = () => void;
    export type Factory = () => Made;
    export type Tag = (parts: TemplateStringsArray) => string;
    export type Ctor = new () => object;
    export type Handler = (event: string) => void;
    export type Watcher = () => void;
    export interface Options {
      readonly onValue: Listener;
      readonly later: Later;
      readonly hooks: readonly Hook[];
      readonly make: Factory;
      readonly either: Listener | StringListener;
      readonly tag: Tag;
      readonly Thing: Ctor;
      readonly thenable: PromiseLike<number>;
    }
    export interface Checker { check(value: number): void }
    export interface Bag { log: (message: string) => void }
    export interface Api {
      register(handler: Handler): void;
      validator: Checker | null;
      readonly bag: Bag;
      readonly nested: { readonly subscribe: (cb: Watcher) => void };
    }
  `;
  const EMITTER = `
    export class Emitter {
      readonly #listeners: ((value: number) => void)[] = [];
      on(listener: (value: number) => void): void { this.#listeners.push(listener); }
      emit(value: number): void { for (const listener of this.#listeners) { listener(value); } }
    }
  `;
  const MACHINE = `
    import { Emitter } from "./emitter";
    import type { Options, Watcher } from "./types";
    interface Deps { readonly fire: () => void }
    export class Machine {
      #depth = 0;
      #busy = false;
      readonly #emitter = new Emitter();
      readonly #options: Options;
      readonly #deps: Deps = { fire: () => { this.#options.hooks[1]?.(); } };
      constructor(options: Options) { this.#options = options; }
      isDispatching(): boolean { return this.#depth > 0; }
      isBusy(): boolean { return this.#busy; }
      #assertNotReentrant(): void { if (this.isDispatching() || this.isBusy()) { throw new Error("reentrant"); } }
      go(): void { this.#assertNotReentrant(); }
      dispatch(): void {
        this.#depth++;
        try {
          this.#options.onValue(1);
          this.#emitter.emit(1);
          [1].forEach(() => { this.#options.later(); });
          this.#helper();
          this.#deps.fire();
        } finally {
          this.#depth--;
        }
      }
      #helper(): void { this.#options.hooks[0]?.(); }
      #shared(): void { this.#options.make()(); }
      busy(): void { this.#busy = true; try { this.#shared(); } finally { this.#busy = false; } }
      idle(): void { this.#shared(); }
      raisesOnly(): void { this.#depth++; try { this.#options.either(1 as never); } finally { void 0; } }
      lowersOnly(): void { try { void this.#options.tag\`x\`; } finally { this.#depth--; } }
      subscribe(): void { this.#emitter.on((value) => { this.#options.onValue(value); }); }
      build(): object { return new this.#options.Thing(); }
      settle(): void { void Promise.resolve(this.#options.thenable); }
      settleOwn(): void { void Promise.resolve(1).catch(() => undefined); }
      watch(cb: Watcher): void { cb(); }
      #run(step: () => void): void { step(); }
      run(): void { this.#run(() => undefined); }
    }
  `;
  const INDEX = `
    import { Machine } from "./machine";
    import type { Api, Options } from "./types";
    export { Machine } from "./machine";
    export function create(options: Options): Api {
      const machine = new Machine(options);
      const api: Api = {
        register(handler) { handler("ready"); },
        validator: null,
        bag: { log: () => undefined },
        nested: { subscribe: (cb) => { machine.watch(cb); } },
      };
      api.validator?.check(1);
      api.bag.log("created");
      return api;
    }
  `;
  const overrides = new Map(
    Object.entries({
      "types.ts": TYPES,
      "emitter.ts": EMITTER,
      "machine.ts": MACHINE,
      "index.ts": INDEX,
    }).map(([name, text]) => [path.join(SYNTHETIC, name), text]),
  );
  const layout: Layout = {
    root: SYNTHETIC,
    entries: ["index.ts"],
    surfaces: new Map([["Api", "types.ts"]]),
    families: ["types.ts › Checker"],
    transports: new Set(["emitter.ts › Emitter.#listeners"]),
    hops: new Set(["machine.ts › Deps", "machine.ts › Machine.#run()"]),
    ban: "machine.ts › Machine.#assertNotReentrant()",
    emitter: "emitter.ts › Emitter",
    adopter: "adopt.ts › adoptThenable()",
  };
  const found = census(
    layout,
    [...overrides.keys()],
    new Set([
      "machine.ts › settleOwn › then:Promise.resolve",
      "machine.ts › settleOwn › then:catch",
    ]),
    overrides,
  );
  const held = (key: string): boolean[] =>
    (found.places.get(key) ?? []).map((call) =>
      heldBy(call, found.windows, found),
    );

  it("a kind from a parameter, a method, a writable member, a factory's result, a container and a nested surface", () => {
    expect([...found.kinds.kinds.keys()].toSorted(byText)).toStrictEqual([
      "types.ts › Bag.log",
      "types.ts › Checker.*",
      "types.ts › Factory",
      "types.ts › Handler",
      "types.ts › Hook",
      "types.ts › Later",
      "types.ts › Listener",
      "types.ts › Made",
      "types.ts › StringListener",
      "types.ts › Tag",
      "types.ts › Watcher",
    ]);
  });

  it("a direct call, a call through a union, a tagged template and a family", () => {
    expect([...found.places.keys()].toSorted(byText)).toStrictEqual([
      "index.ts › create › call:Bag.log",
      "index.ts › register › call:Handler",
      "machine.ts › #helper › call:Hook",
      "machine.ts › #shared › call:Factory",
      "machine.ts › #shared › call:Made",
      "machine.ts › dispatch › call:Later",
      "machine.ts › dispatch › call:Listener",
      "machine.ts › dispatch › emit:1",
      "machine.ts › fire › call:Hook",
      "machine.ts › lowersOnly › call:Tag",
      "machine.ts › raisesOnly › call:Listener | StringListener",
      "machine.ts › settle › then:Promise.resolve",
      "machine.ts › watch › call:Watcher",
      "types.ts › Checker › family",
    ]);
  });

  it("the emitter dispatches its own transport and a closure handed to `on`", () => {
    expect([...found.dispatched.keys()].toSorted(byText)).toStrictEqual([
      "emitter.ts › emit › call:Emitter.#listeners",
      "machine.ts › subscribe › call:Listener",
    ]);
    expect([...found.transported.keys()]).toStrictEqual([
      "emitter.ts › Emitter.#listeners",
    ]);
  });

  it("a hop, an own protocol call, and a `new` of the application's constructor left unclassified", () => {
    expect([...found.hopped.keys()].toSorted(byText)).toStrictEqual([
      "machine.ts › Deps",
      "machine.ts › Machine.#run()",
    ]);
    expect([...found.ownProtocol].toSorted(byText)).toStrictEqual([
      "machine.ts › settleOwn › then:catch",
      "machine.ts › settleOwn › then:Promise.resolve",
    ]);
    expect([...found.unclassified]).toStrictEqual(["types.ts › Ctor"]);
    expect(found.unresolved).toStrictEqual([]);
  });

  it("a window needs a raise before the `try` and a lowering in its `finally`", () => {
    expect([...found.counters].toSorted(byText)).toStrictEqual([
      "#busy",
      "#depth",
    ]);
    expect(
      found.windows.map((window) => window.key).toSorted(byText),
    ).toStrictEqual([
      "machine.ts › busy [#busy]",
      "machine.ts › dispatch [#depth]",
    ]);
    expect(
      held("machine.ts › raisesOnly › call:Listener | StringListener"),
    ).toStrictEqual([false]);
    expect(held("machine.ts › lowersOnly › call:Tag")).toStrictEqual([false]);
  });

  it("a window holds its own lines and every-caller paths, not a function handed on or a second caller", () => {
    expect(held("machine.ts › dispatch › call:Listener")).toStrictEqual([true]);
    expect(held("machine.ts › dispatch › emit:1")).toStrictEqual([true]);
    expect(held("machine.ts › #helper › call:Hook")).toStrictEqual([true]);
    expect(held("machine.ts › fire › call:Hook")).toStrictEqual([true]);
    expect(held("machine.ts › dispatch › call:Later")).toStrictEqual([false]);
    expect(held("machine.ts › #shared › call:Made")).toStrictEqual([false]);
  });
});

// ---------------------------------------------------------------------------
// Fixtures: each spelling and each shape the result walk reads
// ---------------------------------------------------------------------------

describe("the result walk reads every spelling and every shape (#3112)", () => {
  const SYNTHETIC = path.join(SRC, "__results_synthetic__");

  const TYPES = `
    export type Listener = (value: number) => unknown;
    export type Hook = () => unknown;
    export type Later = () => unknown;
    export type Handler = (value: number) => unknown;
    export type Guard = () => unknown;
    export type Next = () => unknown;
    export type Interceptor = (next: Next) => unknown;
    export interface Validator { check(value: number): unknown }
    export interface Options {
      readonly onValue: Listener;
      readonly hooks: readonly Hook[];
      readonly later: Later;
      readonly handlers: ReadonlyMap<string, Handler>;
      readonly validator: Validator;
      readonly guard: Guard;
      readonly intercept: Interceptor;
    }
  `;
  const ADOPT = `
    export function adoptThenable(value: unknown): Promise<unknown> | undefined {
      return value instanceof Promise ? value : undefined;
    }
    export const ignore = (): undefined => undefined;
  `;
  const EMITTER = `
    import { adoptThenable, ignore } from "./adopt";
    export class Emitter {
      readonly #listeners: ((value: number) => unknown)[] = [];
      on(listener: (value: number) => unknown): void { this.#listeners.push(listener); }
      emit(value: number): void { for (const listener of this.#listeners) { this.#invoke(listener, value); } }
      #invoke(listener: (value: number) => unknown, value: number): void {
        const result = listener(value);
        adoptThenable(result)?.catch(ignore);
      }
    }
  `;
  const MACHINE = `
    import { adoptThenable, ignore } from "./adopt";
    import { Emitter } from "./emitter";
    import type { Handler, Options } from "./types";
    export class Machine {
      readonly #options: Options;
      readonly #handlers: ReadonlyMap<string, Handler>;
      readonly #emitter = new Emitter();
      #stored: unknown;
      constructor(options: Options) { this.#options = options; this.#handlers = options.handlers; }

      direct(): void { adoptThenable(this.#options.onValue(1))?.catch(ignore); }
      directDropped(): void { this.#options.onValue(2); }
      optional(): void { adoptThenable(this.#options.hooks[0]?.())?.catch(ignore); }
      optionalDropped(): void { this.#options.hooks[1]?.(); }
      wrapped(): void { const run = (): unknown => this.#options.later(); adoptThenable(run())?.catch(ignore); }
      wrappedDropped(): void { const runDropped = (): void => { this.#options.later(); }; runDropped(); }
      fromMap(): void { adoptThenable(this.#handlers.get("a")?.(1))?.catch(ignore); }
      fromMapDropped(): void { this.#handlers.get("b")?.(2); }
      method(): void { adoptThenable(this.#options.validator.check(1))?.catch(ignore); }
      methodDropped(): void { this.#options.validator.check(2); }

      narrowed(): boolean {
        const answer = this.#options.guard();
        if (typeof answer === "boolean") { return answer; }
        adoptThenable(answer)?.catch(ignore);
        return false;
      }
      unconsumed(): boolean {
        const answer = this.#options.guard();
        if (typeof answer === "boolean") { return answer; }
        const pending = adoptThenable(answer);
        return pending === undefined;
      }
      #produce(): unknown { return this.#options.onValue(3); }
      produced(): void { adoptThenable(this.#produce())?.catch(ignore); }
      async #awaitIt(): Promise<void> { await adoptThenable(this.#options.onValue(4)); }
      awaitCaller(): void { this.#awaitIt().catch(ignore); }
      async #awaitLost(): Promise<void> { await adoptThenable(this.#options.onValue(5)); }
      lostCaller(early: boolean): void {
        const pending = this.#awaitLost();
        if (early) { throw new Error("left"); }
        pending.catch(ignore);
      }
      chained(): void { void adoptThenable(this.#options.onValue(6))?.then(ignore).catch(ignore); }
      chainedDropped(): void { void adoptThenable(this.#options.onValue(7))?.then(ignore); }
      intercepted(): void { adoptThenable(this.#options.intercept(() => this.#options.onValue(8)))?.catch(ignore); }
      store(): void { this.#stored = this.#options.onValue(9); }
      drain(): void { adoptThenable(this.#stored)?.catch(ignore); }
      subscribe(): void { this.#emitter.on((value) => this.#options.onValue(value)); }
      fire(): void { this.#emitter.emit(10); }
      #run(sanitise?: (value: unknown) => unknown): unknown {
        const value = this.#options.onValue(11);
        return sanitise === undefined ? value : sanitise(value);
      }
      seamA(): void { adoptThenable(this.#run())?.catch(ignore); }
      seamB(): void { this.#run((value) => { adoptThenable(value)?.catch(ignore); return undefined; }); }

      #settle(promises: Promise<unknown>[], aborted: boolean): Promise<void> {
        return new Promise<void>((resolve) => {
          if (aborted) { void Promise.allSettled(promises); resolve(); return; }
          void Promise.allSettled(promises).then(() => { resolve(); });
        });
      }
      #settleEarly(promises: Promise<unknown>[], aborted: boolean): Promise<void> {
        return new Promise<void>((resolve) => {
          if (aborted) { resolve(); return; }
          void Promise.allSettled(promises).then(() => { resolve(); });
        });
      }
      leave(aborted: boolean): Promise<void> | undefined {
        let promises: Promise<unknown>[] | undefined;
        for (const hook of this.#options.hooks) {
          const pending = adoptThenable(hook());
          if (pending !== undefined) { promises ??= []; promises.push(pending); }
        }
        return promises === undefined ? undefined : this.#settle(promises, aborted);
      }
      leaveEarly(aborted: boolean): Promise<void> | undefined {
        let promises: Promise<unknown>[] | undefined;
        for (const hook of this.#options.hooks) {
          const pending = adoptThenable(hook());
          if (pending !== undefined) { promises ??= []; promises.push(pending); }
        }
        return promises === undefined ? undefined : this.#settleEarly(promises, aborted);
      }
    }
  `;
  const INDEX = `
    import { Machine } from "./machine";
    import type { Options } from "./types";
    export function create(options: Options): Machine { return new Machine(options); }
  `;
  const overrides = new Map(
    Object.entries({
      "types.ts": TYPES,
      "adopt.ts": ADOPT,
      "emitter.ts": EMITTER,
      "machine.ts": MACHINE,
      "index.ts": INDEX,
    }).map(([name, text]) => [path.join(SYNTHETIC, name), text]),
  );
  const layout: Layout = {
    root: SYNTHETIC,
    entries: ["index.ts"],
    surfaces: new Map(),
    families: [],
    transports: new Set(["emitter.ts › Emitter.#invoke().listener"]),
    hops: new Set(),
    ban: "machine.ts › Machine.#assertNotReentrant()",
    emitter: "emitter.ts › Emitter",
    adopter: "adopt.ts › adoptThenable()",
  };
  const found = census(
    layout,
    [...overrides.keys()],
    new Set(["emitter.ts › #invoke › then:catch"]),
    overrides,
  );
  const results = deriveResults(found, layout);
  // The fixture's own promise calls are protocol places to the census, and
  // core's own here: the comparison leaves them out.
  const verdictsOf = (keys: readonly string[]): [string, string][] =>
    keys.map((key) => [key, results.verdicts.get(key) ?? "<no place>"]);

  it("CONTROL — a call spelled directly, with `?.()`, in a wrapper closure, through a `Map` value or as an options method: found, held and lost", () => {
    const expected: [string, string][] = [
      ["machine.ts › direct › call:Listener", "consumed:direct"],
      ["machine.ts › directDropped › call:Listener", "dropped:directDropped"],
      ["machine.ts › optional › call:Hook", "consumed:optional"],
      ["machine.ts › optionalDropped › call:Hook", "dropped:optionalDropped"],
      ["machine.ts › run › call:Later", "consumed:wrapped"],
      ["machine.ts › runDropped › call:Later", "dropped:runDropped"],
      ["machine.ts › fromMap › call:Handler", "consumed:fromMap"],
      ["machine.ts › fromMapDropped › call:Handler", "dropped:fromMapDropped"],
      ["machine.ts › method › call:Validator.check", "consumed:method"],
      [
        "machine.ts › methodDropped › call:Validator.check",
        "dropped:methodDropped",
      ],
    ];

    expect(verdictsOf(expected.map(([key]) => key))).toStrictEqual(expected);
  });

  it("a narrowing, an adoption nothing consumes, a return, an await, a chain, a hand-off, a field, the emitter and a seam", () => {
    const expected: [string, string][] = [
      ["machine.ts › narrowed › call:Guard", "consumed:narrowed"],
      ["machine.ts › unconsumed › call:Guard", "dropped:unconsumed"],
      ["machine.ts › #produce › call:Listener", "consumed:produced"],
      ["machine.ts › #awaitIt › call:Listener", "awaited:#awaitIt"],
      ["machine.ts › #awaitLost › call:Listener", "awaited:#awaitLost"],
      ["machine.ts › chained › call:Listener", "consumed:chained"],
      ["machine.ts › chainedDropped › call:Listener", "dropped:chainedDropped"],
      ["machine.ts › intercepted › call:Interceptor", "consumed:intercepted"],
      ["machine.ts › intercepted › call:Listener", "returned:next"],
      ["machine.ts › store › call:Listener", "consumed:drain"],
      ["machine.ts › subscribe › call:Listener", "consumed:#invoke"],
      ["machine.ts › fire › emit:10", "consumed:#invoke"],
      [
        "emitter.ts › #invoke › call:Emitter.#invoke().listener",
        "consumed:#invoke",
      ],
      [
        "machine.ts › #run › call:Listener",
        "seamA: consumed:seamA; seamB: consumed:seamB",
      ],
    ];

    expect(verdictsOf(expected.map(([key]) => key))).toStrictEqual(expected);
  });

  it("an early exit that skips the settle drops the value, and a promise built around an awaited one is followed past a throw", () => {
    expect(
      verdictsOf([
        "machine.ts › leave › call:Hook",
        "machine.ts › leaveEarly › call:Hook",
      ]),
    ).toStrictEqual([
      ["machine.ts › leave › call:Hook", "awaited:#settle | consumed:#settle"],
      [
        "machine.ts › leaveEarly › call:Hook",
        "awaited:#settleEarly | dropped:#settleEarly",
      ],
    ]);
    expect(
      [...results.derived].toSorted(([a], [b]) => byText(a, b)),
    ).toStrictEqual([
      ["#awaitIt › async", "consumed:awaitCaller"],
      ["#awaitLost › async", "consumed:lostCaller | dropped:lostCaller"],
    ]);
  });

  it("every place of the fixture is one of the spellings and shapes above, or its own promise calls", () => {
    expect(
      [...results.verdicts.keys()]
        .filter((key) => !signOf(key).startsWith("then:"))
        .toSorted(byText),
    ).toStrictEqual(
      [
        "emitter.ts › #invoke › call:Emitter.#invoke().listener",
        "machine.ts › #awaitIt › call:Listener",
        "machine.ts › #awaitLost › call:Listener",
        "machine.ts › #produce › call:Listener",
        "machine.ts › #run › call:Listener",
        "machine.ts › chained › call:Listener",
        "machine.ts › chainedDropped › call:Listener",
        "machine.ts › direct › call:Listener",
        "machine.ts › directDropped › call:Listener",
        "machine.ts › fire › emit:10",
        "machine.ts › fromMap › call:Handler",
        "machine.ts › fromMapDropped › call:Handler",
        "machine.ts › intercepted › call:Interceptor",
        "machine.ts › intercepted › call:Listener",
        "machine.ts › leave › call:Hook",
        "machine.ts › leaveEarly › call:Hook",
        "machine.ts › method › call:Validator.check",
        "machine.ts › methodDropped › call:Validator.check",
        "machine.ts › narrowed › call:Guard",
        "machine.ts › optional › call:Hook",
        "machine.ts › optionalDropped › call:Hook",
        "machine.ts › run › call:Later",
        "machine.ts › runDropped › call:Later",
        "machine.ts › store › call:Listener",
        "machine.ts › subscribe › call:Listener",
        "machine.ts › unconsumed › call:Guard",
      ].toSorted(byText),
    );
  });
});
