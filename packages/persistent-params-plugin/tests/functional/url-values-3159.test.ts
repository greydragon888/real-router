import { runInNewContext } from "node:vm";

import { createRouter } from "@real-router/core";
import { getPluginApi } from "@real-router/core/api";
import { afterEach, describe, expect, it } from "vitest";

import { persistentParamsPluginFactory } from "@real-router/persistent-params-plugin";

import type {
  ParamsSearch,
  Router,
  State,
  UrlChannels,
} from "@real-router/core";

/**
 * #3159 — the plugin stores what a query string carries: a string, a finite
 * number, a boolean, `null` (a bare key) and arrays of them. A value only code
 * can pass — a `Date`, an object, a function, a `bigint`, `NaN`, `±Infinity` —
 * commits as bare core commits it, is not stored, and clears the stored value.
 * Each cell compares the router with the plugin against bare core on the same
 * input, so the plugin refuses nothing bare core commits.
 *
 * A step through history onto such an entry, and a URL typed under
 * hash-plugin, run under the real engines in
 * `tests/integration/history-engines-3158.test.ts`.
 */

const routes = [
  { name: "home", path: "/" },
  { name: "list", path: "/list" },
  { name: "about", path: "/about" },
];

type RouterOptions = NonNullable<Parameters<typeof createRouter>[1]>;

const routers: Router[] = [];

function make(withPlugin: boolean, options: RouterOptions = {}): Router {
  const router = createRouter(routes, options);

  if (withPlugin) {
    router.usePlugin(persistentParamsPluginFactory(["lang"]));
  }

  routers.push(router);

  return router;
}

function stored(router: Router): unknown {
  return router.getState()?.context.persistentParams;
}

