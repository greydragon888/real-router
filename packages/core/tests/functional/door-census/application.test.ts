import { globSync, readFileSync } from "node:fs";
import path from "node:path";

import * as ts from "typescript";
import { describe, expect, it } from "vitest";

import { byReach, COMPONENTS, traceProps } from "./helpers";

import type { Reach } from "./helpers";

/**
 * The doors an application reaches that are NOT on core (#2303).
 *
 * ⚑ The four sibling censuses stop at core's package boundary: they walk core's
 * handed-out surfaces, core's manifest, core's consumers and the seven core
 * call sites that take a config bag. An application spends most of its contact
 * with this router somewhere else — installing a plugin and writing a `<Link>`
 * — and that contact has no row anywhere until this file.
 *
 * ⚠ **A plugin's options and a component's props are both "config", and they
 * are derived differently on purpose.** A factory's bag is an ARGUMENT, so its
 * fields could be read off call sites the way `door-census/core-config`
 * reads core's; measured, that yields test fixtures — `foo`, `unknownKey`,
 * `__proto__` from the tests that prove unknown keys are refused. A prop is
 * checked by the compiler against a declaration, so for both the DECLARATION is
 * the honest source and the call sites serve as the anti-vacuum.
 */
describe("application-door census (#2303)", () => {
  const ROOT = path.resolve(__dirname, "../../../../..");

  const byName = (a: string, b: string): number => a.localeCompare(b);

  const parse = (file: string, text: string): ts.SourceFile =>
    ts.createSourceFile(
      file,
      text,
      ts.ScriptTarget.Latest,
      true,
      file.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
    );

  const read = (relative: string): string =>
    readFileSync(path.join(ROOT, relative), "utf8");

  /**
   * Factory → the package that ships it, and the file it is declared in.
   *
   * ⚠ Only the LOCATION is written here. What each one accepts is read off its
   * signature below, so a factory that grows an options bag moves the derived
   * table rather than passing because this one still describes the old shape.
   */
  const FACTORY_DOORS: Record<
    string,
    { readonly package: string; readonly file: string }
  > = {
    browserPluginFactory: { package: "browser-plugin", file: "factory" },
    hashPluginFactory: { package: "hash-plugin", file: "factory" },
    lifecyclePluginFactory: { package: "lifecycle-plugin", file: "factory" },
    loggerPluginFactory: { package: "logger-plugin", file: "factory" },
    memoryPluginFactory: { package: "memory-plugin", file: "factory" },
    navigationPluginFactory: { package: "navigation-plugin", file: "factory" },
    persistentParamsPluginFactory: {
      package: "persistent-params-plugin",
      file: "factory",
    },
    preloadPluginFactory: { package: "preload-plugin", file: "factory" },
    rscServerPluginFactory: { package: "rsc-server-plugin", file: "factory" },
    ssrDataPluginFactory: { package: "ssr-data-plugin", file: "factory" },
    validationPlugin: {
      package: "validation-plugin",
      file: "validationPlugin",
    },
  };

  /** `name: Type` for every parameter a factory declares, from its source. */
  function parametersOf(factory: string): string[] {
    const { package: name, file } = FACTORY_DOORS[factory];
    const relative = `packages/${name}/src/${file}.ts`;
    const sf = parse(relative, read(relative));

    for (const st of sf.statements) {
      if (ts.isFunctionDeclaration(st) && st.name?.text === factory) {
        return st.parameters.map(
          (p) =>
            `${p.name.getText(sf)}: ${p.type === undefined ? "?" : p.type.getText(sf)}`,
        );
      }
    }

    // ⚠ Anti-vacuum: a renamed factory would otherwise report "no parameters",
    // which reads exactly like a door that takes nothing.
    throw new Error(`${factory} is not declared in ${relative}`);
  }

  const SIGNATURES: Record<string, string[]> = Object.fromEntries(
    Object.keys(FACTORY_DOORS).map((f) => [f, parametersOf(f)]),
  );

  /** The interface behind `Partial<X>` / `X = {}`, when the package declares one. */
  function optionsInterfaceOf(factory: string): string | null {
    const first = SIGNATURES[factory][0];

    if (first === undefined) {
      return null;
    }

    const type = first.slice(first.indexOf(":") + 1).trim();
    const base = /^(?:Partial<)?(\w+)>?$/.exec(type)?.[1];

    if (base === undefined) {
      return null;
    }

    return declaredFields(FACTORY_DOORS[factory].package, base).length > 0
      ? base
      : null;
  }

  /** Fields an interface declares lexically in one package's `types.ts`. */
  function declaredFields(packageName: string, typeName: string): string[] {
    for (const st of parse(
      `${packageName}/types.ts`,
      read(`packages/${packageName}/src/types.ts`),
    ).statements) {
      if (ts.isInterfaceDeclaration(st) && st.name.text === typeName) {
        return st.members
          .filter((m) => m.name !== undefined && ts.isIdentifier(m.name))
          .map((m) => (m.name as ts.Identifier).text)
          .toSorted(byName);
      }
    }

    return [];
  }

  /** How often each factory is CALLED, anywhere outside its own package. */
  function callSites(): Record<string, number> {
    const counts: Record<string, number> = Object.fromEntries(
      Object.keys(FACTORY_DOORS).map((name) => [name, 0]),
    );

    const files = [
      ...globSync("packages/*/tests/**/*.{ts,tsx}", { cwd: ROOT }),
      ...globSync("examples/**/src/**/*.{ts,tsx}", { cwd: ROOT }),
    ];

    for (const relative of files) {
      const text = read(relative);

      if (Object.keys(counts).every((name) => !text.includes(name))) {
        continue;
      }

      const walk = (node: ts.Node): void => {
        if (ts.isCallExpression(node) && ts.isIdentifier(node.expression)) {
          const name = node.expression.text;

          if (Object.hasOwn(counts, name)) {
            counts[name] += 1;
          }
        }

        ts.forEachChild(node, walk);
      };

      walk(parse(relative, text));
    }

    return counts;
  }

  const CALLS = callSites();

  it("every factory door is reached by the scan — anti-vacuum", () => {
    // ⚠ The table above is written by hand, so this cell is what keeps it
    // honest: a name nothing calls is a name that no longer exists, and a
    // walk that matched nothing would leave every count at zero.
    expect(
      Object.entries(CALLS)
        .filter(([, n]) => n === 0)
        .map(([name]) => name),
    ).toStrictEqual([]);

    let total = 0;

    for (const n of Object.values(CALLS)) {
      total += n;
    }

    expect(total).toBeGreaterThan(200);
  });

  it("every parameter every factory accepts, read off its signature", () => {
    expect(SIGNATURES).toStrictEqual({
      browserPluginFactory: [
        "opts: Partial<BrowserPluginOptions>",
        "browser: Browser",
      ],
      hashPluginFactory: [
        "opts: Partial<HashPluginOptions>",
        "browser: Browser",
      ],
      // Takes nothing — the one factory with no configuration door at all.
      lifecyclePluginFactory: [],
      loggerPluginFactory: ["options: Partial<LoggerPluginConfig>"],
      memoryPluginFactory: ["options: MemoryPluginOptions"],
      navigationPluginFactory: [
        "opts: Partial<NavigationPluginOptions>",
        "browser: NavigationBrowser",
      ],
      // ⚑ A LIST of param names or a map of defaults, and for the two loader
      // maps a key per ROUTE: application data in the key position, so these
      // three carry no field set for the cell below to pin.
      persistentParamsPluginFactory: ["params: PersistentParamsConfig"],
      preloadPluginFactory: ["opts: Partial<PreloadPluginOptions>"],
      rscServerPluginFactory: ["loaders: RscLoaderFactoryMap<Dependencies>"],
      ssrDataPluginFactory: ["loaders: DataLoaderFactoryMap<Dependencies>"],
      // Installed rather than configured — it reads the router, not a bag.
      validationPlugin: [],
    });
  });

  it("the fixed-field option bags, as each plugin declares them", () => {
    const bags: Record<string, string[]> = {};

    for (const factory of Object.keys(FACTORY_DOORS)) {
      const options = optionsInterfaceOf(factory);

      if (options !== null) {
        bags[factory] = declaredFields(FACTORY_DOORS[factory].package, options);
      }
    }

    // ⚠ Membership derived from the signature, not from a list beside it: a
    // factory that grows an options interface appears here on its own.
    expect(bags).toStrictEqual({
      browserPluginFactory: ["base", "forceDeactivate"],
      hashPluginFactory: ["base", "forceDeactivate", "hashPrefix"],
      loggerPluginFactory: [
        "context",
        "level",
        "showParamsDiff",
        "showTiming",
        "usePerformanceMarks",
      ],
      memoryPluginFactory: ["maxHistoryLength"],
      navigationPluginFactory: ["base", "forceDeactivate"],
      preloadPluginFactory: ["delay", "networkAware"],
    });
  });

  it("three factories take a SECOND door, and it is not a config bag", () => {
    const handedIn: Record<string, string> = {};

    for (const [factory, parameters] of Object.entries(SIGNATURES)) {
      const second = parameters[1];

      if (second !== undefined) {
        handedIn[factory] = second.slice(second.indexOf(":") + 1).trim();
      }
    }

    // ⚑ The application may hand over the platform adapter the plugin drives —
    // an object it IMPLEMENTS rather than fills, so it belongs to the handed-in
    // class rather than the configured one. Three of the eleven factories, not
    // one: the second parameter is easy to read as a quirk of whichever plugin
    // you happen to open.
    expect(handedIn).toStrictEqual({
      browserPluginFactory: "Browser",
      hashPluginFactory: "Browser",
      navigationPluginFactory: "NavigationBrowser",
    });
  });

  /** Prop names a component declares, and the types the walk cannot open. */
  interface Surface {
    props: string[];
    opaque: string[];
  }

  function linkSurface(adapter: string): Surface {
    const file = `packages/${adapter}/src/types.ts`;
    const sf = parse(file, read(file));
    const declarations = new Map<
      string,
      ts.InterfaceDeclaration | ts.TypeAliasDeclaration
    >();

    for (const st of sf.statements) {
      if (ts.isInterfaceDeclaration(st) || ts.isTypeAliasDeclaration(st)) {
        declarations.set(st.name.text, st);
      }
    }

    const props = new Set<string>();
    const opaque = new Set<string>();
    const seen = new Set<string>();
    // Type PARAMETERS are not props — without this the generic `P` reads as a
    // member of every adapter's surface.
    const parameters = new Set<string>();

    for (const st of declarations.values()) {
      for (const p of st.typeParameters ?? []) {
        parameters.add(p.name.text);
      }
    }

    const collect = (members: ts.NodeArray<ts.TypeElement>): void => {
      for (const m of members) {
        if (m.name !== undefined && ts.isIdentifier(m.name)) {
          props.add(m.name.text);
        }
      }
    };

    const fromType = (node: ts.Node): void => {
      if (ts.isTypeLiteralNode(node)) {
        collect(node.members);
      }

      if (ts.isTypeReferenceNode(node) && ts.isIdentifier(node.typeName)) {
        expand(node.typeName.text);
      }

      ts.forEachChild(node, fromType);
    };

    function expand(name: string): void {
      if (seen.has(name) || parameters.has(name)) {
        return;
      }

      seen.add(name);

      const st = declarations.get(name);

      // ⚠ Not an error: a name declared elsewhere is the HOST element's
      // attribute surface, which the component spreads into. It is recorded
      // rather than skipped, because "the walk stopped here" and "there is
      // nothing here" must not look the same.
      if (st === undefined) {
        opaque.add(name);

        return;
      }

      if (ts.isInterfaceDeclaration(st)) {
        collect(st.members);

        for (const h of st.heritageClauses ?? []) {
          for (const t of h.types) {
            fromType(t);
          }
        }

        return;
      }

      fromType(st.type);
    }

    expand("LinkProps");

    return {
      props: [...props].toSorted(byName),
      opaque: [...opaque].toSorted(byName),
    };
  }

  /** `<script lang="ts">…</script>` — a `.svelte` file is not TypeScript. */
  function scriptBlockOf(relative: string): string {
    const source = read(relative);
    const open = source.indexOf(">", source.indexOf("<script"));
    const close = source.indexOf("</script>");

    // ⚠ Anti-vacuum: a component whose script moved would otherwise parse as an
    // empty program and report a door with no props.
    if (open === -1 || close === -1 || close <= open) {
      throw new Error(`${relative} has no <script> block`);
    }

    return source.slice(open + 1, close);
  }

  /** Members of the first `interface <name>` found in a file. */
  function interfaceMembers(relative: string, name: string): string[] {
    const sf = parse(relative, read(relative));

    for (const st of sf.statements) {
      if (ts.isInterfaceDeclaration(st) && st.name.text === name) {
        return st.members
          .filter((m) => m.name !== undefined && ts.isIdentifier(m.name))
          .map((m) => (m.name as ts.Identifier).text)
          .toSorted(byName);
      }
    }

    return [];
  }

  /**
   * Members of the first `interface <name>` in a file and of each interface it
   * extends, each base read from the file `bases` names for it. A base `bases`
   * does not name throws: its members would leave the door unseen.
   */
  function interfaceMembersWithBases(
    relative: string,
    name: string,
    bases: Readonly<Record<string, string>>,
  ): string[] {
    const sf = parse(relative, read(relative));
    const declaration = sf.statements.find(
      (st): st is ts.InterfaceDeclaration =>
        ts.isInterfaceDeclaration(st) && st.name.text === name,
    );
    const inherited = (declaration?.heritageClauses ?? []).flatMap((clause) =>
      clause.types.map((type) => type.expression.getText(sf)),
    );

    return [
      ...interfaceMembers(relative, name),
      ...inherited.flatMap((base) => {
        const file = bases[base];

        if (file === undefined) {
          throw new Error(
            `${relative}: ${name} extends ${base}, and no file is named for it`,
          );
        }

        return interfaceMembers(file, base);
      }),
    ].toSorted(byName);
  }

  /** Keys of the `props:` object literal a Vue `defineComponent` declares. */
  function vueProps(relative: string): string[] {
    const sf = parse(relative, read(relative));
    const names: string[] = [];

    const walk = (node: ts.Node): void => {
      if (
        ts.isPropertyAssignment(node) &&
        ts.isIdentifier(node.name) &&
        node.name.text === "props" &&
        ts.isObjectLiteralExpression(node.initializer)
      ) {
        for (const p of node.initializer.properties) {
          if (p.name !== undefined && ts.isIdentifier(p.name)) {
            names.push(p.name.text);
          }
        }
      }

      ts.forEachChild(node, walk);
    };

    walk(sf);

    return names.toSorted(byName);
  }

  /** The type literal annotating a `= $props()` destructuring in Svelte. */
  function svelteProps(relative: string): string[] {
    const sf = parse(
      `${relative}.ts`,
      // A `.svelte` file is markup; only its script is TypeScript.
      scriptBlockOf(relative),
    );
    const names: string[] = [];

    const walk = (node: ts.Node): void => {
      if (
        ts.isVariableDeclaration(node) &&
        ts.isObjectBindingPattern(node.name) &&
        node.type !== undefined &&
        ts.isTypeLiteralNode(node.type)
      ) {
        for (const m of node.type.members) {
          if (m.name !== undefined && ts.isIdentifier(m.name)) {
            names.push(m.name.text);
          }
        }
      }

      ts.forEachChild(node, walk);
    };

    walk(sf);

    return names.toSorted(byName);
  }

  /** Angular has no props bag — the door is a directive's signal inputs. */
  function angularLinkSurface(): Surface {
    const file = "packages/angular/src/directives/RealLink.ts";
    const sf = parse(file, read(file));
    const props: string[] = [];

    const walk = (node: ts.Node): void => {
      if (
        ts.isPropertyDeclaration(node) &&
        ts.isIdentifier(node.name) &&
        node.initializer !== undefined &&
        ts.isCallExpression(node.initializer) &&
        node.initializer.expression.getText(sf).split(".", 1)[0] === "input"
      ) {
        props.push(node.name.text);
      }

      ts.forEachChild(node, walk);
    };

    walk(sf);

    return { props: props.toSorted(byName), opaque: [] };
  }

  const ADAPTERS = ["angular", "preact", "react", "solid", "svelte", "vue"];

  const LINK: Record<string, Surface> = Object.fromEntries(
    ADAPTERS.map((a) => [
      a,
      a === "angular" ? angularLinkSurface() : linkSurface(a),
    ]),
  );

  it("Link declares the same nine props in every adapter", () => {
    let shared = LINK[ADAPTERS[0]].props;

    for (const adapter of ADAPTERS.slice(1)) {
      shared = shared.filter((p) => LINK[adapter].props.includes(p));
    }

    // ⚑ Six adapters, five declaration shapes — an interface, a type alias
    // intersected with a union of two mutually exclusive forms, and a class of
    // signal inputs. The nine names below are what survives all of them. Which
    // of a Link's props are doors is the trace's verdict, below — not this
    // list's.
    expect(shared.toSorted(byName)).toStrictEqual([
      "activeClassName",
      "activeStrict",
      "hash",
      "ignoreQueryParams",
      "routeName",
      "routeOptions",
      "routeParams",
      "routeSearch",
      "to",
    ]);

    // Anti-vacuum: an empty surface would make the intersection above vacuous.
    for (const adapter of ADAPTERS) {
      expect(
        LINK[adapter].props.length,
        `${adapter} declares props`,
      ).toBeGreaterThan(8);
    }
  });

  /** The provider door, in the five shapes the six adapters declare it. */
  function providerSurface(): Record<string, string[]> {
    return {
      angular: interfaceMembersWithBases(
        "packages/angular/src/ssr/functions/provideClientRouter.ts",
        "ClientRouterSetup",
        { RealRouterOptions: "packages/angular/src/providers.ts" },
      ),
      preact: interfaceMembers(
        "packages/preact/src/RouterProvider.tsx",
        "RouteProviderProps",
      ),
      react: interfaceMembers(
        "packages/react/src/RouterProvider.tsx",
        "RouteProviderProps",
      ),
      solid: interfaceMembers(
        "packages/solid/src/RouterProvider.tsx",
        "RouteProviderProps",
      ),
      svelte: svelteProps("packages/svelte/src/RouterProvider.svelte"),
      vue: vueProps("packages/vue/src/RouterProvider.ts"),
    };
  }

  it("the provider door, in the five shapes the adapters declare it", () => {
    // ⚑ Five reading strategies for six adapters: an interface beside the
    // component (react, preact, solid), the `props:` literal of a Vue
    // `defineComponent`, the type annotation on a `$props()` destructuring
    // inside a `<script lang="ts">` block that is not TypeScript at all, and
    // an options interface for Angular, which has no component here.
    expect(providerSurface()).toStrictEqual({
      // ⚠ Angular's door is a DIFFERENT door. The other five are handed an
      // already-built `router`; Angular's `provideClientRouter` is handed
      // `plugins` and `deps` and builds one — so it is the only provider here
      // that is also a router-construction door, and the only one with no
      // announcer prop. Its bag extends `RealRouterOptions`, the options of
      // `provideRealRouter`.
      angular: [
        "baseRouter",
        "deps",
        "plugins",
        "scrollRestoration",
        "scrollSpy",
        "viewTransitions",
      ],
      preact: [
        "announceNavigation",
        "children",
        "router",
        "scrollRestoration",
        "scrollSpy",
        "viewTransitions",
      ],
      react: [
        "announceNavigation",
        "children",
        "router",
        "scrollRestoration",
        "scrollSpy",
        "viewTransitions",
      ],
      // Solid and Vue take children through the host framework, not a prop.
      solid: [
        "announceNavigation",
        "router",
        "scrollRestoration",
        "scrollSpy",
        "viewTransitions",
      ],
      svelte: [
        "announceNavigation",
        "children",
        "router",
        "scrollRestoration",
        "scrollSpy",
        "viewTransitions",
      ],
      vue: [
        "announceNavigation",
        "router",
        "scrollRestoration",
        "scrollSpy",
        "viewTransitions",
      ],
    });
  });

  it("CONTROL — a base whose file the call does not name is refused, not read as empty", () => {
    expect(() =>
      interfaceMembersWithBases(
        "packages/angular/src/ssr/functions/provideClientRouter.ts",
        "ClientRouterSetup",
        {},
      ),
    ).toThrow(
      "packages/angular/src/ssr/functions/provideClientRouter.ts: ClientRouterSetup extends RealRouterOptions, and no file is named for it",
    );
  });

  it("the option bags a provider prop carries are declared in `shared/`", () => {
    // ⚑ These three are the door/site distinction made concrete. An
    // application fills them — `scrollSpy={{ selector, rootMargin }}` — so they
    // are configuration doors; their TYPES are declared in `shared/dom-utils`,
    // which `door-census/reachability` classifies as unreachable, because no
    // manifest publishes them. The door is the PROP, and the type is a site.
    expect({
      RouteAnnouncerOptions: interfaceMembers(
        "shared/dom-utils/route-announcer.ts",
        "RouteAnnouncerOptions",
      ),
      ScrollRestorationOptions: interfaceMembers(
        "shared/dom-utils/scroll-restore.ts",
        "ScrollRestorationOptions",
      ),
      ScrollSpyOptions: interfaceMembers(
        "shared/dom-utils/scroll-spy.ts",
        "ScrollSpyOptions",
      ),
    }).toStrictEqual({
      RouteAnnouncerOptions: ["getAnnouncementText", "prefix"],
      ScrollRestorationOptions: [
        "anchorScrolling",
        "behavior",
        "mode",
        "scrollContainer",
        "storageKey",
      ],
      ScrollSpyOptions: ["rootMargin", "scrollContainer", "selector"],
    });
  });

  /** Each adapter's Link, traced: the props it names, by where each one goes. */
  const TRACE: Record<string, Record<Reach, string[]>> = Object.fromEntries(
    COMPONENTS.Link.map(([relative, seeds]) => [
      relative.split("/", 2)[1],
      byReach(traceProps(path.join(ROOT, relative), seeds)),
    ]),
  );

  it("each Link prop, traced in each adapter to the router call or the decision it reaches", () => {
    // ⚑ A door reaches a router call or a decision about one: the click
    // handler runs first and a `preventDefault()` in it stops the navigation,
    // and a `target` other than `_self` hands the click to the browser. The
    // class names reach only `buildActiveClassName`, which renders. No Link
    // calls a router method itself — every router call it makes goes through
    // a helper handed the router — so no adapter has a site.
    //
    // ⚠ Per adapter, because the six need not agree. Angular reads `target`
    // off its host anchor and Vue reads the click handler from `attrs`, so
    // neither names them as a prop.
    expect(TRACE).toStrictEqual({
      angular: {
        door: [
          "activeStrict",
          "hash",
          "ignoreQueryParams",
          "routeName",
          "routeOptions",
          "routeParams",
          "routeSearch",
          "to",
        ],
        plumbing: ["activeClassName"],
        site: [],
      },
      preact: {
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
        plumbing: ["activeClassName", "children", "className"],
        site: [],
      },
      react: {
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
        plumbing: ["activeClassName", "children", "className"],
        site: [],
      },
      solid: {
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
        plumbing: ["activeClassName", "children", "class"],
        site: [],
      },
      svelte: {
        door: [
          "activeStrict",
          "hash",
          "ignoreQueryParams",
          "onclick",
          "routeName",
          "routeOptions",
          "routeParams",
          "routeSearch",
          "target",
          "to",
        ],
        plumbing: ["activeClassName", "children", "class"],
        site: [],
      },
      vue: {
        door: [
          "activeStrict",
          "hash",
          "ignoreQueryParams",
          "routeName",
          "routeOptions",
          "routeParams",
          "routeSearch",
          "target",
          "to",
        ],
        plumbing: ["activeClassName", "class"],
        site: [],
      },
    });
  });

  it("CONTROL — the trace, on a component written for it, one prop per form", () => {
    // ⚑ Each form by which a value reaches the router has a prop of its own
    // here, and each over-reach the trace refuses has one too, so a step of
    // the trace that stops working moves exactly its row.
    const component = [
      "const C = ({ direct, defaulted = 1, viaLocal, viaField, viaAssign,",
      "             viaTuple, viaEvent, viaCast, viaLater, guard, early, cond,",
      "             viaJsx, viaHook, paint, late, scoped, hears }) => {",
      "  const router = useRouter();",
      "  const local = viaLocal;",
      "  router.navigate(direct, local);",
      "  router.navigate(defaulted);",
      "  class K { field = viaField; go() { buildHref(router, this.field); } }",
      "  let assigned;",
      "  assigned = viaAssign;",
      "  buildHref(router, assigned);",
      "  watch(() => [viaTuple], ([tuple]) => buildHref(router, tuple));",
      '  if (guard) { buildHref(router, ""); }',
      '  const handle = () => { if (early) { return; } buildHref(router, ""); };',
      "  const press = (event) => {",
      "    viaEvent(event); if (event.defaultPrevented) { return; }",
      '    buildHref(router, "");',
      "  };",
      "  const pick = (point) => {",
      "    viaCast(0, point as Event); if (point.defaultPrevented) { return; }",
      '    buildHref(router, "");',
      "  };",
      "  let later;",
      "  listen((key) => {",
      "    const isOff = () => key.defaultPrevented;",
      '    later(key); if (isOff()) { return; } buildHref(router, "");',
      "  });",
      "  later = viaLater;",
      "  const tap = (touch) => {",
      '    hears(touch); if (touch.shiftKey) { return; } buildHref(router, "");',
      "  };",
      '  const chosen = cond ? buildHref(router, "") : "";',
      "  const element = <Core router={router} value={viaJsx} />;",
      "  useRouteNode(viaHook);",
      '  const before = () => { buildHref(router, ""); if (late) { return; } };',
      "  const render = () => { if (scoped) { return 1; } return 2; };",
      '  const elsewhere = () => buildHref(router, "");',
      "  const className = buildActiveClassName(paint);",
      "};",
    ].join("\n");

    expect(
      byReach(traceProps("control.tsx", { kind: "destructure" }, component)),
    ).toStrictEqual({
      door: [
        "cond",
        "defaulted",
        "early",
        "guard",
        "viaAssign",
        "viaCast",
        "viaEvent",
        "viaField",
        "viaHook",
        "viaJsx",
        "viaLater",
        "viaLocal",
        "viaTuple",
      ],
      plumbing: ["hears", "late", "paint", "scoped"],
      site: ["direct"],
    });
  });

  it("a prop a Link declares and never names goes to the host untouched", () => {
    const untraced = Object.fromEntries(
      ADAPTERS.map((a) => {
        const named = new Set(Object.values(TRACE[a]).flat());

        return [a, LINK[a].props.filter((p) => !named.has(p))];
      }),
    );

    // ⚑ React declares `onMouseOver` and spreads it onto the anchor.
    expect(untraced).toStrictEqual({
      angular: [],
      preact: [],
      react: ["onMouseOver"],
      solid: [],
      svelte: [],
      vue: [],
    });

    // ⚠ And where the declaration walk stopped: each name is the host
    // element's attribute surface, which the component spreads into.
    expect(
      Object.fromEntries(ADAPTERS.map((a) => [a, LINK[a].opaque])),
    ).toStrictEqual({
      angular: [],
      preact: ["HTMLAnchorElement", "HTMLAttributes"],
      react: ["HTMLAnchorElement"],
      solid: ["HTMLAnchorElement"],
      svelte: [],
      vue: [],
    });
  });
});
