import { existsSync, globSync, readFileSync } from "node:fs";
import path from "node:path";

import * as ts from "typescript";
import { describe, expect, it } from "vitest";

import { createRouter, getNavigator } from "@real-router/core";
import {
  getDependenciesApi,
  getLifecycleApi,
  getPluginApi,
  getRoutesApi,
} from "@real-router/core/api";

import {
  augmentations,
  byReach,
  COMPONENTS,
  strongest,
  traceProps,
} from "./helpers";

import type { Reach, Seeds } from "./helpers";

/**
 * How many doors there are — the one question the six sibling censuses cannot
 * answer separately, because each pins a SET and the number is their sum
 * (#2303).
 *
 * ⚠ **A sum is only meaningful if nothing is counted twice, so that is pinned
 * first.** Every name here is qualified by its owner — `Route.decodeParams` is
 * not `Plugin.onStart` and neither is `getPluginApi.matchPath` — and the cell below
 * asserts the union is exactly as large as the buckets added up. A door that
 * starts appearing in two buckets reds that assertion before it reaches the
 * total.
 *
 * ⚑ Three boundary decisions are made here rather than measured, and each one
 * changes the number:
 *
 * - **One component counts once, however many adapters implement it.** A prop
 *   is a door of `Link` when the trace carries it to the router in any of the
 *   six; counting per adapter would multiply every door by its implementations.
 * - **The provider is counted from React's declaration.** Angular's router
 *   construction is a different door — `provideClientRouter` and
 *   `startServerRouter` take `plugins` and `deps` and BUILD a router where the
 *   other five providers are handed one — and the members only they take,
 *   `baseRouter`, `plugins`, `deps` and the server's `platformRef`, are
 *   outside this total.
 * - **Callback CONTRACTS are not counted.** `GuardFn`, `PluginFactory` and the
 *   nine others are the type of what gets attached; the door is the slot it
 *   attaches to, and those slots are already here.
 *
 * ⚠ **Two axes are deliberately absent**, for the reason the folder README
 * states: what core hands out per navigation, and what guards a door, are
 * counted in units that are not places-to-put-something. Adding them to this
 * sum would repeat the category error this census exists to avoid.
 */