describe("persistent-params stores what the URL carries (#3159)", () => {
  afterEach(() => {
    for (const router of routers.splice(0)) {
      router.dispose();
    }
  });

  describe("a value the URL carries commits as bare core commits it and is stored", () => {
    it.each([
      ["a bare key", "/list?lang", "/about?lang"],
      ["a repeated key", "/list?lang=a&lang=b", "/about?lang=a&lang=b"],
      ["a repeated bare key", "/list?lang&lang", "/about?lang&lang"],
    ])(
      "start() on %s commits what bare core commits, and the next navigation carries it",
      async (_form, url, next) => {
        const bare = await make(false).start(url);
        const router = make(true);

        const landed = await router.start(url);

        expect(bare.search).toHaveProperty("lang");
        expect(landed.path).toBe(bare.path);
        expect(landed.search).toStrictEqual(bare.search);

        const after = await router.navigate("about");

        expect(after.path).toBe(next);
      },
    );

    it.each([
      ["null", () => null, "/list?lang", "/about?lang"],
      [
        '["a", "b"]',
        () => ["a", "b"],
        "/list?lang=a&lang=b",
        "/about?lang=a&lang=b",
      ],
      [
        '["a", null]',
        () => ["a", null],
        "/list?lang=a&lang",
        "/about?lang=a&lang",
      ],
      ['["a"]', () => ["a"], "/list?lang=a", "/about?lang=a"],
    ])(
      "navigate() with %s commits what bare core commits, and the next navigation carries it",
      async (_value, value, path, next) => {
        const bareRouter = make(false);

        await bareRouter.start("/list?lang=en");
        const bare = await bareRouter.navigate("list", {}, { lang: value() });
        const router = make(true);

        await router.start("/list?lang=en");
        const landed = await router.navigate("list", {}, { lang: value() });

        expect(bare.path).toBe(path);
        expect(landed.path).toBe(bare.path);
        expect(landed.search).toStrictEqual(bare.search);
        expect(stored(router)).toStrictEqual({ lang: value() });

        const after = await router.navigate("about");

        expect(after.path).toBe(next);
      },
    );

    it("an empty array is stored as committed, though its key prints nothing", async () => {
      const router = make(true);

      await router.start("/list?lang=en");
      const landed = await router.navigate("list", {}, { lang: [] });
      const next = await router.navigate("about");

      expect(landed.path).toBe("/list");
      expect(next.path).toBe("/about");
      expect(next.search).toStrictEqual({ lang: [] });
    });

    it("a stored array is a frozen copy: the caller's array changing afterwards changes nothing", async () => {
      const router = make(true);
      const tags = ["a", "b"];

      await router.start("/");
      await router.navigate("list", {}, { lang: tags });
      tags.push("c");

      const next = await router.navigate("about");

      expect(next.path).toBe("/about?lang=a&lang=b");
      expect(stored(router)).toStrictEqual({ lang: ["a", "b"] });
      expect(Object.isFrozen((stored(router) as { lang: unknown }).lang)).toBe(
        true,
      );
    });

    it("a stored array reaches each later state as an array of its own, unfrozen, as a parsed URL's does", async () => {
      const router = make(true);

      await router.start("/list?lang=a&lang=b");
      const first = await router.navigate("about");
      const second = await router.navigate("home");
      const kept = (stored(router) as { lang: unknown }).lang;

      expect(first.search.lang).toStrictEqual(["a", "b"]);
      expect(Object.isFrozen(first.search.lang)).toBe(false);
      expect(first.search.lang).not.toBe(kept);
      expect(second.search.lang).not.toBe(first.search.lang);
    });

    it("a route codec that mutates a stored array in place commits as it does with the caller's array in bare core", async () => {
      const catalog = {
        name: "catalog",
        path: "/catalog",
        encodeParams: ({ params, search }: ParamsSearch): ParamsSearch => {
          if (Array.isArray(search.lang)) {
            search.lang.push("z");
          }

          return { params, search };
        },
      };
      const bareRouter = createRouter([...routes, catalog]);
      const router = createRouter([...routes, catalog]);

      router.usePlugin(persistentParamsPluginFactory(["lang"]));
      routers.push(bareRouter, router);

      await bareRouter.start("/");
      await router.start("/list?lang=a&lang=b");
      const bare = await bareRouter.navigate(
        "catalog",
        {},
        { lang: ["a", "b"] },
      );
      const href = router.buildPath("catalog");
      const landed = await router.navigate("catalog");

      expect(bare.path).toBe("/catalog?lang=a&lang=b&lang=z");
      expect(href).toBe(bare.path);
      expect(landed.path).toBe(bare.path);
    });

    // An array whose element answers an object on some reads and `"b"` on the
    // others: from its N-th read on, or on its N-th read alone. Which read the
    // plugin's check takes and which its store takes is the plugin's business,
    // so every N is swept: whatever the reads answer, the stored value is one
    // the plugin checked, and the next navigation commits it.
    it.each([
      ["from its N-th read on", (reads: number, at: number) => reads >= at],
      ["on its N-th read alone", (reads: number, at: number) => reads === at],
    ])(
      "an array whose element turns into an object %s stores only a value it checked",
      async (_shape, turns) => {
        const outcomes: unknown[] = [];

        for (const at of [1, 2, 3, 4, 5, 6]) {
          const router = make(true);
          let reads = 0;
          const tags = new Proxy(["a", "b"], {
            get(target, property, receiver) {
              if (property === "1") {
                reads++;

                return turns(reads, at) ? { a: 1 } : "b";
              }

              return Reflect.get(target, property, receiver) as unknown;
            },
          });

          await router.start("/");
          await router
            .navigate("list", {}, { lang: tags })
            .catch(() => undefined);
          const next = await router.navigate("about");
          const lang = (stored(router) as { lang?: unknown }).lang;

          expect([undefined, ["a", "b"]]).toContainEqual(lang);
          expect(next.search.lang).toStrictEqual(lang);

          outcomes.push(lang);
        }

        // The stored arm is reached: a sweep that stores nothing proves nothing.
        expect(outcomes).toContainEqual(["a", "b"]);
      },
    );

    it("a commit that carries an equal array keeps the published snapshot", async () => {
      const router = make(true);

      await router.start("/");
      await router.navigate("list", {}, { lang: ["a", "b"] });
      const before = stored(router);

      await router.navigate("about", {}, { lang: ["a", "b"] });

      expect(before).toStrictEqual({ lang: ["a", "b"] });
      expect(stored(router)).toBe(before);
    });

    it.each([
      ["an array with another element", ["a", "c"], "/?lang=a&lang=c"],
      ["an array with one element fewer", ["a"], "/?lang=a"],
      [
        "an array with one element more",
        ["a", "b", "c"],
        "/?lang=a&lang=b&lang=c",
      ],
      ["a string as long as the array", "ab", "/?lang=ab"],
      ["null", null, "/?lang"],
    ])(
      "after a stored array, a commit that carries %s stores it",
      async (_change, value, next) => {
        const router = make(true);

        await router.start("/");
        await router.navigate("list", {}, { lang: ["a", "b"] });
        await router.navigate("about", {}, { lang: value });

        expect(stored(router)).toStrictEqual({ lang: value });

        const after = await router.navigate("home");

        expect(after.path).toBe(next);
      },
    );

    it.each([
      ["null", null],
      ['["a", "b"]', ["a", "b"]],
      ["a Date", new Date(0)],
    ])(
      "buildPath() with %s in the search argument prints what bare core prints, as a <Link> href",
      async (_value, value) => {
        const bareRouter = make(false);
        const router = make(true);

        await bareRouter.start("/");
        await router.start("/list?lang=en");

        expect(router.buildPath("about", {}, { lang: value })).toBe(
          bareRouter.buildPath("about", {}, { lang: value }),
        );
      },
    );

    it("buildPath() prints a stored bare key and a stored repeated key, as a <Link> href", async () => {
      const bareKey = make(true);
      const repeated = make(true);

      await bareKey.start("/list?lang");
      await repeated.start("/list?lang=a&lang=b");

      expect(bareKey.buildPath("about")).toBe("/about?lang");
      expect(repeated.buildPath("about")).toBe("/about?lang=a&lang=b");
    });

    it.each([["/list?lang"], ["/list?lang=a&lang=b"]])(
      "api.matchPath(%s) answers what bare core answers",
      async (url) => {
        const bareRouter = make(false);
        const router = make(true);

        await bareRouter.start("/");
        await router.start("/");
        const bare = getPluginApi(bareRouter).matchPath(url);
        const matched = getPluginApi(router).matchPath(url);

        expect(bare?.search).toHaveProperty("lang");
        expect(matched?.path).toBe(bare?.path);
        expect(matched?.search).toStrictEqual(bare?.search);
      },
    );

    it.each([
      ["null", null],
      ['["a", "b"]', ["a", "b"]],
    ])(
      "canNavigateTo(), api.buildNavigationState() and api.forwardState() with %s answer what bare core answers",
      async (_value, value) => {
        const bareRouter = make(false);
        const router = make(true);

        await bareRouter.start("/");
        await router.start("/");
        const bare = getPluginApi(bareRouter).buildNavigationState(
          "list",
          {},
          { lang: value },
        );
        const built = getPluginApi(router).buildNavigationState(
          "list",
          {},
          { lang: value },
        );
        const bareForward = getPluginApi(bareRouter).forwardState(
          "list",
          {},
          { lang: value },
        );
        const forwarded = getPluginApi(router).forwardState(
          "list",
          {},
          { lang: value },
        );

        expect(bareRouter.canNavigateTo("list", {}, { lang: value })).toBe(
          true,
        );
        expect(router.canNavigateTo("list", {}, { lang: value })).toBe(true);
        expect(bare?.search).toStrictEqual({ lang: value });
        expect(built?.path).toBe(bare?.path);
        expect(built?.search).toStrictEqual(bare?.search);
        expect(bareForward.search).toStrictEqual({ lang: value });
        expect(forwarded.search).toStrictEqual(bareForward.search);
      },
    );

    it.each([
      ["the default boolean format", {}],
      [
        "booleanFormat: empty-true",
        { queryParams: { booleanFormat: "empty-true" } },
      ],
    ] as const)(
      "a bare-key flag persists under %s",
      async (_format, options) => {
        const router = make(true, options);

        await router.start("/list?lang");
        const next = await router.navigate("about");

        expect(next.path).toBe("/about?lang");
      },
    );

    it('under nullFormat: "hidden", a stored null prints no key and rides state.search', async () => {
      const router = make(true, { queryParams: { nullFormat: "hidden" } });

      await router.start("/list?lang");
      const next = await router.navigate("about");

      expect(next.path).toBe("/about");
      expect(next.search).toStrictEqual({ lang: null });
    });
  });

  describe("a value only code can pass commits as bare core commits it, is not stored, and clears the stored value", () => {
    it.each([
      ["a Date", () => new Date(0)],
      ["an object", () => ({ a: 1 })],
      ["a function", () => () => "x"],
      ["a bigint", () => 10n],
      ["NaN", () => Number.NaN],
      ["Infinity", () => Number.POSITIVE_INFINITY],
      ["-Infinity", () => Number.NEGATIVE_INFINITY],
      ['["a", NaN]', () => ["a", Number.NaN]],
      ["a typed array", () => new Uint8Array([1, 2])],
    ])("navigate() with %s", async (_value, value) => {
      const bareRouter = make(false);

      await bareRouter.start("/list?lang=en");
      const bare = await bareRouter.navigate(
        "list",
        {},
        { lang: value() as never },
      );
      const router = make(true);

      await router.start("/list?lang=en");
      const before = stored(router);
      const landed = await router.navigate(
        "list",
        {},
        { lang: value() as never },
      );

      expect(before).toStrictEqual({ lang: "en" });
      expect(landed.path).toBe(bare.path);
      expect(stored(router)).toStrictEqual({});

      const after = await router.navigate("about");

      expect(after.path).toBe("/about");
    });

    it("the object a caller passes stays the caller's: the plugin does not freeze it", async () => {
      const router = make(true);
      const value = { a: 1 };

      await router.start("/list?lang=en");
      await router.navigate("list", {}, { lang: value as never });

      expect(Object.isFrozen(value)).toBe(false);
    });

    it.each([
      ["a removal", "a stored null", () => undefined, "/list?lang"],
      ["a removal", "a stored array", () => undefined, "/list?lang=a&lang=b"],
      ["a Date", "a stored null", () => new Date(0), "/list?lang"],
      ["a Date", "a stored array", () => new Date(0), "/list?lang=a&lang=b"],
    ])("%s clears %s", async (_commit, _stored, value, url) => {
      const router = make(true);

      await router.start(url);
      const before = stored(router);

      await router.navigate("list", {}, { lang: value() as never });
      const next = await router.navigate("about");

      expect(before).toHaveProperty("lang");
      expect(stored(router)).toStrictEqual({});
      expect(next.path).toBe("/about");
    });

    it.each([
      ["a Symbol", () => Symbol("s")],
      ["an array holding a Date", () => [new Date(0)]],
    ])(
      "navigate() with %s fails as it fails in bare core, and the stored value stays",
      async (_value, value) => {
        const bareRouter = make(false);
        const router = make(true);

        await bareRouter.start("/list?lang=en");
        await router.start("/list?lang=en");
        const bare = await bareRouter
          .navigate("list", {}, { lang: value() as never })
          .catch((error: unknown) => error);
        const landed = await router
          .navigate("list", {}, { lang: value() as never })
          .catch((error: unknown) => error);
        const after = await router.navigate("about");

        expect(bare).toBeInstanceOf(TypeError);
        expect(landed).toStrictEqual(bare);
        expect(after.path).toBe("/about?lang=en");
      },
    );

    // A route codec is code too: the value it decodes from the URL is the one
    // the state carries, and a `Date` is not stored. A navigation to the route
    // carries the stored text, which the decoder does not see.
    it("on a route whose codec decodes the tracked key into a Date, a URL entry clears the stored value", async () => {
      const events = {
        name: "events",
        path: "/events",
        decodeParams: ({ params, search }: UrlChannels): ParamsSearch => ({
          params,
          search: { ...search, lang: new Date(0) },
        }),
      };
      const router = createRouter([...routes, events]);

      router.usePlugin(persistentParamsPluginFactory({ lang: "en" }));
      routers.push(router);

      await router.start("/");
      const byNavigate = await router.navigate("events");

      expect(byNavigate.path).toBe("/events?lang=en");
      expect(stored(router)).toStrictEqual({ lang: "en" });

      router.stop();
      await router.start("/events?lang=fr");
      const next = await router.navigate("home");

      expect(stored(router)).toStrictEqual({});
      expect(next.path).toBe("/");
    });
  });

  // An application or a framework hands over arrays of every shape. Each one
  // commits under three query formats exactly as bare core commits it, or
  // fails as it fails there, and the next navigation carries what is stored.
  describe("an array of any shape commits as bare core commits it, and the next navigation carries what is stored", () => {
    class Tags extends Array<unknown> {}

    function withIndex(descriptor: PropertyDescriptor): unknown[] {
      const tags: unknown[] = ["a"];

      Object.defineProperty(tags, 1, { configurable: true, ...descriptor });

      return tags;
    }

    const shapes: readonly (readonly [string, () => unknown])[] = [
      ["a plain array", () => ["a", "b"]],
      [
        "a sparse array",
        () => {
          const tags = ["a", "b"];

          Reflect.deleteProperty(tags, 1);

          return tags;
        },
      ],
      [
        "an array with a non-enumerable index",
        () => withIndex({ value: "b", enumerable: false, writable: true }),
      ],
      [
        "an array with an inherited index",
        () => {
          const tags: unknown[] = ["a"];

          tags.length = 2;
          Object.setPrototypeOf(
            tags,
            Object.create(Array.prototype, { 1: { value: "z" } }) as object,
          );

          return tags;
        },
      ],
      ["an Array subclass", () => Tags.from(["a", "b"])],
      ["a frozen array", () => Object.freeze(["a", "b"])],
      [
        "an array with an own extra property",
        () => Object.assign(["a", "b"], { extra: 1 }),
      ],
      [
        "a pass-through Proxy, as reactive() hands over",
        () => new Proxy(["a", "b"], {}),
      ],
      [
        "an array with a stable index getter",
        () => withIndex({ get: () => "b", enumerable: true }),
      ],
      [
        "an array whose index getter throws",
        () =>
          withIndex({
            get() {
              throw new Error("getter");
            },
            enumerable: true,
          }),
      ],
      [
        "an array from another realm",
        () => runInNewContext('["a", "b"]') as unknown,
      ],
      ["an array-like object", () => ({ 0: "a", length: 1 })],
      ["a typed array", () => new Uint8Array([1, 2])],
      ["a nested array", () => [["a"]]],
      ["an array holding undefined", () => ["a", undefined]],
      ["an array of empty strings", () => ["", ""]],
      ["an array of -0 and 1e21", () => [-0, 1e21]],
      ["an array with a comma inside an element", () => ["a,b", "c"]],
    ];
    const formats: readonly (readonly [string, RouterOptions])[] = [
      ["the default formats", {}],
      ["arrayFormat: comma", { queryParams: { arrayFormat: "comma" } }],
      [
        "arrayFormat: brackets, nullFormat: hidden",
        { queryParams: { arrayFormat: "brackets", nullFormat: "hidden" } },
      ],
    ];

    async function settle(navigation: Promise<State>): Promise<string> {
      return navigation.then(
        (state) => `${state.path} ${JSON.stringify(state.search)}`,
        (error: unknown) => `fails ${(error as Error).message}`,
      );
    }

    it.each(
      shapes.flatMap(([shape, value]) =>
        formats.map(
          ([format, options]) => [shape, format, value, options] as const,
        ),
      ),
    )("%s under %s", async (_shape, _format, value, options) => {
      // A refused navigation is logged by both routers alike.
      const quiet: RouterOptions = { ...options, logger: { level: "none" } };
      const bareRouter = make(false, quiet);
      const router = make(true, quiet);

      await bareRouter.start("/list?lang=en");
      await router.start("/list?lang=en");
      const bare = await settle(
        bareRouter.navigate("list", {}, { lang: value() as never }),
      );
      const landed = await settle(
        router.navigate("list", {}, { lang: value() as never }),
      );
      const kept = stored(router);
      const next = await router.navigate("about");

      expect(landed).toBe(bare);
      expect(JSON.stringify(next.search)).toBe(JSON.stringify(kept));
    });
  });
});
