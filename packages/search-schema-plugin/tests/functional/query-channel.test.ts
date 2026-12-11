import { createRouter } from "@real-router/core";
import { getPluginApi } from "@real-router/core/api";
import { describe, expect, it, vi } from "vitest";

import { searchSchemaPlugin } from "@real-router/search-schema-plugin";

import { createMockSchema } from "./test-utils";

import type { Params, Router } from "@real-router/core";
import type { StandardSchemaV1 } from "@real-router/search-schema-plugin";

/**
 * The schema governs the QUERY channel — `search` — and nothing else (#1564).
 *
 * The params bag holds the route's path slots and the application's own data,
 * which core never prints (#1553); a key the route declares as a query param is
 * refused there by `navigate` and not printed by `buildPath` (#1572). So no key
 * of the params bag is handed to the schema, rewritten by it, or deleted by
 * `strict` (#3154).
 *
 * Every fixture here declares a PATH param: a param-less route leaves the
 * params bag empty, and a test on one cannot tell the channels apart.
 */
describe("Search schema plugin — the query channel is what gets validated (#1564)", () => {
  /** Records what the schema was handed; echoes it back lowercased. */
  const recordingSchema = (seen: Params[]): StandardSchemaV1 =>
    createMockSchema({
      validate: (value) => {
        const bag = value as Params;

        seen.push({ ...bag });

        return {
          value: Object.fromEntries(
            Object.entries(bag).map(([key, val]) => [
              key,
              typeof val === "string" ? val.toLowerCase() : val,
            ]),
          ),
        };
      },
    });

  /** Strict `q`-only schema: returns just `q`, dropping everything else. */
  const qOnlySchema = (seen: Params[]): StandardSchemaV1 =>
    createMockSchema({
      validate: (value) => {
        const bag = value as Params;

        seen.push({ ...bag });

        return { value: bag.q === undefined ? {} : { q: bag.q } };
      },
    });

  it("never hands a path param to the schema", async () => {
    const seen: Params[] = [];
    const router: Router = createRouter([
      { name: "home", path: "/" },
      {
        name: "search",
        path: "/search/:id?q",
        searchSchema: recordingSchema(seen),
      },
    ]);

    router.usePlugin(searchSchemaPlugin({ mode: "production" }));
    await router.start("/");

    const state = await router.navigate("search", { id: "AB" }, { q: "X" });

    expect(seen.at(-1)).toStrictEqual({ q: "X" });
    // The path param keeps the caller's value — a query schema must not
    // rewrite the path channel.
    expect(state.params).toStrictEqual({ id: "AB" });
    expect(state.search).toStrictEqual({ q: "x" });
    expect(state.path).toBe("/search/AB?q=x");

    router.stop();
  });

  it("does not strip a path param in strict mode", async () => {
    const seen: Params[] = [];
    const router: Router = createRouter([
      { name: "home", path: "/" },
      {
        name: "search",
        path: "/search/:id?q",
        searchSchema: qOnlySchema(seen),
      },
    ]);

    router.usePlugin(searchSchemaPlugin({ mode: "production", strict: true }));
    await router.start("/");

    const state = await router.navigate("search", { id: "7" }, { q: "x" });

    expect(seen.at(-1)).toStrictEqual({ q: "x" });
    expect(state.path).toBe("/search/7?q=x");

    router.stop();
  });

  it("validates the query channel an inner interceptor wrote into", async () => {
    const seen: Params[] = [];
    const router: Router = createRouter([
      { name: "home", path: "/" },
      {
        name: "search",
        path: "/search/:id?q&lang",
        searchSchema: recordingSchema(seen),
      },
    ]);

    // Registered BEFORE the plugin ⇒ innermost ⇒ the schema (outermost, the
    // recommended composition order) must observe what it injected.
    getPluginApi(router).addInterceptor(
      "forwardState",
      (next, name, params, search) => {
        const result = next(name, params, search);

        return { ...result, search: { ...result.search, lang: "EN" } };
      },
    );
    router.usePlugin(searchSchemaPlugin({ mode: "production" }));
    await router.start("/");

    const state = await router.navigate("search", { id: "1" }, { q: "X" });

    expect(seen.at(-1)).toStrictEqual({ q: "X", lang: "EN" });
    expect(state.search).toStrictEqual({ q: "x", lang: "en" });

    router.stop();
  });

  it("still strips an unknown QUERY key in strict mode", async () => {
    const seen: Params[] = [];
    const router: Router = createRouter([
      {
        name: "home",
        path: "/",
      },
      {
        name: "search",
        path: "/search/:id?q&extra",
        searchSchema: qOnlySchema(seen),
      },
    ]);

    router.usePlugin(searchSchemaPlugin({ mode: "production", strict: true }));
    await router.start("/");

    const state = await router.navigate(
      "search",
      { id: "7" },
      { q: "x", extra: "gone" },
    );

    expect(state.search).toStrictEqual({ q: "x" });
    expect(state.params).toStrictEqual({ id: "7" });

    router.stop();
  });

  it("never hands an ANCESTOR's path slot to the schema", async () => {
    const seen: Params[] = [];
    const router: Router = createRouter([
      { name: "home", path: "/" },
      {
        name: "org",
        path: "/org/:orgId",
        children: [
          {
            name: "search",
            path: "/search/:id?q",
            searchSchema: qOnlySchema(seen),
          },
        ],
      },
    ]);

    router.usePlugin(searchSchemaPlugin({ mode: "production", strict: true }));
    await router.start("/");

    const state = await router.navigate(
      "org.search",
      { orgId: "acme", id: "7" },
      { q: "x" },
    );

    expect(seen.at(-1)).toStrictEqual({ q: "x" });
    expect(state.path).toBe("/org/acme/search/7?q=x");

    router.stop();
  });

  it("leaves an ABSOLUTE child's ancestor slot in params, unseen", async () => {
    const seen: Params[] = [];
    const router: Router = createRouter([
      { name: "home", path: "/" },
      {
        name: "org",
        path: "/org/:orgId",
        children: [
          {
            name: "search",
            path: "~/search/:id?q",
            searchSchema: recordingSchema(seen),
          },
        ],
      },
    ]);

    router.usePlugin(searchSchemaPlugin({ mode: "production" }));
    await router.start("/");

    // `orgId` is not part of an absolute child's URL: core keeps it in
    // `state.params` and does not print it, so the schema, which lowercases
    // whatever it is handed, neither sees nor rewrites it.
    const state = await router.navigate(
      "org.search",
      { orgId: "ACME", id: "AB" },
      { q: "X" },
    );

    expect(seen.at(-1)).toStrictEqual({ q: "X" });
    expect(state.params).toStrictEqual({ orgId: "ACME", id: "AB" });
    expect(state.path).toBe("/search/AB?q=x");

    router.stop();
  });

  it("validates the same query on both directions of the same URL", async () => {
    const seen: Params[] = [];
    const routes = [
      { name: "home", path: "/" },
      {
        name: "search",
        path: "/search/:id?q",
        searchSchema: recordingSchema(seen),
      },
    ];

    const intent: Router = createRouter(routes);

    intent.usePlugin(searchSchemaPlugin({ mode: "production" }));
    await intent.start("/");
    await intent.navigate("search", { id: "9" }, { q: "X" });

    const fromIntent = seen.at(-1);

    intent.stop();

    const parsed: Router = createRouter(routes);

    parsed.usePlugin(searchSchemaPlugin({ mode: "production" }));
    await parsed.start("/search/9?q=X");

    expect(seen.at(-1)).toStrictEqual(fromIntent);

    parsed.stop();
  });

  describe("the params bag is the application's, not the query's (#3154)", () => {
    const routesWith = (searchSchema?: StandardSchemaV1) => [
      { name: "home", path: "/" },
      {
        name: "search",
        path: "/search/:id?q",
        ...(searchSchema && { searchSchema }),
      },
      {
        name: "hop",
        path: "/hop",
        forwardTo: "search",
        defaultParams: { id: "7", from: "hop" },
      },
    ];

    /** zod's `z.object({ q })`: the output holds `q` alone, upper-cased. */
    const stripSchema = (seen: Params[]): StandardSchemaV1 =>
      createMockSchema({
        validate: (value) => {
          const bag = value as Params;

          seen.push({ ...bag });

          return {
            value: typeof bag.q === "string" ? { q: bag.q.toUpperCase() } : {},
          };
        },
      });

    /** zod's `z.strictObject({ q })`: another key is an issue with no path. */
    const strictObjectSchema = (seen: Params[]): StandardSchemaV1 =>
      createMockSchema({
        validate: (value) => {
          const bag = value as Params;
          const unknown = Object.keys(bag).filter((key) => key !== "q");

          seen.push({ ...bag });

          if (unknown.length > 0) {
            return {
              issues: [
                { message: `Unrecognized key: "${unknown[0]}"`, path: [] },
              ],
            };
          }

          return {
            value: typeof bag.q === "string" ? { q: bag.q.toUpperCase() } : {},
          };
        },
      });

    interface Door {
      readonly door: string;
      readonly act: (router: Router) => Promise<Params[]>;
    }

    const read = (state: { params: Params; search: Params } | undefined) => [
      { ...state?.params },
      { ...state?.search },
    ];

    // Each door the plugin's interceptor sits on, with an application key in
    // the params bag: the caller's own, or one a `forwardTo` hop's
    // `defaultParams` carry to the target.
    const DOORS: readonly Door[] = [
      {
        door: "navigate",
        act: async (router) =>
          read(
            await router.navigate(
              "search",
              { id: "7", from: "carousel" },
              { q: "x" },
            ),
          ),
      },
      {
        door: "PluginApi.buildNavigationState",
        act: async (router) =>
          read(
            getPluginApi(router).buildNavigationState(
              "search",
              { id: "7", from: "carousel" },
              { q: "x" },
            ),
          ),
      },
      {
        door: "PluginApi.forwardState",
        act: async (router) =>
          read(
            getPluginApi(router).forwardState(
              "search",
              { id: "7", from: "carousel" },
              { q: "x" },
            ),
          ),
      },
      {
        door: "a forwardTo hop's defaultParams",
        act: async (router) =>
          read(await router.navigate("hop", {}, { q: "x" })),
      },
    ];

    it("hands the schema the query channel alone", async () => {
      const seen: Params[] = [];
      const router: Router = createRouter(routesWith(stripSchema(seen)));

      router.usePlugin(searchSchemaPlugin({ mode: "production" }));
      await router.start("/");

      const state = await router.navigate(
        "search",
        { id: "7", from: "carousel" },
        { q: "x" },
      );

      expect(seen).toStrictEqual([{ q: "x" }]);
      expect(state.params).toStrictEqual({ id: "7", from: "carousel" });
      expect(state.search).toStrictEqual({ q: "X" });

      router.stop();
    });

    it("a name in both bags: the schema judges the query's, and params keeps its own", async () => {
      const seen: Params[] = [];
      const router: Router = createRouter(routesWith(recordingSchema(seen)));

      router.usePlugin(searchSchemaPlugin({ mode: "production" }));
      await router.start("/");

      const state = await router.navigate(
        "search",
        { id: "7", from: "Carousel" },
        { q: "X", from: "Query" },
      );

      expect(seen).toStrictEqual([{ q: "X", from: "Query" }]);
      expect(state.params).toStrictEqual({ id: "7", from: "Carousel" });
      expect(state.search).toStrictEqual({ q: "x", from: "query" });

      router.stop();
    });

    describe("hands the schema a copy of the query", () => {
      const writing = createMockSchema({
        validate: (value) => {
          (value as Params).page = 1;

          return { value };
        },
      });
      const routes = [
        { name: "home", path: "/" },
        { name: "search", path: "/search/:id?q&page", searchSchema: writing },
      ];

      it("a schema that writes into its input writes into no bag `next()` returned", async () => {
        const router: Router = createRouter(routes);
        // Registered first, so its result is the plugin's `next()`; it keeps
        // the `search` it hands back.
        const handedBack: Params[] = [];

        router.usePlugin(() => ({
          teardown: getPluginApi(router).addInterceptor(
            "forwardState",
            (next, name, params, search) => {
              const result = next(name, params, search);
              const own = { ...result.search };

              handedBack.push(own);

              return { ...result, search: own };
            },
          ),
        }));
        router.usePlugin(searchSchemaPlugin({ mode: "production" }));
        await router.start("/");

        const state = await router.navigate("search", { id: "7" }, { q: "x" });

        expect(state.search).toStrictEqual({ q: "x", page: 1 });
        expect(handedBack.at(-1)).toStrictEqual({ q: "x" });

        router.stop();
      });

      it("a navigation with no `search` argument, where core hands the seam a frozen bag, commits its output", async () => {
        const router: Router = createRouter(routes);

        router.usePlugin(searchSchemaPlugin({ mode: "production" }));
        await router.start("/");

        await expect(
          router.navigate("search", { id: "8" }),
        ).resolves.toMatchObject({ search: { page: 1 } });

        router.stop();
      });
    });

    it("hands onError the query alone, and what it returns is the query", async () => {
      const handed: Params[] = [];
      const fixedQOnly = createMockSchema({
        validate: (value) => {
          const bag = value as Params;

          return bag.q === "fixed"
            ? { value: bag }
            : { issues: [{ message: "q is wrong", path: ["q"] }] };
        },
      });
      const router: Router = createRouter(routesWith(fixedQOnly));

      router.usePlugin(
        searchSchemaPlugin({
          mode: "production",
          // The idiom of the wiki page: spread what it is handed, mend the rest.
          onError: (_route, params) => {
            handed.push({ ...params });

            return { ...params, q: "fixed" };
          },
        }),
      );
      await router.start("/");

      const state = await router.navigate(
        "search",
        { id: "7", from: "carousel" },
        { q: "bad" },
      );

      expect(handed).toStrictEqual([{ q: "bad" }]);
      expect(state.params).toStrictEqual({ id: "7", from: "carousel" });
      expect(state.search).toStrictEqual({ q: "fixed" });
      expect(state.path).toBe("/search/7?q=fixed");

      router.stop();
    });

    it("PluginApi.forwardState: `params` is the object `next()` returned, `search` one the plugin built", () => {
      const fallback = { q: "fallback" };
      const inner = { id: "7", from: "carousel" };
      const router: Router = createRouter(
        routesWith(
          createMockSchema({
            validate: () => ({ issues: [{ message: "no", path: ["q"] }] }),
          }),
        ),
      );

      // Registered first: its result is the plugin's `next()`.
      router.usePlugin(() => ({
        teardown: getPluginApi(router).addInterceptor(
          "forwardState",
          (next, name, params, search) => ({
            ...next(name, params, search),
            params: inner,
          }),
        ),
      }));
      router.usePlugin(
        searchSchemaPlugin({ mode: "production", onError: () => fallback }),
      );

      const forwarded = getPluginApi(router).forwardState(
        "search",
        { id: "7" },
        { q: "x" },
      );

      expect(forwarded.params).toBe(inner);
      expect(forwarded.search).toStrictEqual(fallback);
      expect(forwarded.search).not.toBe(fallback);
    });

    it("the repair restores the route's query defaults, not its defaultParams", async () => {
      const router: Router = createRouter([
        { name: "home", path: "/" },
        {
          name: "search",
          path: "/search/:id?q",
          defaultParams: { id: "7", from: "config" },
          defaultSearch: { q: "d" },
          searchSchema: createMockSchema({
            validate: (value) => {
              const bag = value as Params;

              return bag.q === "bad"
                ? { issues: [{ message: "q is wrong", path: ["q"] }] }
                : { value: bag };
            },
          }),
        },
      ]);

      router.usePlugin(searchSchemaPlugin({ mode: "production" }));
      await router.start("/");

      const state = await router.navigate("search", {}, { q: "bad" });

      expect(state.params).toStrictEqual({ id: "7", from: "config" });
      expect(state.search).toStrictEqual({ q: "d" });
      expect(state.path).toBe("/search/7?q=d");

      router.stop();
    });

    it("a removal marker in params: the schema's default fills the key, as the same marker in search does", async () => {
      // `undefined` is core's removal marker, so a declared query name may
      // carry it in the params bag.
      const defaultingQ = createMockSchema({
        validate: (value) => {
          const bag = value as Params;

          return { value: { ...bag, q: bag.q ?? "d" } };
        },
      });
      const router: Router = createRouter(routesWith(defaultingQ));

      router.usePlugin(searchSchemaPlugin({ mode: "production" }));
      await router.start("/");

      const inParams = await router.navigate("search", {
        id: "7",
        q: undefined,
      });
      const inSearch = await router.navigate(
        "search",
        { id: "8" },
        { q: undefined },
      );

      expect(inParams.search).toStrictEqual({ q: "d" });
      expect(inParams.path).toBe("/search/7?q=d");
      expect(inSearch.search).toStrictEqual({ q: "d" });

      router.stop();
    });

    it("a DECLARED query name in params is refused before the schema runs", async () => {
      // Core's channel guard is what makes the bag the application's: the same
      // spelling with a query name throws, so the schema could not judge it.
      const seen: Params[] = [];
      const router: Router = createRouter(routesWith(stripSchema(seen)));

      router.usePlugin(searchSchemaPlugin({ mode: "production" }));
      await router.start("/");

      expect(() =>
        router.navigate("search", { id: "7", q: "y" }, { q: "x" }),
      ).toThrow(/declares `q` as a query param/);
      expect(seen).toStrictEqual([]);

      router.stop();
    });

    it.each(DOORS)(
      "strict: true leaves params as core commits them — $door",
      async ({ act }) => {
        const bare: Router = createRouter(routesWith());

        await bare.start("/");

        const [bareParams, bareSearch] = await act(bare);

        bare.stop();

        const router: Router = createRouter(routesWith(stripSchema([])));

        router.usePlugin(
          searchSchemaPlugin({ mode: "production", strict: true }),
        );
        await router.start("/");

        const [params, search] = await act(router);

        router.stop();

        // CONTROL: the door carries the application key at all.
        expect(bareParams).toHaveProperty("from");
        expect(bareSearch).toStrictEqual({ q: "x" });
        // The schema ran, and its output is the query.
        expect(search).toStrictEqual({ q: "X" });
        expect(params).toStrictEqual(bareParams);
      },
    );

    const asProperties = (
      source: Params,
      descriptor: (value: unknown) => PropertyDescriptor,
    ): Params =>
      Object.defineProperties(
        {},
        Object.fromEntries(
          Object.entries(source).map(([key, value]) => [
            key,
            descriptor(value),
          ]),
        ),
      );

    // The shapes a caller's bag arrives in — those of core's
    // `tests/helpers/hostileBags.ts`, local because no package outside core
    // imports core's test helpers — each one the params bag, with the outcome
    // core gives it. The plugin passes the bag through, so it changes none.
    const SHAPES: readonly (readonly [
      label: string,
      wrap: (source: Params) => Params,
      outcome: unknown,
    ])[] = [
      [
        "own enumerable",
        (source) => ({ ...source }),
        { params: { id: "7", from: "carousel" } },
      ],
      [
        "inherited through the prototype",
        (source) => Object.create(source) as Params,
        { threw: "[router.buildPath] Missing required param 'id'" },
      ],
      [
        "own non-enumerable",
        (source) => asProperties(source, (value) => ({ value })),
        { threw: "[router.buildPath] Missing required param 'id'" },
      ],
      [
        "a pass-through Proxy",
        (source) => new Proxy({ ...source }, {}),
        { params: { id: "7", from: "carousel" } },
      ],
      [
        "null-prototype",
        (source) => Object.assign(Object.create(null) as Params, source),
        { params: { id: "7", from: "carousel" } },
      ],
      [
        "an own __proto__ key, as JSON.parse yields",
        (source) =>
          Object.assign(JSON.parse('{"__proto__":"wire"}') as Params, source),
        { params: { id: "7", from: "carousel" } },
      ],
      [
        "a getter per key",
        (source) =>
          asProperties(source, (value) => ({
            get: () => value,
            enumerable: true,
          })),
        { params: { id: "7", from: "carousel" } },
      ],
      [
        "a getter that throws",
        (source) =>
          asProperties(source, () => ({
            get: () => {
              throw new Error("getter threw");
            },
            enumerable: true,
          })),
        { threw: "getter threw" },
      ],
    ];

    it.each(SHAPES)(
      "strict: true commits the params bag as bare core does — %s",
      async (_label, wrap, outcome) => {
        const settle = async (router: Router): Promise<unknown> => {
          await router.start("/");

          try {
            const state = await router.navigate(
              "search",
              wrap({ id: "7", from: "carousel" }),
              { q: "x" },
            );

            return { params: { ...state.params } };
          } catch (error) {
            return { threw: (error as Error).message };
          } finally {
            router.stop();
          }
        };
        const router: Router = createRouter(routesWith(stripSchema([])));

        router.usePlugin(
          searchSchemaPlugin({ mode: "production", strict: true }),
        );

        const withPlugin = await settle(router);

        expect(withPlugin).toStrictEqual(outcome);
        expect(withPlugin).toStrictEqual(
          await settle(createRouter(routesWith())),
        );
      },
    );

    it("a strict schema accepts the query whatever params carries", async () => {
      const callback = vi.fn();
      const router: Router = createRouter(routesWith(strictObjectSchema([])), {
        logger: { level: "none", callbackIgnoresLevel: true, callback },
      });

      router.usePlugin(searchSchemaPlugin({ mode: "development" }));
      await router.start("/");

      const withData = await router.navigate(
        "search",
        { id: "7", from: "carousel" },
        { q: "x" },
      );

      expect(withData.search).toStrictEqual({ q: "X" });
      expect(withData.params).toStrictEqual({ id: "7", from: "carousel" });
      expect(callback).not.toHaveBeenCalled();

      // CONTROL: the same key in the QUERY channel is the schema's to judge,
      // and this schema refuses it.
      const inQuery = await router.navigate(
        "search",
        { id: "8" },
        { q: "x", from: "carousel" },
      );

      expect(inQuery.search).toStrictEqual({ q: "x", from: "carousel" });
      expect(callback).toHaveBeenCalledWith(
        "error",
        "search-schema-plugin",
        expect.stringContaining('Unrecognized key: "from"'),
        expect.anything(),
      );

      router.stop();
    });

    it("buildPath hands the schema the query it prints, not a query key left in params", async () => {
      const seen: Params[] = [];
      const router: Router = createRouter(routesWith(stripSchema(seen)));

      router.usePlugin(searchSchemaPlugin({ mode: "production" }));
      await router.start("/");

      // A declared query name in the params bag is not printed.
      expect(router.buildPath("search", { id: "7", q: "x" })).toBe("/search/7");
      expect(seen).toStrictEqual([{}]);

      // CONTROL: the query the href prints is the schema's.
      expect(router.buildPath("search", { id: "7" }, { q: "x" })).toBe(
        "/search/7?q=X",
      );

      router.stop();
    });
  });
});