describe("door total (#2303)", () => {
  const ROOT = path.resolve(__dirname, "../../../../..");

  const parse = (file: string): ts.SourceFile =>
    ts.createSourceFile(
      file,
      readFileSync(file, "utf8"),
      ts.ScriptTarget.Latest,
      true,
      ts.ScriptKind.TS,
    );

  /**
   * A member that holds a primitive no one can write takes nothing and hands
   * every reader the same value. The router's brand is one: core stamps `true`
   * on the instance and reads it back to recognise it. A frozen surface's
   * members cannot be written either, and they stay members: each is a method
   * or an object a consumer reaches into.
   */
  const isConstant = (o: object, key: PropertyKey): boolean => {
    const descriptor = Object.getOwnPropertyDescriptor(o, key);
    const value: unknown = descriptor?.value;

    return (
      descriptor?.writable === false &&
      typeof value !== "function" &&
      (value === null || typeof value !== "object")
    );
  };

  /** Constants `membersOf` left out, qualified as the buckets qualify a door. */
  const constants: string[] = [];

  const membersOf = (o: object, owner: string): string[] =>
    Reflect.ownKeys(o).flatMap((key) => {
      if (isConstant(o, key)) {
        constants.push(`${owner}.${String(key)}`);

        return [];
      }

      return [String(key)];
    });

  /** Named members of one interface, wherever it is declared among `files`. */
  function fieldsOf(files: string[], name: string): string[] {
    for (const file of files) {
      for (const st of parse(file).statements) {
        if (ts.isInterfaceDeclaration(st) && st.name.text === name) {
          return st.members
            .filter((m) => m.name !== undefined && ts.isIdentifier(m.name))
            .map((m) => (m.name as ts.Identifier).text);
        }
      }
    }

    return [];
  }

  /**
   * Every published shape an application FILLS, by NAME — no paths.
   *
   * ⚑ Which file declares a shape is derivable, and a table of paths is one
   * more hand-written list to go stale. This list says only WHICH shapes are
   * doors; where they live and what fields they carry is read off the tree.
   */
  const CORE_BAGS = new Set([
    // core's own bags
    "Route",
    "Options",
    "NavigationOptions",
    // ⚑ The `to` descriptor an adapter takes as one prop and core takes as one
    // argument. Its FIELDS are what an application fills, and counting the prop
    // alone hid three of them.
    "NavigationTarget",
    "QueryParamsOptions",
    "LimitsConfig",
    "LoggerConfig",
    "RouteConfigUpdate",
    "Plugin",
    // plugin option bags
    "BrowserPluginOptions",
    "HashPluginOptions",
    "LoggerPluginConfig",
    "MemoryPluginOptions",
    "NavigationPluginOptions",
    "PreloadPluginOptions",
    "SearchSchemaPluginOptions",
    // the shape `rscActionPluginFactory`'s callback RETURNS
    "RscActionResult",
    // what a provider prop carries
    "RouteAnnouncerOptions",
    "ScrollRestorationOptions",
    "ScrollSpyOptions",
    // adapter and utility bags an application hands in
    "ActiveRouteSourceOptions",
    "HydrateRouterOptions",
    "InjectDeferredScriptsOptions",
    "ObservableOptions",
    "SerializeRouterStateOptions",
    "SerializeStateOptions",
    "UseRouteEnterOptions",
    "UseRouteExitOptions",
    "RealRouterOptions",
    "LinkAttachmentParams",
    "LinkDirectiveValue",
    "StaticPathEntry",
    // an observer an application fills member by member — all three optional
    "Observer",
    // the request `createRequestScope` serves: its `signal` becomes the
    // clone's `abortSignal` and the stop of the request router
    "RequestLike",
  ]);

  /** Shape name → every file of the tree that declares it at top level, sorted. */
  function treeIndex(): Map<string, string[]> {
    const index = new Map<string, string[]>();

    for (const relative of [
      ...new Set([
        ...globSync("packages/*/src/**/*.ts", { cwd: ROOT }),
        ...globSync("shared/*/**/*.ts", { cwd: ROOT }),
      ]),
    ].toSorted((a, b) => a.localeCompare(b))) {
      for (const st of parse(path.join(ROOT, relative)).statements) {
        if (ts.isInterfaceDeclaration(st) || ts.isTypeAliasDeclaration(st)) {
          const files = index.get(st.name.text) ?? [];

          files.push(path.join(ROOT, relative));
          index.set(st.name.text, files);
        }
      }
    }

    return index;
  }

  /**
   * The fields of a shape, found rather than named.
   *
   * ⚑ A name declared more than once is read from every declaration a manifest
   * publishes — six adapters' `UseRouteEnterOptions` are one door — and from
   * the whole tree only when none is published. A first match would follow the
   * order the glob walks the tree: core declares an `Options` of the query
   * engine beside the router's, and only the router's is published.
   *
   * ⚠ A bag that extends another type fails here: its lexical members would
   * leave out what it inherits, and the count would be short in silence.
   */
  function shapeFields(name: string): string[] {
    const files = compiled.published.get(name) ?? TREE.get(name) ?? [];

    return [
      ...new Set(
        files.flatMap((file) =>
          parse(file).statements.flatMap((st) => ownFields(file, st, name)),
        ),
      ),
    ];
  }

  const namedMembers = (members: ts.NodeArray<ts.TypeElement>): string[] =>
    members.flatMap((m) =>
      m.name !== undefined && ts.isIdentifier(m.name) ? [m.name.text] : [],
    );

  /** The fields one declaration of `name` writes itself. */
  function ownFields(file: string, st: ts.Statement, name: string): string[] {
    if (ts.isInterfaceDeclaration(st) && st.name.text === name) {
      if (st.heritageClauses !== undefined) {
        throw new Error(`${file}: bag ${name} extends another type`);
      }

      return namedMembers(st.members);
    }

    return ts.isTypeAliasDeclaration(st) &&
      st.name.text === name &&
      ts.isTypeLiteralNode(st.type)
      ? namedMembers(st.type.members)
      : [];
  }

  const FACTORIES: Record<string, string> = {
    browserPluginFactory: "browser-plugin/src/factory.ts",
    hashPluginFactory: "hash-plugin/src/factory.ts",
    lifecyclePluginFactory: "lifecycle-plugin/src/factory.ts",
    loggerPluginFactory: "logger-plugin/src/factory.ts",
    memoryPluginFactory: "memory-plugin/src/factory.ts",
    navigationPluginFactory: "navigation-plugin/src/factory.ts",
    persistentParamsPluginFactory: "persistent-params-plugin/src/factory.ts",
    preloadPluginFactory: "preload-plugin/src/factory.ts",
    rscServerPluginFactory: "rsc-server-plugin/src/factory.ts",
    ssrDataPluginFactory: "ssr-data-plugin/src/factory.ts",
    validationPlugin: "validation-plugin/src/validationPlugin.ts",
    searchSchemaPlugin: "search-schema-plugin/src/factory.ts",
    rscActionPluginFactory: "rsc-server-plugin/src/actionFactory.ts",
  };

  /**
   * What plugins merge into core's interfaces by `declare module`, by target.
   *
   * ⚑ Core declares ten fields on `Route` and carries an index signature so
   * plugins add their own; those additions are doors an application fills and
   * core cannot refuse, and counting only what core declares hides every one of
   * them. The same holds for the methods a plugin adds to `Router`. Derived
   * from the `declare module` blocks rather than listed, because the list is
   * exactly what goes stale when a plugin grows a field.
   */
  const AUGMENTED = augmentations(
    ROOT,
    globSync("packages/*/src/**/*.ts", { cwd: ROOT }),
  );

  /**
   * Each component's props, traced in every implementation it has.
   *
   * ⚑ One component counts once: a prop is a door when ANY implementation
   * carries it to the router. Adapters may spell one prop two ways — Svelte
   * writes the click handler as the DOM does, `onclick` — so a door is labelled
   * by the spelling most implementations use.
   */
  function traceComponent(
    implementations: readonly (readonly [string, Seeds])[],
  ): Record<Reach, string[]> {
    const spellings = new Map<string, Map<string, number>>();
    const reaches = new Map<string, Set<Reach>>();

    for (const [relative, seeds] of implementations) {
      for (const [prop, reach] of Object.entries(
        traceProps(path.join(ROOT, relative), seeds),
      )) {
        const key = prop.toLowerCase();
        const spelled = spellings.get(key) ?? new Map<string, number>();

        spelled.set(prop, (spelled.get(prop) ?? 0) + 1);
        spellings.set(key, spelled);
        reaches.set(key, (reaches.get(key) ?? new Set()).add(reach));
      }
    }

    const label = (key: string): string =>
      [...(spellings.get(key) ?? [])].toSorted(
        ([a, n], [b, m]) => m - n || a.localeCompare(b),
      )[0][0];
    const verdicts: Record<string, Reach> = {};

    for (const [key, seen] of reaches) {
      verdicts[label(key)] = strongest(seen);
    }

    return byReach(verdicts);
  }

  function factoryParams(): string[] {
    return Object.entries(FACTORIES).flatMap(([factory, relative]) => {
      const sf = parse(path.join(ROOT, "packages", relative));

      return sf.statements.flatMap((st) =>
        ts.isFunctionDeclaration(st) && st.name?.text === factory
          ? st.parameters.map((p) => `${factory}.${p.name.getText(sf)}`)
          : [],
      );
    });
  }

  /**
   * A plugin's method on `Router` is a door the facade read off a bare router
   * cannot show, so each surface a plugin augments gets a bucket of its own.
   * One that redeclares a member core already has adds an overload, not a
   * door, and is left to the facade; the overloads are returned.
   */
  function surfaceAugmentations(
    facade: readonly string[],
    buckets: Record<string, string[]>,
  ): string[] {
    const overloads: string[] = [];

    for (const [target, members] of Object.entries(AUGMENTED)) {
      if (WHY_NOT[target] !== "surface") {
        continue;
      }

      // ⚠ Anti-vacuum: a surface with no live object to subtract would count
      // the members core already owns a second time.
      if (target !== "Router") {
        throw new Error(`no live surface to subtract for ${target}`);
      }

      buckets[`plugin augmentations: ${target}`] = members.flatMap((m) => {
        if (facade.includes(m)) {
          overloads.push(`${target}.${m}`);

          return [];
        }

        return [`${target}.${m}`];
      });
    }

    return overloads;
  }

  function census(inline: Record<string, string[]>): {
    buckets: Record<string, string[]>;
    union: Set<string>;
    overloads: string[];
    traced: Record<string, Record<Reach, string[]>>;
  } {
    const router = createRouter([{ name: "u", path: "/u/:id?tab" }]);
    const buckets: Record<string, string[]> = {};

    // ⚑ No `getInternals`: no subpath publishes it (#2386), so its members are
    // doors to nothing outside core.
    const surfaces: Record<string, object> = {
      getPluginApi: getPluginApi(router),
      getRoutesApi: getRoutesApi(router),
      getNavigator: getNavigator(router),
      getDependenciesApi: getDependenciesApi(router),
      getLifecycleApi: getLifecycleApi(router),
    };

    buckets["surface members"] = Object.entries(surfaces).flatMap(([s, o]) =>
      membersOf(o, s).map((m) => `${s}.${m}`),
    );

    const facade = [
      ...new Set([
        ...membersOf(router, "Router"),
        ...membersOf(Object.getPrototypeOf(router) as object, "Router"),
      ]),
    ].filter((m) => m !== "constructor");

    buckets["Router facade"] = facade.map((m) => `Router.${m}`);

    for (const bag of CORE_BAGS) {
      buckets[`bag: ${bag}`] = shapeFields(bag).map((f) => `${bag}.${f}`);
    }

    buckets["plugin factory params"] = factoryParams();

    for (const [key, fields] of Object.entries(inline)) {
      buckets[`inline bag: ${key}`] = fields;
    }

    buckets["plugin augmentations"] = Object.entries(AUGMENTED)
      .filter(([target]) => CORE_BAGS.has(target))
      .flatMap(([target, members]) => members.map((m) => `${target}.${m}`));

    const overloads = surfaceAugmentations(facade, buckets);

    const traced: Record<string, Record<Reach, string[]>> = {};

    for (const [component, implementations] of Object.entries(COMPONENTS)) {
      traced[component] = traceComponent(implementations);
      buckets[`props: ${component}`] = traced[component].door.map(
        (p) => `${component}.${p}`,
      );
    }

    return {
      buckets,
      union: new Set(Object.values(buckets).flat()),
      overloads,
      traced,
    };
  }

  /**
   * Why a symbol that COULD hold doors does not contribute one.
   *
   * ⚑ The seeds above are hand-written, so the count is exactly as complete as
   * they are — and nothing proved they were until this table. Every exported
   * interface in core's types and every plugin factory in the tree has to be
   * accounted for here; an unclassified one reds rather than being absent from
   * a number nobody re-derives.
   */
  const WHY_NOT: Record<string, string> = {
    // Handed out by core: counted as members of a live surface, not as a bag.
    ContextNamespaceClaim: "surface",
    DependenciesApi: "surface",
    CheckPositionMap: "surface",
    DiagnosticEventMap: "surface",
    InterceptableMethodMap: "surface",
    LifecycleApi: "surface",
    Navigator: "surface",
    PathReading: "surface",
    PluginApi: "surface",
    Router: "surface",
    RouterError: "surface",
    RouterLogger: "surface",
    RoutesApi: "surface",
    // Built by core and handed out. The handout axis owns these.
    AdoptedOrigins: "output",
    LeaveState: "output",
    RouteTreeState: "output",
    SimpleState: "output",
    State: "output",
    SubscribeState: "output",
    TransitionMeta: "output",
    TreeChangedAdd: "output",
    TreeChangedClear: "output",
    TreeChangedRemove: "output",
    TreeChangedReplace: "output",
    TreeChangedRootPath: "output",
    TreeChangedUpdate: "output",
    // Type-level maps with no runtime instance to fill.
    ErrorCodeToValueMap: "type-map",
    EventToNameMap: "type-map",
    EventToPluginMap: "type-map",
    StateContext: "open-record",
    // The channels a codec is handed and returns, `UrlChannels` being what
    // `decodeParams` is handed — the door is the `Route.decodeParams` /
    // `encodeParams` slot, already counted.
    ParamsSearch: "callback contract",
    UrlChannels: "callback contract",
    // Plugin shapes core or the plugin BUILDS and publishes on `state.context`;
    // an application reads them, and the handout axis owns what that costs.
    BrowserContext: "output",
    HydrationMark: "output",
    MemoryContext: "output",
    NavigationMeta: "output",
    RscPayload: "output",
    // The platform adapters an application MAY implement and hand to a factory.
    // The parameter slot is the door and is counted; the interface is the
    // contract the plugin calls back on, which is the returns axis, not this
    // one. A required method is what makes a shape a contract — the cell
    // "a shape with a required method is a contract" holds the rule.
    Browser: "handed-in contract",
    NavigationBrowser: "handed-in contract",
    // The same for the authors of an adapter: what `createRouteExitGate` asks.
    ExitPage: "handed-in contract",
    // A function an application attaches to a route — counted as the augmented
    // `Route.preload` slot, not twice as its own type.
    PreloadTarget: "callback contract",
    // The external Standard Schema spec a schema library implements.
    StandardSchemaV1: "external spec",
    StandardSchemaV1Issue: "external spec",
    StandardSchemaV1Result: "external spec",
    // Adapter and utility shapes core or an adapter BUILDS and hands out. Each
    // was classified by POSITION — measured, they appear as a return type or as
    // the parameter of a callback the application writes, never as a bag the
    // application fills.
    ActiveNameSelector: "output",
    DeferredPayload: "output",
    DirectionTracker: "output — `createDirectionTracker()` mints it",
    DismissableErrorSnapshot: "output",
    ErrorContext: "output",
    HttpStatusSink: "output — `createHttpStatusSink()` mints it",
    RequestScope: "output",
    RouteContext: "output",
    RouteEnterContext: "output — handed TO the handler an application writes",
    RouteExitContext: "output — handed TO the handler an application writes",
    RouteExitGate: "output — `createRouteExitGate()` mints it",
    RouteNodeSnapshot: "output",
    RouterContextValue: "output",
    RouterErrorSnapshot: "output",
    RouterTransitionSnapshot: "output",
    RouteSignals: "output",
    RouteSnapshot: "output",
    RouteState: "output",
    SsrLoaderContext: "output — handed TO the loader an application writes",
    Subscription: "output — `@real-router/rx`'s `subscribe()` returns it",
    // Handed out by core or by `@real-router/sources`, counted as live members.
    RouterSource: "surface",
    RouteTree: "surface",
    // A component's props: counted by trace, as the `props: <component>` bucket.
    InkLinkProps: "component props",
    InkRouterProviderProps: "component props",
    LinkProps: "component props",
    RouteViewProps: "component props",
    ClientRouterSetup:
      "Angular's router construction — a different door, excluded by decision above",
    ServerRenderContext:
      "Angular's router construction — a different door, excluded by decision above",
    ServerRouterSetup:
      "Angular's router construction — a different door, excluded by decision above",
    // Frozen constant objects a package publishes for reading, not filling.
    DEFAULT_ACTIVE_OPTIONS: "output — a frozen default, read not filled",
    errorCodes: "output — a frozen constant table",
    events: "output — a frozen constant table",
    RouteView: "render plumbing",
    // Render plumbing: a component's own props, which the folder README puts
    // outside the census — none of them carries data into routing state.
    AwaitProps: "render plumbing",
    HttpStatusCodeProps: "render plumbing",
    HttpStatusProviderProps: "render plumbing",
    RouteViewMatchProps: "render plumbing",
    RouteViewSelfProps: "render plumbing",
    RouterErrorBoundaryProps: "render plumbing",
    // The loader map an application supplies — counted as the factory
    // parameter it is passed through, not twice as its own type.
    DataLoaderTarget: "callback contract",
    RscLoaderTarget: "callback contract",
    // Derived views and outputs.
    AnyOptions:
      "output — the erased view of `Options` that `getOptions` hands out",
    ReadonlyRoute: "output — the frozen view of `Route`",
    RouterEvent: "output",
    SerializedRouterState: "output",
    TreeChangedEvent: "output",
    TreeStructuralPatch: "output",
    Matcher: "surface",
    // Error classes: their one static member is `Symbol.hasInstance`, which
    // answers from the value `instanceof` hands it — its prototype chain, or
    // its mark — and keeps nothing.
    LoaderNotFound: "thrown by an application's loader, caught by its handler",
    LoaderRedirect: "thrown by an application's loader, caught by its handler",
    LoaderTimeout: "output — `withTimeout` rejects with it",
    // Factories the census does not seed, each for its own reason.
    createRouterPlugin: "takes core's own router, not an application value",
    internalDefect:
      "its members are CONSTRUCTORS, not doors — the unbracketed form names no door by design (#1845)",
  };

  function barrelNames(file: string, seen: Set<string>): string[] {
    if (seen.has(file) || !existsSync(file)) {
      return [];
    }

    seen.add(file);

    const out: string[] = [];

    for (const st of parse(file).statements) {
      if (ts.isExportDeclaration(st)) {
        out.push(...fromExport(st, file, seen));

        continue;
      }

      if (
        ts.canHaveModifiers(st) &&
        (ts.getModifiers(st) ?? []).some(
          (m) => m.kind === ts.SyntaxKind.ExportKeyword,
        )
      ) {
        out.push(...declaredName(st));
      }
    }

    return out;
  }

  function fromExport(
    st: ts.ExportDeclaration,
    file: string,
    seen: Set<string>,
  ): string[] {
    if (st.exportClause !== undefined) {
      return ts.isNamedExports(st.exportClause)
        ? st.exportClause.elements.map((element) => element.name.text)
        : [];
    }

    const spec =
      st.moduleSpecifier !== undefined && ts.isStringLiteral(st.moduleSpecifier)
        ? st.moduleSpecifier.text
        : undefined;

    if (!spec?.startsWith(".")) {
      return [];
    }

    const base = path.resolve(path.dirname(file), spec);
    const target = [
      `${base}.ts`,
      `${base}.tsx`,
      path.join(base, "index.ts"),
      path.join(base, "index.tsx"),
    ].find((candidate) => existsSync(candidate));

    // ⚠ Anti-vacuum: an unresolvable star would shrink the published set and
    // let every shape behind it pass unclassified.
    if (target === undefined) {
      throw new Error(`${file}: unresolvable export * from "${spec}"`);
    }

    return barrelNames(target, seen);
  }

  function declaredName(st: ts.Statement): string[] {
    if (
      ts.isInterfaceDeclaration(st) ||
      ts.isTypeAliasDeclaration(st) ||
      ts.isClassDeclaration(st) ||
      ts.isFunctionDeclaration(st)
    ) {
      return st.name ? [st.name.text] : [];
    }

    return ts.isVariableStatement(st)
      ? st.declarationList.declarations
          .filter((d) => ts.isIdentifier(d.name))
          .map((d) => (d.name as ts.Identifier).text)
      : [];
  }

  function sourceEntryOf(
    conditions: Record<string, unknown>,
    directory: string,
  ): string | undefined {
    const declared = conditions["@real-router/internal-source"];

    if (typeof declared === "string") {
      return declared;
    }

    const dist = conditions.import ?? conditions.svelte ?? conditions.default;

    if (typeof dist !== "string") {
      return undefined;
    }

    const stripped = dist
      .replace(/^\.\/dist\/(?:esm\/)?/, "./src/")
      .replace(/\.(?:mjs|cjs|js)$/, "");

    return [`${stripped}.ts`, `${stripped}.tsx`, `${stripped}/index.ts`].find(
      (candidate) => existsSync(path.join(directory, candidate)),
    );
  }

  function publishedNames(): Set<string> {
    const out = new Set<string>();

    for (const relative of globSync("packages/*/package.json", { cwd: ROOT })) {
      const directory = path.dirname(path.join(ROOT, relative));
      const manifest = JSON.parse(
        readFileSync(path.join(ROOT, relative), "utf8"),
      ) as { exports?: Record<string, Record<string, unknown>> };

      for (const conditions of Object.values(manifest.exports ?? {})) {
        const entry = sourceEntryOf(conditions, directory);

        if (entry !== undefined) {
          for (const name of barrelNames(
            path.join(directory, entry),
            new Set(),
          )) {
            out.add(name);
          }
        }
      }
    }

    return out;
  }

  /**
   * Published names whose TYPE has members, asked of the compiler.
   *
   * ⚑ A parser has to be taught every syntax a bag can be written in, and it
   * was taught two before this — an interface and an object type-alias — while
   * a union with an object member and an inline parameter bag slipped past.
   * Widening the recogniser one form at a time is the same defect as widening a
   * list of directories one entry at a time. The checker answers for every
   * form at once, because the question it is asked is "does this type have
   * members", not "what does this declaration look like".
   *
   * ⚠ Two filters keep it honest. Callable types are out — a component or a
   * factory is not a bag. And a member counts only if it is DECLARED IN THIS
   * TREE: a union of string literals reports `String.prototype`'s members, and
   * every enum-shaped type in the repository would otherwise read as a door.
   *
   * ⚠ `checkerShapes()` costs a `ts.createProgram` over every published entry,
   * so the file calls it once, at collection, and every cell reads that answer
   * from `compiled` (#2329). A call inside a test puts the build under
   * `testTimeout`, which it can miss under coverage on a loaded CI runner.
   */
  /**
   * Does this type declare members of its OWN, in this tree?
   *
   * A callable type is a component or a factory, not a bag. And a union of
   * string literals reports `String.prototype`'s members, so every enum-shaped
   * type in the repository would read as a door without the second filter.
   */
  function hasOwnMembers(checker: ts.TypeChecker, type: ts.Type): boolean {
    if (checker.getSignaturesOfType(type, ts.SignatureKind.Call).length > 0) {
      return false;
    }

    return checker.getPropertiesOfType(type).some((property) =>
      property.declarations?.some((d) => {
        const file = d.getSourceFile().fileName;

        return file.startsWith(ROOT) && !file.includes("node_modules");
      }),
    );
  }

  /**
   * A published FUNCTION can take its bag inline, with no name for a name-keyed
   * scan to find — `defer({ critical, deferred })` is one.
   */
  function collectInlineBags(
    name: string,
    declaration: ts.SignatureDeclaration,
    out: Set<string>,
    inline: Record<string, string[]>,
  ): void {
    for (const parameter of declaration.parameters) {
      if (
        parameter.type === undefined ||
        !ts.isTypeLiteralNode(parameter.type)
      ) {
        continue;
      }

      const key = `${name}(${parameter.name.getText()})`;

      out.add(key);
      inline[key] = parameter.type.members
        .filter((m) => m.name !== undefined && ts.isIdentifier(m.name))
        .map((m) => `${name}.${(m.name as ts.Identifier).text}`);
    }
  }

  function noteExport(
    checker: ts.TypeChecker,
    exported: ts.Symbol,
    out: Set<string>,
    inline: Record<string, string[]>,
  ): void {
    const name = exported.getName();
    const symbol =
      exported.flags & ts.SymbolFlags.Alias
        ? checker.getAliasedSymbol(exported)
        : exported;
    const declaration = symbol.declarations?.[0];

    if (declaration === undefined) {
      return;
    }

    const signature = callableOf(declaration);

    if (signature !== undefined) {
      collectInlineBags(name, signature, out, inline);

      return;
    }

    // ⚑ No filter on the KIND of declaration. Asking only interfaces, then
    // interfaces and aliases, then those and function declarations, is the same
    // hand-maintained list the scope and the recogniser already were — it just
    // moved into an `if`. A class and a `const` can carry members too, and the
    // checker answers for all of them from the type.
    const type =
      ts.isTypeAliasDeclaration(declaration) ||
      ts.isInterfaceDeclaration(declaration)
        ? checker.getDeclaredTypeOfSymbol(symbol)
        : checker.getTypeOfSymbolAtLocation(symbol, declaration);

    if (hasOwnMembers(checker, type)) {
      out.add(name);
    }
  }

  /** The signature of anything callable, however it was written. */
  function callableOf(
    declaration: ts.Declaration,
  ): ts.SignatureDeclaration | undefined {
    if (ts.isFunctionDeclaration(declaration)) {
      return declaration;
    }

    if (
      ts.isVariableDeclaration(declaration) &&
      declaration.initializer !== undefined &&
      (ts.isArrowFunction(declaration.initializer) ||
        ts.isFunctionExpression(declaration.initializer))
    ) {
      return declaration.initializer;
    }

    return undefined;
  }

  /**
   * Which published entry points ACCEPT a value of each name.
   *
   * ⚑ This is the verdict check, and it exists because the ratchet above only
   * forces a classification — it cannot say the classification is RIGHT. A name
   * called `output` that some published signature accepts from the application
   * is the shape of a wrong verdict.
   */
  /** A published callable, or every callable member of a published surface. */
  function callablesOf(
    checker: ts.TypeChecker,
    label: string,
    type: ts.Type,
  ): [string, ts.Signature][] {
    const own = checker.getSignaturesOfType(type, ts.SignatureKind.Call);

    if (own.length > 0) {
      return own.map((signature) => [label, signature]);
    }

    const out: [string, ts.Signature][] = [];

    for (const property of checker.getPropertiesOfType(type)) {
      const declaration = property.declarations?.[0];

      if (declaration === undefined) {
        continue;
      }

      const propertyType = checker.getTypeOfSymbolAtLocation(
        property,
        declaration,
      );

      for (const signature of checker.getSignaturesOfType(
        propertyType,
        ts.SignatureKind.Call,
      )) {
        out.push([`${label}.${property.getName()}`, signature]);
      }
    }

    return out;
  }

  /**
   * Every capitalised name a parameter's declaration mentions, against the
   * entry point that accepts it.
   *
   * ⚠ Recorded for EVERY name rather than for the verdicts it can refute: the
   * cell that filters is what knows them, so this walk carries no dependency on
   * a table declared below it.
   *
   * ⚠ Where the name sits in the declaration never reaches a verdict: a name
   * inside a callback the application is handed reads as one it fills.
   * IMPLEMENTATION_NOTES "The door census derives its verdicts" records why no
   * excuse hides a door today.
   */
  function noteParameter(
    label: string,
    parameter: ts.Symbol,
    accepts: Record<string, string[]>,
  ): void {
    const declaration = parameter.declarations?.[0];

    if (declaration === undefined) {
      return;
    }

    for (const match of declaration
      .getText()
      .matchAll(/\b[A-Z][A-Za-z0-9]*\b/g)) {
      const name = match[0];

      accepts[name] ??= [];

      if (!accepts[name].includes(label)) {
        accepts[name].push(label);
      }
    }
  }

  function noteAccepted(
    checker: ts.TypeChecker,
    exported: ts.Symbol,
    accepts: Record<string, string[]>,
  ): void {
    const symbol =
      exported.flags & ts.SymbolFlags.Alias
        ? checker.getAliasedSymbol(exported)
        : exported;
    const declaration = symbol.declarations?.[0];

    if (declaration === undefined) {
      return;
    }

    const type =
      ts.isTypeAliasDeclaration(declaration) ||
      ts.isInterfaceDeclaration(declaration)
        ? checker.getDeclaredTypeOfSymbol(symbol)
        : checker.getTypeOfSymbolAtLocation(symbol, declaration);

    const callables = callablesOf(checker, exported.getName(), type);

    for (const [label, sig] of callables) {
      for (const parameter of sig.getParameters()) {
        noteParameter(label, parameter, accepts);
      }
    }
  }

  /** Inside a `declare module` block — a member merged in from outside. */
  function inAugmentation(node: ts.Node): boolean {
    for (let n = node.parent; !ts.isSourceFile(n); n = n.parent) {
      if (ts.isModuleDeclaration(n) && ts.isStringLiteral(n.name)) {
        return true;
      }
    }

    return false;
  }

  type ShapeDeclaration = ts.InterfaceDeclaration | ts.TypeAliasDeclaration;

  /** What a shape's members are, inherited ones included, as the checker sees them. */
  interface Members {
    readonly members: string[];
    /** Members not marked optional whose type is a function in every branch. */
    readonly required: string[];
  }

  function membersOfShape(
    checker: ts.TypeChecker,
    declarations: readonly ShapeDeclaration[],
  ): Members {
    const members = new Set<string>();
    const required = new Set<string>();

    for (const declaration of declarations) {
      const symbol = checker.getSymbolAtLocation(declaration.name);

      if (symbol === undefined) {
        continue;
      }

      for (const property of checker.getPropertiesOfType(
        checker.getDeclaredTypeOfSymbol(symbol),
      )) {
        const type = checker.getNonNullableType(
          checker.getTypeOfSymbolAtLocation(property, declaration),
        );
        const branches = type.isUnion() ? type.types : [type];

        members.add(property.getName());

        // ⚑ A field that takes a value OR a callback — `Options.defaultRoute` —
        // is not a method: the application may fill it with data.
        if (
          (property.flags & ts.SymbolFlags.Optional) === 0 &&
          branches.every((b) => b.getCallSignatures().length > 0)
        ) {
          required.add(property.getName());
        }
      }
    }

    const sorted = (s: Set<string>): string[] =>
      [...s].toSorted((a, b) => a.localeCompare(b));

    return { members: sorted(members), required: sorted(required) };
  }

  function checkerShapes(): {
    shapes: Set<string>;
    inline: Record<string, string[]>;
    accepts: Record<string, string[]>;
    /** Shape name → the files that declare the published symbol of that name. */
    published: Map<string, string[]>;
    /** Every bag and every handed-in contract, as the checker sees it. */
    kinds: Record<string, Members>;
  } {
    const inline: Record<string, string[]> = {};
    const accepts: Record<string, string[]> = {};
    const entries: string[] = [];

    for (const relative of globSync("packages/*/package.json", { cwd: ROOT })) {
      const directory = path.dirname(path.join(ROOT, relative));
      const manifest = JSON.parse(
        readFileSync(path.join(ROOT, relative), "utf8"),
      ) as { exports?: Record<string, Record<string, unknown>> };

      for (const conditions of Object.values(manifest.exports ?? {})) {
        const entry = sourceEntryOf(conditions, directory);

        if (entry !== undefined) {
          entries.push(path.join(directory, entry));
        }
      }
    }

    const config = ts.readConfigFile(
      path.join(ROOT, "tsconfig.json"),
      ts.sys.readFile,
    );
    const parsed = ts.parseJsonConfigFileContent(config.config, ts.sys, ROOT);
    const shapeNames = [
      ...CORE_BAGS,
      ...Object.keys(WHY_NOT).filter((n) =>
        WHY_NOT[n].startsWith("handed-in contract"),
      ),
    ];
    const program = ts.createProgram(
      [...entries, ...shapeNames.flatMap((name) => TREE.get(name) ?? [])],
      { ...parsed.options, noEmit: true, skipLibCheck: true },
    );
    const checker = program.getTypeChecker();
    const out = new Set<string>();
    const publishedDeclarations = new Map<string, Set<ShapeDeclaration>>();

    for (const entry of entries) {
      const sf = program.getSourceFile(entry);
      const moduleSymbol = sf && checker.getSymbolAtLocation(sf);

      if (!moduleSymbol) {
        continue;
      }

      for (const exported of checker.getExportsOfModule(moduleSymbol)) {
        noteExport(checker, exported, out, inline);
        noteAccepted(checker, exported, accepts);
        notePublished(checker, exported, publishedDeclarations);
      }
    }

    const published = new Map(
      [...publishedDeclarations].map(
        ([name, declarations]): [string, string[]] => [
          name,
          [
            ...new Set(
              [...declarations].map((d) => d.getSourceFile().fileName),
            ),
          ].toSorted((a, b) => a.localeCompare(b)),
        ],
      ),
    );

    return {
      shapes: out,
      inline,
      accepts,
      published,
      kinds: shapeKinds(program, shapeNames, publishedDeclarations),
    };
  }

  /** The interfaces and aliases an export names, merged-in members aside. */
  function notePublished(
    checker: ts.TypeChecker,
    exported: ts.Symbol,
    held: Map<string, Set<ShapeDeclaration>>,
  ): void {
    const symbol =
      exported.flags & ts.SymbolFlags.Alias
        ? checker.getAliasedSymbol(exported)
        : exported;

    for (const declaration of symbol.declarations ?? []) {
      if (
        (ts.isInterfaceDeclaration(declaration) ||
          ts.isTypeAliasDeclaration(declaration)) &&
        !inAugmentation(declaration)
      ) {
        held.set(
          declaration.name.text,
          (held.get(declaration.name.text) ?? new Set()).add(declaration),
        );
      }
    }
  }

  /** Every bag and every handed-in contract, as the checker sees it. */
  function shapeKinds(
    program: ts.Program,
    names: readonly string[],
    published: Map<string, Set<ShapeDeclaration>>,
  ): Record<string, Members> {
    // An unpublished shape — `shared/dom-utils`' options — is read from the
    // files of the tree that declare it, which are roots of the program.
    const treeDeclarations = (name: string): ShapeDeclaration[] =>
      (TREE.get(name) ?? []).flatMap(
        (file) =>
          program
            .getSourceFile(file)
            ?.statements.filter(
              (st): st is ShapeDeclaration =>
                (ts.isInterfaceDeclaration(st) ||
                  ts.isTypeAliasDeclaration(st)) &&
                st.name.text === name,
            ) ?? [],
      );

    const kinds: Record<string, Members> = {};

    for (const name of names) {
      const declarations = [...(published.get(name) ?? treeDeclarations(name))];

      // ⚠ Anti-vacuum: a shape the checker cannot find would read as one with
      // no required method — a bag by default.
      if (declarations.length === 0) {
        throw new Error(`no declaration found for ${name}`);
      }

      kinds[name] = membersOfShape(program.getTypeChecker(), declarations);
    }

    return kinds;
  }

  /**
   * Every object shape and plugin factory the MANIFESTS publish.
   *
   * ⚑ The scope is the manifests, not a list of directories. Widening a
   * hand-written list of places to look is the same defect one level up, and it
   * failed twice: the plugins' types were outside it, then the adapters' and
   * `shared/` were. What a package publishes is derivable, so a new package, a
   * new subpath or a new adapter enters this set without anyone remembering.
   *
   * ⚠ And REACHABLE is the right filter, not exported: `reachability` measures
   * that a symbol exported from a file no manifest names is a site, not a door,
   * and enumerating every exported interface in the tree would put a hundred
   * internal shapes in front of the classifier for nothing.
   */
  function declaredSymbols(): Set<string> {
    const published = publishedNames();
    // A copy: `compiled` is shared by every cell, and this adds to the set.
    const out = new Set(compiled.shapes);

    for (const name of published) {
      if (/^[a-z][A-Za-z]*(?:PluginFactory|Plugin)$/.test(name)) {
        out.add(name);
      }
    }

    return out;
  }

  it("every symbol that could hold doors is accounted for", () => {
    const declared = declaredSymbols();

    // ⚠ Anti-vacuum: a walk that found nothing would leave this set empty and
    // every symbol trivially accounted for.
    expect(declared.size).toBeGreaterThan(60);

    const accounted = new Set([
      ...CORE_BAGS,
      // The inline bags are doors and already have a bucket each; the labels
      // are where their keys live.
      ...Object.keys(buckets)
        .filter((label) => label.startsWith("inline bag: "))
        .map((label) => label.slice("inline bag: ".length)),
      ...Object.keys(FACTORIES),
      ...Object.keys(WHY_NOT),
    ]);

    expect(
      [...declared]
        .filter((n) => !accounted.has(n))
        .toSorted((a, b) => a.localeCompare(b)),
    ).toStrictEqual([]);

    // The reverse: a classification for a symbol that no longer exists is a
    // dead entry, and it would keep a real omission looking accounted for.
    expect(
      Object.keys(WHY_NOT)
        .filter((n) => !declared.has(n))
        .toSorted((a, b) => a.localeCompare(b)),
    ).toStrictEqual([]);
  });

  /**
   * Why a name classified as NOT a door is still not one, even though some
   * published signature accepts it.
   *
   * ⚑ Five shapes are safe and nothing else is. A CALLBACK the application
   * implements takes its argument FROM core, so accepting it proves nothing. A
   * ROUND-TRIP hands back an object core minted. A HANDED-IN CONTRACT is
   * accepted at a parameter slot that is itself already counted. And one door
   * is excluded by a decision recorded above. And a SECOND NAME for a bag
   * already counted adds no field. Anything else is a bag the application
   * fills, and the verdict on it is wrong.
   *
   * ⚠ `RouterSource` is absent on purpose: no published signature may take one.
   * `@real-router/sources` is the adapter authors' package, and an application
   * that could hand a source back would have to import it (#2590).
   */
  const ACCEPTED_ANYWAY: Record<string, string> = {
    LeaveState: "callback — `LeaveFn` is written by the application",
    RouteEnterContext: "callback — `RouteEnterHandler`",
    RouteExitContext: "callback — `RouteExitHandler`",
    SsrLoaderContext: "callback — `DataLoaderFn` / `RscLoaderFn`",
    SubscribeState: "callback — `SubscribeFn`",
    TreeChangedEvent: "callback — the handler `subscribeChanges` takes",
    State: "round-trip — handed back to `serializeRouterState`",
    HttpStatusSink: "round-trip — `createHttpStatusSink()` mints it",
    Router: "round-trip — the instance core built, handed back",
    RouteTree: "round-trip — the tree core built",
    RouterLogger:
      "round-trip — `PluginApi.logger`, handed to `reportUnawaited`",
    InterceptableMethodMap: "callback — `InterceptorFn`",
    CheckPositionMap: "callback — `CheckFn`",
    DiagnosticEventMap: "callback — a diagnostic handler",
    ParamsSearch: "callback — a route's `encodeParams`",
    UrlChannels: "callback — a route's `decodeParams`",
    PreloadTarget: "callback — `PreloadFn`",
    RouterError: "callback — `onError`, `fallback`, `Plugin.onTransitionError`",
    StandardSchemaV1Issue: "callback — `SearchSchemaPluginOptions.onError`",
    Browser:
      "handed-in contract — the slots `browserPluginFactory.browser` and `hashPluginFactory.browser` are counted",
    NavigationBrowser:
      "handed-in contract — the slot `navigationPluginFactory.browser` is counted",
    ExitPage:
      "handed-in contract — by an adapter alone: no published signature an application calls takes one",
    ClientRouterSetup:
      "excluded by decision — Angular builds a router rather than being handed one",
    ServerRenderContext:
      "excluded by decision — Angular builds a router rather than being handed one",
    ServerRouterSetup:
      "excluded by decision — Angular builds a router rather than being handed one",
  };

  // One parse of the tree, and the file's one program build —
  // `checkerShapes` states what it costs.
  const TREE = treeIndex();
  const compiled = checkerShapes();
  const { buckets, union, overloads, traced } = census(compiled.inline);
  const sum = Object.values(buckets).reduce((a, b) => a + b.length, 0);

  it("no verdict of NOT-a-door is refuted by a signature that accepts one", () => {
    const { accepts } = compiled;

    // Positive control: the walk found accepting signatures at all, so an empty
    // map cannot pass this cell by agreeing with everything.
    expect(Object.keys(accepts).length).toBeGreaterThan(50);

    // ⚠ EVERY verdict, not only `output`. A name called a surface, or render
    // plumbing, is just as capable of being a bag somebody fills, and checking
    // one category out of eight is the hand-kept list again.
    const refuted = Object.keys(WHY_NOT)
      .filter((name) => (accepts[name] ?? []).length > 0)
      .filter((name) => !(name in ACCEPTED_ANYWAY))
      .map((name) => `${name} ← ${(accepts[name] ?? []).join(", ")}`)
      .toSorted((a, b) => a.localeCompare(b));

    expect(refuted).toStrictEqual([]);

    // ⚠ And the reverse, for the same reason the classification ratchet has
    // one: an exemption for a name nothing accepts any more is a dead entry,
    // and it would cover a real refutation that arrives later.
    expect(
      Object.keys(ACCEPTED_ANYWAY)
        .filter((name) => (accepts[name] ?? []).length === 0)
        .toSorted((a, b) => a.localeCompare(b)),
    ).toStrictEqual([]);
  });

  it("counting the provider from one adapter loses nothing", () => {
    // ⚑ The total traces React's provider alone, and that is only sound if no
    // sibling declares a prop React lacks. Two siblings declare
    // theirs as an interface and are checked here against React's set.
    //
    // ⚠ Vue's is a `defineComponent` props literal and Svelte's is a `$props()`
    // annotation inside markup; both need a shape-specific reader that
    // `door-census/application` already owns and pins per adapter. Re-deriving
    // them here would be a second observer of a set with one owner, so this
    // cell names the limit instead of hiding it. Angular's `provideClientRouter`
    // is a DIFFERENT door and stays out by decision — it takes `plugins` and
    // `deps` and builds a router rather than being handed one.
    const react = new Set(
      fieldsOf(
        [path.join(ROOT, "packages/react/src/RouterProvider.tsx")],
        "RouteProviderProps",
      ),
    );

    expect(react.size).toBeGreaterThan(4);

    const beyond: Record<string, string[]> = {};

    for (const adapter of ["preact", "solid"]) {
      const declared = fieldsOf(
        [path.join(ROOT, `packages/${adapter}/src/RouterProvider.tsx`)],
        "RouteProviderProps",
      );

      expect(declared.length, `${adapter} declares a provider`).toBeGreaterThan(
        3,
      );

      const outside = declared.filter((f) => !react.has(f));

      if (outside.length > 0) {
        beyond[adapter] = outside.toSorted((a, b) => a.localeCompare(b));
      }
    }

    expect(beyond).toStrictEqual({});
  });

  it("a fixed constant on a surface is no door", () => {
    // ⚑ The router's brand and the name of its build take no value and hand
    // out one primitive to every reader; the census reads them off the live
    // object and leaves them out.
    expect(constants).toStrictEqual([
      "Router.Symbol(real-router.router)",
      "Router.Symbol(real-router.build)",
    ]);

    // Controls, one per term of the rule.
    const probe = Object.defineProperties(
      {},
      {
        fixed: { value: true, writable: false },
        method: { value: () => true, writable: false },
        object: { value: {}, writable: false },
        open: { value: true, writable: true },
      },
    );

    expect(
      Reflect.ownKeys(probe).filter((key) => isConstant(probe, key)),
    ).toStrictEqual(["fixed"]);
  });

  it("every interface a plugin augments is counted or classified", () => {
    // ⚑ A bag's merged fields are `plugin augmentations`; a surface's merged
    // methods get a bucket of their own; anything else carries a verdict, so
    // a plugin that starts augmenting a new interface reds here.
    expect(
      Object.fromEntries(
        Object.keys(AUGMENTED).map((target) => [
          target,
          CORE_BAGS.has(target) ? "bag" : (WHY_NOT[target] ?? "unclassified"),
        ]),
      ),
    ).toStrictEqual({
      NavigationOptions: "bag",
      Route: "bag",
      RouteConfigUpdate: "bag",
      Router: "surface",
      StateContext: "open-record",
    });

    // `browser-plugin`, `hash-plugin` and `navigation-plugin` redeclare
    // `start` with an optional path: an overload of core's own member.
    expect(overloads).toStrictEqual(["Router.start"]);
  });

  it("a shape with a required method is a contract, and one without is a bag", () => {
    // ⚑ A required method — a member not marked optional whose type is a
    // function — makes a shape a contract the application implements whole,
    // and its one door is the slot that takes it. A shape whose methods are
    // all optional is filled member by member, and each member is a door.
    const misfiled = Object.entries(compiled.kinds)
      .filter(
        ([name, { required }]) => CORE_BAGS.has(name) === required.length > 0,
      )
      .map(([name, { required }]) => `${name}: ${required.join(", ")}`)
      .toSorted((a, b) => a.localeCompare(b));

    expect(misfiled).toStrictEqual([]);

    // Positive controls, one per side of the rule: `Plugin`'s methods are all
    // optional, and `Options.defaultRoute` takes a value or a callback.
    expect(compiled.kinds.Plugin.members.length).toBeGreaterThan(5);
    expect(compiled.kinds.Plugin.required).toStrictEqual([]);
    expect(compiled.kinds.Options.members).toContain("defaultRoute");
    expect(compiled.kinds.Options.required).toStrictEqual([]);
  });

  it("each contract's members, inherited ones included", () => {
    // ⚑ A member added to a contract moves no count, and an optional one breaks
    // no implementation, so the list is pinned: a change fails here until it is
    // made on purpose. Eight of `Browser`'s nine are declared on
    // `HistoryBrowser`, which it extends.
    expect(
      Object.fromEntries(
        Object.entries(compiled.kinds)
          .filter(([name]) => !CORE_BAGS.has(name))
          .map(([name, { members }]) => [name, members]),
      ),
    ).toStrictEqual({
      Browser: [
        "addHashChangeListener",
        "addPopstateListener",
        "getHash",
        "getLocation",
        "getState",
        "go",
        "pushState",
        "replaceEntryState",
        "replaceState",
      ],
      ExitPage: ["keeps", "shown"],
      NavigationBrowser: [
        "addNavigateListener",
        "currentEntry",
        "entries",
        "getActivationType",
        "getHash",
        "getLocation",
        "navigate",
        "replaceState",
        "traverseTo",
        "updateCurrentEntry",
      ],
    });
  });

  it("each component's props, by where the trace takes them", () => {
    // ⚑ A door reaches a router call or a decision about one, in any
    // implementation; render plumbing reaches only the renderer; a site would
    // reach core only as an untouched argument of a router method, and its
    // crossing is that method's. `door-census/application` pins the `Link`
    // trace per adapter.
    expect(traced).toStrictEqual({
      // The colours and the inversion pick what Ink renders; `id` and
      // `autoFocus` go to Ink's focus manager; `onSelect` is called and the
      // navigation goes ahead whatever it does.
      InkLink: {
        door: [
          "activeStrict",
          "ignoreQueryParams",
          "routeName",
          "routeOptions",
          "routeParams",
          "routeSearch",
        ],
        plumbing: [
          "activeColor",
          "activeInverse",
          "autoFocus",
          "children",
          "color",
          "focusColor",
          "focusInverse",
          "id",
          "inverse",
          "onSelect",
        ],
        site: [],
      },
      InkRouterProvider: { door: ["router"], plumbing: ["children"], site: [] },
      // The click handler and `target` decide whether the router navigates;
      // the class names feed `buildActiveClassName`, which only renders.
      Link: {
        door: [
          "activeStrict",
          "hash",
          "ignoreQueryParams",
          "onClick",
          "routeName",
          "routeOptions",
          "routeParams",
          "routeSearch",
          "target",
          "to",
        ],
        plumbing: ["activeClassName", "children", "class", "className"],
        site: [],
      },
      // `nodeName` reaches `router.shouldUpdateNode` through `useRouteNode`;
      // Vue hands `keepAlive` to its `KeepAlive`.
      RouteView: {
        door: ["nodeName"],
        plumbing: ["children", "keepAlive"],
        site: [],
      },
      RouterProvider: {
        door: [
          "announceNavigation",
          "router",
          "scrollRestoration",
          "scrollSpy",
          "viewTransitions",
        ],
        plumbing: ["children"],
        site: [],
      },
    });
  });

  it("every bucket reaches its source — anti-vacuum", () => {
    // ⚠ A derivation that matched nothing would leave a bucket empty and the
    // total merely smaller, which reads like a door being removed rather than
    // like a scan that broke.
    expect(
      Object.entries(buckets)
        .filter(([, names]) => names.length === 0)
        .map(([label]) => label),
    ).toStrictEqual([]);

    expect(Object.keys(buckets)).toHaveLength(48);
  });

  it("no door is counted twice — the sum is a union", () => {
    // ⚑ This is what makes a total legitimate at all. Qualifying every name by
    // its owner is the mechanism; this is the check that the mechanism held.
    expect(union.size).toBe(sum);
  });

  it("the count, by bucket", () => {
    expect(
      Object.fromEntries(
        Object.entries(buckets).map(([label, names]) => [label, names.length]),
      ),
    ).toStrictEqual({
      "Router facade": 18,
      "bag: ActiveRouteSourceOptions": 3,
      "bag: BrowserPluginOptions": 2,
      "bag: HashPluginOptions": 3,
      "bag: HydrateRouterOptions": 1,
      "bag: InjectDeferredScriptsOptions": 3,
      "bag: LimitsConfig": 5,
      "bag: LinkAttachmentParams": 3,
      "bag: LinkDirectiveValue": 3,
      "bag: LoggerConfig": 3,
      "bag: LoggerPluginConfig": 5,
      "bag: MemoryPluginOptions": 1,
      "bag: NavigationOptions": 7,
      "bag: NavigationPluginOptions": 2,
      "bag: NavigationTarget": 3,
      "bag: ObservableOptions": 2,
      "bag: Observer": 3,
      "bag: Options": 12,
      "bag: Plugin": 8,
      "bag: PreloadPluginOptions": 2,
      "bag: QueryParamsOptions": 4,
      "bag: RealRouterOptions": 3,
      "bag: RequestLike": 1,
      "bag: Route": 10,
      "bag: RouteAnnouncerOptions": 2,
      "bag: RouteConfigUpdate": 7,
      "bag: RscActionResult": 2,
      "bag: ScrollRestorationOptions": 5,
      "bag: ScrollSpyOptions": 3,
      "bag: SearchSchemaPluginOptions": 3,
      "bag: SerializeRouterStateOptions": 2,
      "bag: SerializeStateOptions": 1,
      "bag: StaticPathEntry": 2,
      "bag: UseRouteEnterOptions": 1,
      "bag: UseRouteExitOptions": 1,
      "inline bag: defer(options)": 2,
      "inline bag: injectIsActiveRoute(options)": 3,
      "inline bag: state$(options)": 1,
      "inline bag: withTimeout(options)": 1,
      "plugin augmentations": 15,
      "plugin factory params": 14,
      "plugin augmentations: Router": 21,
      "props: InkLink": 6,
      "props: InkRouterProvider": 1,
      "props: Link": 10,
      "props: RouteView": 1,
      "props: RouterProvider": 5,
      "surface members": 52,
    });
  });

  it("the total", () => {
    // ⚠ The bucket table above is what a reader diffs; this line exists so the
    // headline is a test rather than a sentence somebody wrote down once.
    expect(union.size).toBe(268);
  });
});
