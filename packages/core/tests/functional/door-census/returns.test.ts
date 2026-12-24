import { globSync, readFileSync } from "node:fs";
import path from "node:path";

import * as ts from "typescript";
import { describe, expect, it } from "vitest";

/**
 * The doors that run the other way: functions the APPLICATION supplies and core
 * CALLS, and what core takes back from them (#2303).
 *
 * ⚑ The five sibling censuses all ask what an application HANDS IN — a member,
 * a subpath, a config field, a prop. A callback reverses that: the application
 * hands over code, core runs it, and the RETURN enters core. Nothing else here
 * has a row for a return value.
 *
 * ⚠ **This is the door `packages/core/CLAUDE.md` calls the one that bites.**
 * Supported-input-shapes says of a class instance that the rule "applies to what
 * a route's codecs RETURN, the one source that reaches the matcher without
 * passing through the normaliser". The cells below name that source.
 */
describe("return-door census (#2303)", () => {
  const SRC = path.resolve(__dirname, "../../../src");

  const byName = (a: string, b: string): number => a.localeCompare(b);

  const parse = (file: string): ts.SourceFile =>
    ts.createSourceFile(
      file,
      readFileSync(file, "utf8"),
      ts.ScriptTarget.Latest,
      true,
      ts.ScriptKind.TS,
    );

  const flat = (node: ts.Node, sf: ts.SourceFile): string =>
    node.getText(sf).replaceAll(/\s+/g, " ");

  /**
   * Interfaces core HANDS OUT. A function-typed member of one of these is
   * core's own, so it belongs to `door-census/surface` rather than
   * here — the two censuses partition the function types between them.
   */
  const HANDED_OUT = new Set([
    "ContextNamespaceClaim",
    "DependenciesApi",
    "InterceptableMethodMap",
    "LifecycleApi",
    "Navigator",
    "PathReading",
    "PluginApi",
    "Router",
    "RouterError",
    "RouterInternals",
    "RouterLogger",
    "RoutesApi",
  ]);

  const TYPE_FILES = globSync(`${SRC}/types/*.ts`).toSorted(byName);

  /** Every exported `type X = (…) => R` in the type barrel, by declared return. */
  function aliases(): Record<string, string> {
    const out: Record<string, string> = {};

    for (const file of TYPE_FILES) {
      const sf = parse(file);

      for (const st of sf.statements) {
        if (
          ts.isTypeAliasDeclaration(st) &&
          ts.isFunctionTypeNode(st.type) &&
          st.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword)
        ) {
          out[st.name.text] = flat(st.type.type, sf);
        }
      }
    }

    return out;
  }

  const ALIASES = aliases();

  interface Field {
    readonly owner: string;
    readonly name: string;
    readonly type: ts.TypeNode;
    readonly sf: ts.SourceFile;
  }

  /** Every named property of every interface in one source file. */
  function fieldsOf(sf: ts.SourceFile): Field[] {
    const out: Field[] = [];

    for (const st of sf.statements) {
      if (!ts.isInterfaceDeclaration(st)) {
        continue;
      }

      for (const m of st.members) {
        if (
          ts.isPropertySignature(m) &&
          m.type !== undefined &&
          ts.isIdentifier(m.name)
        ) {
          out.push({
            owner: st.name.text,
            name: m.name.text,
            type: m.type,
            sf,
          });
        }
      }
    }

    return out;
  }

  /** Every named property of every interface in the type barrel. */
  const FIELDS = TYPE_FILES.flatMap((file) => fieldsOf(parse(file)));

  /** Aliases a handed-out surface RETURNS — core supplies those, not the app. */
  function suppliedByCore(): string[] {
    const out = new Set<string>();

    for (const f of FIELDS) {
      if (!HANDED_OUT.has(f.owner) || !ts.isFunctionTypeNode(f.type)) {
        continue;
      }

      const returns = f.type.type.getText(f.sf);

      for (const name of Object.keys(ALIASES)) {
        if (returns.includes(name)) {
          out.add(name);
        }
      }
    }

    return [...out].toSorted(byName);
  }

  const CORE_SUPPLIED = suppliedByCore();

  /** The aliases the application supplies — every one but `CORE_SUPPLIED`. */
  const SUPPLIED = Object.fromEntries(
    Object.entries(ALIASES).filter(([name]) => !CORE_SUPPLIED.includes(name)),
  );

  /** Where an application ATTACHES a callback: a field of a bag core reads. */
  function attachPoints(): Record<string, string> {
    const out: Record<string, string> = {};

    for (const f of FIELDS) {
      if (HANDED_OUT.has(f.owner)) {
        continue;
      }

      const key = `${f.owner}.${f.name}`;

      if (ts.isFunctionTypeNode(f.type)) {
        out[key] = flat(f.type.type, f.sf);

        continue;
      }

      const text = flat(f.type, f.sf);

      if (Object.keys(ALIASES).some((n) => text.includes(n))) {
        out[key] = text;
      }
    }

    return out;
  }

  /**
   * Where an application hands one through a door's PARAMETER: an inline
   * function type in the signature of a handed-out member, as `subscribeChanges`
   * takes its handler. Neither an alias nor a bag field, so the two derivations
   * above do not see it.
   */
  function doorParameters(
    fields: readonly Field[] = FIELDS,
  ): Record<string, string> {
    const out: Record<string, string> = {};

    for (const f of fields) {
      if (!HANDED_OUT.has(f.owner) || !ts.isFunctionTypeNode(f.type)) {
        continue;
      }

      for (const p of f.type.parameters) {
        if (p.type !== undefined && ts.isFunctionTypeNode(p.type)) {
          out[`${f.owner}.${f.name}(${p.name.getText(f.sf)})`] = flat(
            p.type.type,
            f.sf,
          );
        }
      }
    }

    return out;
  }

  /** What a cast or a pair of parentheses around a call leaves of it. */
  const unwrap = (node: ts.Expression): ts.Expression =>
    ts.isParenthesizedExpression(node) ||
    ts.isAsExpression(node) ||
    ts.isSatisfiesExpression(node) ||
    ts.isNonNullExpression(node) ||
    ts.isTypeAssertionExpression(node)
      ? unwrap(node.expression)
      : node;

  /** Every `f(…) ?? fallback` in one file, a cast around the call included. */
  function coalescedIn(sf: ts.SourceFile, relative: string): string[] {
    const sites: string[] = [];

    const walk = (node: ts.Node): void => {
      if (
        ts.isBinaryExpression(node) &&
        node.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken &&
        ts.isCallExpression(unwrap(node.left))
      ) {
        sites.push(`${relative} :: ${flat(node, sf)}`);
      }

      ts.forEachChild(node, walk);
    };

    walk(sf);

    return sites;
  }

  /** Every `f(…) ?? fallback` in core — a call whose RETURN core distrusts. */
  function coalescedCalls(): string[] {
    return globSync(`${SRC}/**/*.ts`)
      .flatMap((file) => coalescedIn(parse(file), path.relative(SRC, file)))
      .toSorted(byName);
  }

  const COALESCED = coalescedCalls();

  it("the derivation reaches the type barrel — anti-vacuum", () => {
    expect(TYPE_FILES.length).toBeGreaterThan(3);
    expect(Object.keys(ALIASES).length).toBeGreaterThan(8);

    // Positive control on both sides of the partition: one alias the
    // application supplies, one a handed-out surface returns.
    expect(ALIASES).toHaveProperty("GuardFn");
    expect(CORE_SUPPLIED).toContain("Unsubscribe");
  });

  it("every function the application can hand core, by declared return", () => {
    expect(SUPPLIED).toStrictEqual({
      CheckFn: "void",
      DefaultParamsCallback: "Params",
      DefaultRouteCallback: "string",
      DefaultSearchCallback: "SearchParams",
      ForwardToCallback: "string",
      GuardFn: "boolean | Promise<boolean>",
      GuardFnFactory: "GuardFn",
      InterceptorFn: "ReturnType<InterceptableMethodMap[M]>",
      LeaveFn: "void | Promise<void>",
      LogCallback: "unknown",
      PluginFactory: "Plugin",
      SubscribeFn: "unknown",
    });
  });

  it("`Unsubscribe` is the one that runs the other way", () => {
    // ⚑ Derived from POSITION, not assigned: it is the only function type a
    // handed-out surface RETURNS, so it is core's code the application calls
    // rather than the application's code core calls. The direction is what
    // decides membership of this census, and it is read off the types.
    expect(CORE_SUPPLIED).toStrictEqual(["Unsubscribe"]);
    expect(ALIASES.Unsubscribe).toBe("void");
  });

  it("where an application attaches one — the bags core reads it out of", () => {
    expect(attachPoints()).toStrictEqual({
      "LoggerConfig.callback": "LogCallback | undefined",
      // Per-router: a value or a callback resolved against the dependency map.
      "Options.defaultParams": "Params | DefaultParamsCallback<Dependencies>",
      "Options.defaultRoute": "string | DefaultRouteCallback<Dependencies>",
      "Options.defaultSearch":
        "SearchParams | DefaultSearchCallback<Dependencies>",
      "Plugin.onStart": "unknown",
      "Plugin.onStop": "unknown",
      "Plugin.onTransitionCancel": "unknown",
      "Plugin.onTransitionError": "unknown",
      "Plugin.onTransitionLeaveApprove": "unknown",
      "Plugin.onTransitionStart": "unknown",
      "Plugin.onTransitionSuccess": "unknown",
      "Plugin.teardown": "unknown",
      // Per-route. The two codecs are the cell below.
      "Route.canActivate": "GuardFnFactory<Dependencies>",
      "Route.canDeactivate": "GuardFnFactory<Dependencies>",
      "Route.decodeParams": "ParamsSearch",
      "Route.encodeParams": "ParamsSearch",
      "Route.forwardTo": "string | ForwardToCallback<Dependencies>",
      "RouteConfigUpdate.canActivate": "GuardFnFactory<Dependencies> | null",
      "RouteConfigUpdate.canDeactivate": "GuardFnFactory<Dependencies> | null",
      "RouteConfigUpdate.forwardTo":
        "string | ForwardToCallback<Dependencies> | null",
    });
  });

  it("where a door takes one as a parameter — by declared return", () => {
    expect(doorParameters()).toStrictEqual({
      "PluginApi.subscribeDiagnostic(handler)": "unknown",
      "RoutesApi.subscribeChanges(handler)": "unknown",
    });
  });

  it("CONTROL — a door's inline callback is found, and nothing else is", () => {
    const sf = ts.createSourceFile(
      "probe.ts",
      [
        "interface RoutesApi {",
        "  inline: (handler: (event: E) => R) => U;",
        "  aliased: (handler: Handler) => U;",
        "  untyped: (handler) => U;",
        "  value: string;",
        "}",
        // An application's bag: a callback core hands INTO its hook is core's
        // code, so it runs the other way.
        "interface Plugin {",
        "  hook: (next: () => R) => R;",
        "}",
      ].join("\n"),
      ts.ScriptTarget.Latest,
      true,
      ts.ScriptKind.TS,
    );

    expect(doorParameters(fieldsOf(sf))).toStrictEqual({
      "RoutesApi.inline(handler)": "R",
    });
  });

  it("core distrusts nine returns, and five of them are the application's", () => {
    // ⚠ Not derived from the NAME, and that is the whole cell. No core file
    // CALLS `decodeParams`; the codec is captured at registration and reached
    // through a stored wrapper, so a scan keyed on the name finds the matcher's
    // own same-named private method instead — a different function entirely.
    // What is derivable is the SHAPE: a call whose return core coalesces.
    expect(COALESCED).toStrictEqual([
      "engine/path-matcher/percentEncoding.ts :: value.codePointAt(i + 1) ?? 0",
      "engine/path-matcher/percentEncoding.ts :: value.codePointAt(i + 2) ?? 0",
      "namespaces/RouteLifecycleNamespace/RouteLifecycleNamespace.ts :: compiled.external.get(name) ?? compiled.definition.get(name)",
      "namespaces/RoutesNamespace/helpers.ts :: matcher.getDeclaredQueryParams(name) ?? NO_QUERY_NAMES",
      'namespaces/RoutesNamespace/routesStore.ts :: settleCodec(decode(channels), "decodeParams", fullName) ?? channels',
      'namespaces/RoutesNamespace/routesStore.ts :: settleCodec(decoder(channels), "decodeParams", name) ?? channels',
      'namespaces/RoutesNamespace/routesStore.ts :: settleCodec(encode(channels), "encodeParams", fullName) ?? channels',
      'namespaces/RoutesNamespace/routesStore.ts :: settleCodec(encoder(channels), "encodeParams", name) ?? channels',
      expect.stringMatching(
        /^Router\.ts :: \(adoptThenable\(chainResult\) as Promise<State> \| undefined\) \?\? Promise\.reject\(/,
      ),
    ]);

    // ⚑ The four in `routesStore` are the door: `decode`/`encode` at
    // registration and `decoder`/`encoder` at update are the application's own
    // functions. `settleCodec` refuses an answer that is a thenable (#3111),
    // `?? channels` takes the place of a nullish one, and core's call sites take
    // the place of a nullish slot; any other return that violates its declared
    // `ParamsSearch` reaches the matcher. The fifth is
    // `#runStart`: it adopts what the `start` interceptor chain returned — a
    // `start` interceptor's own return once one is registered — and refuses a
    // return that is no thenable (#3110). The other four call core's own code,
    // where the fallback is an ordinary default.
    const codecs = COALESCED.filter((s) => s.includes("?? channels"));

    expect(codecs).toHaveLength(4);
  });

  it("CONTROL — a cast or parentheses around the call do not hide it", () => {
    const sf = ts.createSourceFile(
      "probe.ts",
      [
        "a() ?? 0;",
        "(b()) ?? 0;",
        "(c() as T) ?? 0;",
        "(d() satisfies T) ?? 0;",
        "e()! ?? 0;",
        "(<T>f()) ?? 0;",
        "g ?? 0;",
        "(h as T) ?? 0;",
      ].join("\n"),
      ts.ScriptTarget.Latest,
      true,
      ts.ScriptKind.TS,
    );

    expect(coalescedIn(sf, "probe.ts")).toStrictEqual([
      "probe.ts :: a() ?? 0",
      "probe.ts :: (b()) ?? 0",
      "probe.ts :: (c() as T) ?? 0",
      "probe.ts :: (d() satisfies T) ?? 0",
      "probe.ts :: e()! ?? 0",
      "probe.ts :: (<T>f()) ?? 0",
    ]);
  });

  it("core reads `.then` of what it takes back, and only `CheckFn` declares `void`", () => {
    const emitter = parse(
      path.join(SRC, "utils/event-emitter/EventEmitter.ts"),
    );
    const invokeIsolated = emitter.statements
      .filter((statement) => ts.isClassDeclaration(statement))
      .flatMap((node) => node.members)
      .find(
        (member) =>
          ts.isMethodDeclaration(member) &&
          member.name.getText(emitter) === "#invokeIsolated",
      );
    const adopted: string[] = [];
    const collect = (node: ts.Node): void => {
      if (
        ts.isCallExpression(node) &&
        node.expression.getText(emitter) === "adoptThenable"
      ) {
        adopted.push(node.getText(emitter));
      }
      if (
        ts.isVariableDeclaration(node) &&
        node.name.getText(emitter) === "result"
      ) {
        adopted.push(`result = ${node.initializer?.getText(emitter) ?? ""}`);
      }

      ts.forEachChild(node, collect);
    };

    expect(invokeIsolated).toBeDefined();

    collect(invokeIsolated!);

    // `#invokeIsolated` hands whatever a listener returns to `adoptThenable`,
    // which reads its `.then` (#3110). `app-code-call-census-2786.test.ts`
    // gives every call into application code its verdict.
    expect(adopted).toStrictEqual([
      "result = this.#callListener(cb, argc, arg1, arg2, arg3, arg4)",
      "adoptThenable(result)",
    ]);

    // A slot whose value core reads only to log a rejection declares
    // `unknown`, since `void` makes typed lint call an async hook a misuse
    // (#3118). `CheckFn` keeps `void` as its contract: a check that returns a
    // thenable refuses its door, and its docblock owns why (#2836).
    const declaredVoid = [
      ...Object.entries(SUPPLIED),
      ...Object.entries(attachPoints()),
      ...Object.entries(doorParameters()),
    ]
      .filter(([, returns]) => returns === "void")
      .map(([name]) => name);

    expect(declaredVoid).toStrictEqual(["CheckFn"]);
  });
});
