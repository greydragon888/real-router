import { format } from "node:util";

import { browserPluginFactory } from "@real-router/browser-plugin";
import { createRouter, UNKNOWN_ROUTE } from "@real-router/core";
import { getPluginApi, getRoutesApi } from "@real-router/core/api";
import { validationPlugin } from "@real-router/validation-plugin";
import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { Link, RouterProvider } from "@real-router/react";

import type { Options, Route, Router, SearchParams } from "@real-router/core";
import type { ComponentProps } from "react";

/**
 * `<Link>` as a consumer drives it: the href it renders and the navigation its
 * click makes. The helpers behind both live in `shared/dom-utils/link-utils.ts`;
 * these cells reach them through the component only.
 */

let router: Router | undefined;

async function startedRouter(
  routes: Route[],
  at: string,
  options: Partial<Options> = {},
  urlPlugin = false,
): Promise<Router> {
  router = createRouter(routes, options);

  if (urlPlugin) {
    router.usePlugin(browserPluginFactory());
  }

  await router.start(at);

  return router;
}

type LinkProps = ComponentProps<typeof Link>;

function mountLink(
  target: Router,
  props: LinkProps,
  reactStrictMode = true,
): HTMLAnchorElement {
  render(
    <RouterProvider router={target}>
      <Link data-testid="link" {...props}>
        link
      </Link>
    </RouterProvider>,
    { reactStrictMode },
  );

  return screen.getByTestId<HTMLAnchorElement>("link");
}

/** The settled outcome of the one navigation a click made. */
async function clickOutcome(target: Router, props: LinkProps): Promise<string> {
  const navigate = vi.spyOn(target, "navigate");

  fireEvent.click(mountLink(target, props));

  expect(navigate).toHaveBeenCalledTimes(1);

  try {
    await navigate.mock.results[0]?.value;

    return "navigated";
  } catch (error) {
    return (error as { code?: string }).code ?? String(error);
  }
}

describe("<Link> through the adapter", () => {
  afterEach(() => {
    router?.stop();
    router = undefined;
    history.replaceState(null, "", "/");
    vi.restoreAllMocks();
  });

  describe("<Link> href without a URL plugin — a path that would name a host", () => {
    const ANY: Route[] = [
      { name: "home", path: "/home" },
      { name: "any", path: "/*rest" },
    ];

    // Under `urlParamsEncoding: "uri"` a catch-all route prints `//evil.com` for
    // `rest: "/evil.com"`, a URL that names a host; the href keeps it on the
    // page's origin, as `buildUrl` of a URL plugin does.
    it("renders a catch-all href on the page's origin, with its fragment", async () => {
      const target = await startedRouter(ANY, "/home", {
        urlParamsEncoding: "uri",
      });
      const href = mountLink(target, {
        routeName: "any",
        routeParams: { rest: "/evil.com" },
        hash: "x",
      }).getAttribute("href");

      expect(href).toBe("/.//evil.com#x");
      expect(new URL(href!, "https://app.test/home").host).toBe("app.test");
    });

    it.each([
      ["//evil.com", "/.///evil.com"],
      [String.raw`\evil.com`, String.raw`/./\evil.com`],
      ["\t/evil.com", "/./\t/evil.com"],
      ["evil.com", "/evil.com"],
    ])(
      "prints the catch-all value %j as %j under urlParamsEncoding: none",
      async (rest, expected) => {
        const target = await startedRouter(ANY, "/home", {
          urlParamsEncoding: "none",
        });
        const href = mountLink(target, {
          routeName: "any",
          routeParams: { rest },
        }).getAttribute("href");

        expect(href).toBe(expected);
        expect(new URL(href!, "https://app.test/home").host).toBe("app.test");
      },
    );
  });

  describe("<Link hash> to a route the router does not hold", () => {
    const PAGES: Route[] = [
      { name: "home", path: "/" },
      { name: "docs", path: "/docs" },
    ];

    // The link prints no path, so it cannot be the page the router shows: the
    // click navigates as the link wrote it, and core refuses the name.
    it("is refused, and the page keeps its URL", async () => {
      const target = await startedRouter(PAGES, "/docs", {}, true);

      await expect(
        clickOutcome(target, { routeName: "nope", hash: "x" }),
      ).resolves.toBe("ROUTE_NOT_FOUND");
      expect(target.getState()?.name).toBe("docs");
      expect(location.pathname + location.hash).toBe("/docs");
    });
  });

  describe("<Link> href runs the forwardState seam once (#2260)", () => {
    // A plugin registers one interceptor and expects one call per href: a
    // stateful one (a counter, a cache warmer) would count twice otherwise. The
    // render runs once, outside StrictMode, so the passes are the href's.
    const ROUTES: Route[] = [
      { name: "home", path: "/home" },
      { name: "old", path: "/old/:id", forwardTo: "fresh" },
      { name: "fresh", path: "/fresh/:id?tab", defaultSearch: { tab: "a" } },
      { name: "plain", path: "/plain/:id?tab" },
    ];

    /** The href a link renders, and the passes of the seam its render made. */
    async function counted(
      routeName: string,
      routeSearch?: SearchParams,
    ): Promise<{ passes: number; href: string | null }> {
      const target = await startedRouter(ROUTES, "/home");
      let passes = 0;

      getPluginApi(target).addInterceptor("forwardState", (next, n, p, s) => {
        passes += 1;

        return next(n, p, s);
      });

      const props: LinkProps =
        routeSearch === undefined
          ? { routeName, routeParams: { id: "1" } }
          : { routeName, routeParams: { id: "1" }, routeSearch };
      const href = mountLink(target, props, false).getAttribute("href");

      return { passes, href };
    }

    it.each([
      ["a forwarding route", "old", undefined, "/fresh/1?tab=a"],
      ["a plain route", "plain", undefined, "/plain/1"],
      ["an explicit query channel", "fresh", { tab: "b" }, "/fresh/1?tab=b"],
    ] as const)(
      "%s: one pass, and the href is where the click lands",
      async (_, routeName, routeSearch, href) => {
        await expect(counted(routeName, routeSearch)).resolves.toStrictEqual({
          passes: 1,
          href,
        });
      },
    );
  });

  describe("<Link> to a forwarding route (#2250)", () => {
    const ROUTES: Route[] = [
      { name: "home", path: "/home" },
      { name: "old", path: "/old/:id", forwardTo: "fresh" },
      { name: "fresh", path: "/fresh/:id?tab", defaultSearch: { tab: "a" } },
      { name: "plain", path: "/plain/:id" },
    ];

    // The href is a promise about where the click lands, and the click
    // resolves `forwardTo`.
    it.each([
      ["a forwarding route", "old", "/fresh/1?tab=a"],
      ["CONTROL — a route that forwards nowhere", "plain", "/plain/1"],
    ])(
      "%s: renders the path its own click commits",
      async (_, routeName, path) => {
        const target = await startedRouter(ROUTES, "/home");
        const link = mountLink(target, { routeName, routeParams: { id: "1" } });
        const href = link.getAttribute("href");

        fireEvent.click(link);
        await Promise.resolve();

        expect({ href, committed: target.getState()?.path }).toStrictEqual({
          href: path,
          committed: path,
        });
      },
    );
  });

  describe("<Link> href predicts a commit without diagnosing one (#2248)", () => {
    // `reportUndeclaredParamKey` speaks for a state about to be committed; an
    // href commits nothing.
    const ROUTES: Route[] = [
      { name: "plain", path: "/plain" },
      { name: "items", path: "/items/:id?tab" },
      { name: "old", path: "/old", forwardTo: "plain" },
    ];

    async function validated(): Promise<{
      target: Router;
      warn: ReturnType<typeof vi.spyOn>;
    }> {
      const target = createRouter(ROUTES);

      router = target;
      target.usePlugin(validationPlugin());
      await target.start("/plain");

      return { target, warn: vi.spyOn(console, "warn") };
    }

    it("says nothing about an undeclared param key", async () => {
      const { target, warn } = await validated();
      const href = mountLink(target, {
        routeName: "plain",
        routeParams: { appData: "x" },
      }).getAttribute("href");

      expect({ href, warned: warn.mock.calls }).toStrictEqual({
        href: "/plain",
        warned: [],
      });
    });

    it("CONTROL — the same key DOES warn when a navigation commits it", async () => {
      const { target, warn } = await validated();

      await target.navigate("items", { id: "7", appDataB: "x" });

      expect(warn).toHaveBeenCalledTimes(1);
      expect(warn.mock.calls[0]?.[0]).toContain('Param "appDataB"');
    });

    it("CONTROL — a declared query key in the path bag is still reported", async () => {
      const { target, warn } = await validated();

      mountLink(target, {
        routeName: "items",
        routeParams: { id: "7", tab: "x" },
      });

      expect(warn).toHaveBeenCalled();
    });

    it.each<[string, LinkProps, string]>([
      ["resolves forwardTo", { routeName: "old" }, "/plain"],
      [
        "prints the query channel",
        {
          routeName: "items",
          routeParams: { id: "7" },
          routeSearch: { tab: "x" },
        },
        "/items/7?tab=x",
      ],
    ])("%s", async (_, props, href) => {
      const { target } = await validated();

      expect(mountLink(target, props).getAttribute("href")).toBe(href);
    });
  });

  describe("<Link hash> writes its options as own keys (#2141)", () => {
    // An application or a polyfill can put an accessor on `Object.prototype`. The
    // options the click hands `navigate` are a fresh object, so an assignment to
    // a slot it does not own yet would reach that accessor.
    type Slots = Record<string, unknown>;

    const proto = Object.prototype as unknown as Slots;

    /**
     * Clicks the link with an ambient accessor for `slot` on `Object.prototype`:
     * what its setter saw, the click's outcome, and the bypass flags the
     * navigation got as own keys.
     */
    async function clickUnder(
      target: Router,
      props: LinkProps,
      slot: string | undefined,
      {
        withSetter = true,
        value,
      }: { withSetter?: boolean; value?: unknown } = {},
    ): Promise<{ seen: unknown[]; outcome: string; flags: Slots }> {
      const navigate = vi.spyOn(target, "navigate");
      const link = mountLink(target, props);
      const seen: unknown[] = [];

      if (slot !== undefined) {
        Object.defineProperty(proto, slot, {
          configurable: true,
          get: (): unknown => value,
          ...(withSetter && {
            set: (written: unknown): void => {
              seen.push(written);
            },
          }),
        });
      }

      let outcome = "navigated";

      try {
        fireEvent.click(link);
        await navigate.mock.results[0]?.value;
      } catch (error) {
        outcome = (error as { code?: string }).code ?? String(error);
      } finally {
        if (slot !== undefined) {
          delete proto[slot];
        }
      }

      const opts = navigate.mock.calls[0]?.[3] ?? {};
      const own = (key: string): unknown =>
        Object.getOwnPropertyDescriptor(opts, key)?.value;

      return {
        seen,
        outcome,
        flags: { force: own("force"), hashChange: own("hashChange") },
      };
    }

    describe("the fragment slot", () => {
      const ROUTES: Route[] = [
        { name: "a", path: "/a" },
        { name: "b", path: "/b" },
      ];

      it.each([
        ["an ambient setter never sees it", true],
        ["a getter-only ambient slot does not make the click throw", false],
      ] as const)("%s", async (_, withSetter) => {
        const target = await startedRouter(ROUTES, "/a");
        const run = await clickUnder(
          target,
          { routeName: "b", hash: "SECTION" },
          "hash",
          { withSetter },
        );

        expect({
          seen: run.seen,
          outcome: run.outcome,
          at: target.getState()?.name,
        }).toStrictEqual({ seen: [], outcome: "navigated", at: "b" });
      });
    });

    describe("the bypass flags (#3040)", () => {
      // On `/b`, a link naming no query takes the value arm; `[]` prints no key
      // on `b`, so a link carrying it takes the path arm. Both add the bypass.
      const ROUTES: Route[] = [
        { name: "a", path: "/a" },
        { name: "b", path: "/b?tags" },
      ];
      const ARMS: [string, SearchParams | undefined][] = [
        ["the value arm", undefined],
        ["the path arm", { tags: [] }],
      ];
      const BYPASSED = {
        seen: [],
        outcome: "navigated",
        flags: { force: true, hashChange: true },
      };

      const linkTo = (search: SearchParams | undefined): LinkProps =>
        search === undefined
          ? { routeName: "b", hash: "SECTION" }
          : { routeName: "b", routeSearch: search, hash: "SECTION" };

      describe.each(["force", "hashChange"])("the `%s` slot", (slot) => {
        it.each(ARMS)(
          "%s: an ambient setter never sees it",
          async (_, search) => {
            const target = await startedRouter(ROUTES, "/b");

            await expect(
              clickUnder(target, linkTo(search), slot),
            ).resolves.toStrictEqual(BYPASSED);
          },
        );

        it.each(ARMS)(
          "%s: a getter-only ambient slot does not make the click throw",
          async (_, search) => {
            const target = await startedRouter(ROUTES, "/b");

            await expect(
              clickUnder(target, linkTo(search), slot, {
                withSetter: false,
              }),
            ).resolves.toStrictEqual(BYPASSED);
          },
        );
      });

      it.each(ARMS)(
        "CONTROL — %s: with no ambient member the bypass lands",
        async (_, search) => {
          const target = await startedRouter(ROUTES, "/b");

          await expect(
            clickUnder(target, linkTo(search), undefined),
          ).resolves.toStrictEqual(BYPASSED);
        },
      );

      // A falsy `reload` or `force` of the link's own options does not take the
      // navigation past `SAME_STATES`, so the path arm still re-commits the page.
      it.each([
        ["reload", false],
        ["force", false],
        ["reload", 0],
        ["force", ""],
      ] as const)(
        "the path arm: the link's own falsy `%s` (%j) still gets the bypass",
        async (slot, value) => {
          const target = await startedRouter(ROUTES, "/b");

          await expect(
            clickUnder(
              target,
              {
                ...linkTo({ tags: [] }),
                routeOptions: { [slot]: value },
              },
              undefined,
            ),
          ).resolves.toStrictEqual(BYPASSED);
        },
      );

      // A truthy one does, and core does not refuse the link: the click
      // navigates as the link wrote it, without the bypass.
      it.each(["reload", "force"])(
        "the path arm: the link's own truthy `%s` navigates as written",
        async (slot) => {
          const target = await startedRouter(ROUTES, "/b");
          const run = await clickUnder(
            target,
            {
              ...linkTo({ tags: [] }),
              routeOptions: { [slot]: true },
            },
            undefined,
          );

          expect(run).toStrictEqual({
            seen: [],
            outcome: "navigated",
            flags: {
              force: slot === "force" ? true : undefined,
              hashChange: undefined,
            },
          });
        },
      );

      // Core reads the caller's `reload` and `force` as own keys, and so does
      // the path arm: an ambient member is not the caller's.
      it.each(["force", "reload"])(
        "the path arm: an ambient truthy `%s` is not the caller's",
        async (slot) => {
          const target = await startedRouter(ROUTES, "/b");

          await expect(
            clickUnder(target, linkTo({ tags: [] }), slot, {
              withSetter: false,
              value: true,
            }),
          ).resolves.toStrictEqual(BYPASSED);
        },
      );
    });
  });

  // The link names another page than the one the router shows at its URL. It
  // opens that page with the fragment; re-committing the page shown would leave
  // the page the link names closed to it.
  describe("<Link hash> to another page of the URL the router shows (#3320)", () => {
    const REPORT: Route = { name: "report", path: "/report" };

    it.each([
      {
        from: "an index route to its parent",
        routes: [
          {
            name: "users",
            path: "/users",
            children: [{ name: "index", path: "/" }],
          },
        ],
        at: "/users",
        shown: "users.index",
        opens: "users",
      },
      {
        from: "the 404 to a route added after it",
        routes: [],
        at: "/report",
        shown: UNKNOWN_ROUTE,
        opens: "report",
      },
      {
        from: "a catch-all to a route added after it",
        routes: [{ name: "missing", path: "/*rest" }],
        at: "/report",
        shown: "missing",
        opens: "report",
      },
    ])("from $from", async ({ routes, at, shown, opens }) => {
      const target = await startedRouter(routes, at, {}, true);

      expect(target.getState()?.name).toBe(shown);

      getRoutesApi(target).add([REPORT]);

      await expect(
        clickOutcome(target, { routeName: opens, hash: "part" }),
      ).resolves.toBe("navigated");

      expect(target.getState()).toMatchObject({
        name: opens,
        path: at,
        context: { url: { hash: "part", hashChanged: true } },
      });
      expect(location.pathname + location.hash).toBe(`${at}#part`);
    });
  });

  describe("<Link> whose href cannot be built (#2853)", () => {
    const failure = new Error("a callback's own");
    const boom = (): never => {
      throw failure;
    };

    const ROUTES: Route[] = [
      { name: "home", path: "/" },
      { name: "item", path: "/item/:id?q" },
      // A callback: registration refuses a static forward nothing fills (#2572).
      { name: "toItem", path: "/to-item", forwardTo: () => "item" },
      { name: "forward", path: "/forward", forwardTo: boom },
      { name: "toForward", path: "/to-forward", forwardTo: "forward" },
      { name: "encoder", path: "/encoder/:id", encodeParams: boom },
      { name: "toEncoder", path: "/to-encoder/:id", forwardTo: "encoder" },
      { name: "open", path: "/open" },
      { name: "toOpen", path: "/to-open", forwardTo: "open" },
      { name: "list", path: "/list?tab" },
      { name: "toList", path: "/to-list", forwardTo: "list" },
      {
        name: "users",
        path: "/users",
        children: [{ name: "view", path: "/:id" }],
      },
    ];

    /** A started router whose interceptor throws for "open" and mis-channels "list". */
    async function routerOf(urlPlugin: boolean): Promise<Router> {
      const target = await startedRouter(ROUTES, "/", {}, urlPlugin);

      getPluginApi(target).addInterceptor("forwardState", (next, n, p, s) => {
        const state = next(n, p, s);

        if (state.name === "open") {
          return boom();
        }

        return state.name === "list"
          ? { ...state, params: { ...state.params, tab: "a" } }
          : state;
      });

      return target;
    }

    /**
     * What one render of the link gives: its `href` and what the console
     * printed. The console formats its arguments as Node's does and throws what
     * that throws: a stub that ignores them prints any error.
     */
    function mounted(
      target: Router,
      props: LinkProps,
    ): { href: string | null; printed: unknown[][] } {
      const printed: unknown[][] = [];

      vi.spyOn(console, "error").mockImplementation((...line: unknown[]) => {
        format(...line);
        printed.push(line);
      });

      return {
        href: mountLink(target, props, false).getAttribute("href"),
        printed,
      };
    }

    const unbuilt = (name: string): string =>
      `[real-router] The href of route "${name}" could not be built. The element will render without an href attribute.`;
    const notDefined = (name: string): string =>
      `[real-router] Route "${name}" is not defined. The element will render without an href attribute.`;

    const id = { id: "1" };

    /** A callback on the way to the href throws, on the route or on its target. */
    const THROWS: readonly (readonly [string, LinkProps])[] = [
      ["forwardTo", { routeName: "forward" }],
      ["forwardTo of an alias's target", { routeName: "toForward" }],
      ["an interceptor", { routeName: "open" }],
      ["an interceptor, on an alias's target", { routeName: "toOpen" }],
      ["encodeParams", { routeName: "encoder", routeParams: id }],
      [
        "encodeParams of an alias's target",
        { routeName: "toEncoder", routeParams: id },
      ],
    ];

    /** Core refuses the channels, and the message says why. */
    const REFUSALS: readonly (readonly [string, LinkProps, string])[] = [
      [
        "a path param nobody gave (#725)",
        { routeName: "item" },
        "Missing required param 'id'",
      ],
      [
        "a path param an alias's target lacks",
        { routeName: "toItem" },
        "Missing required param 'id'",
      ],
      [
        "a path param of a nested route",
        { routeName: "users.view" },
        "Missing required param 'id'",
      ],
      [
        "a query key in the params bag (#1572)",
        { routeName: "item", routeParams: { id: "1", q: "x" } },
        "declares `q` as a query param",
      ],
      [
        "an interceptor's query key in the params bag",
        { routeName: "list" },
        "declares `tab` as a query param",
      ],
      [
        "the same on an alias's target",
        { routeName: "toList" },
        "declares `tab` as a query param",
      ],
    ];

    it("CONTROL — the tables have not shrunk", () => {
      expect(THROWS).toHaveLength(6);
      expect(REFUSALS).toHaveLength(6);
    });

    describe.each([
      ["no URL plugin", false],
      ["browser-plugin", true],
    ])("%s", (_config, urlPlugin) => {
      it.each(THROWS)(
        "%s throws: no href, and one line with the error",
        async (_callback, props) => {
          const result = mounted(await routerOf(urlPlugin), props);

          expect(result).toStrictEqual({
            href: null,
            printed: [[unbuilt(props.routeName!), failure]],
          });
          expect(result.printed[0][1]).toBe(failure);
        },
      );

      it.each(REFUSALS)(
        "%s: no href, and one line with core's refusal",
        async (_refusal, props, message) => {
          const { href, printed } = mounted(await routerOf(urlPlugin), props);

          expect(href).toBeNull();
          expect(printed).toStrictEqual([
            [unbuilt(props.routeName!), expect.any(Error)],
          ]);
          expect(String(printed[0][1])).toContain(message);
        },
      );

      it.each(["nope", "users.nope", "nope.view"])(
        "%s is in no table: no href, and the line says so",
        async (routeName) => {
          expect(
            mounted(await routerOf(urlPlugin), { routeName }),
          ).toStrictEqual({
            href: null,
            printed: [[notDefined(routeName)]],
          });
        },
      );

      // A server render is a Node process, and its console throws on such an
      // error: the link renders, and the line goes out with what it threw.
      it("an error the console cannot print: one line, and the render goes on", async () => {
        const { proxy, revoke } = Proxy.revocable({}, {});
        const target = await routerOf(urlPlugin);

        revoke();
        getRoutesApi(target).update("encoder", {
          encodeParams: () => {
            throw new Error("unprintable", { cause: proxy });
          },
        });

        expect(
          mounted(target, { routeName: "encoder", routeParams: id }),
        ).toStrictEqual({
          href: null,
          printed: [[unbuilt("encoder"), expect.any(TypeError)]],
        });
      });

      it("CONTROL — a link whose href builds says nothing", async () => {
        expect(
          mounted(await routerOf(urlPlugin), {
            routeName: "toItem",
            routeParams: id,
          }),
        ).toStrictEqual({ href: "/item/1", printed: [] });
      });
    });

    // Core reads no table of a router it did not build, so the line does not
    // say the route is missing from it.
    it("a Router-shaped double that throws: no href, and one line with the error", () => {
      const stub = {
        getState: () => undefined,
        subscribe: () => () => {},
        isActiveRoute: () => false,
        buildPath: boom,
      } as unknown as Router;

      expect(mounted(stub, { routeName: "home" })).toStrictEqual({
        href: null,
        printed: [[unbuilt("home"), failure]],
      });
    });
  });

  describe("<Link> under a Router-shaped double", () => {
    // An application's own tests can hand the provider a stub that is not a
    // router core built. The link renders the literal path and says nothing:
    // the diagnostic speaks for a router core cannot read.
    async function stubOver(): Promise<{ stub: Router; real: Router }> {
      const real = await startedRouter(
        [
          { name: "home", path: "/" },
          { name: "old", path: "/old", forwardTo: "home" },
          { name: "other", path: "/other" },
        ],
        "/",
      );
      const stub = {
        getState: () => real.getState(),
        subscribe: real.subscribe,
        buildPath: real.buildPath,
        isActiveRoute: real.isActiveRoute,
        navigate: vi.fn(async () => real.getState()),
      } as unknown as Router;

      return { stub, real };
    }

    it("renders the literal href, and reports nothing", async () => {
      const { stub } = await stubOver();
      const error = vi.spyOn(console, "error");
      const href = mountLink(stub, { routeName: "old" }).getAttribute("href");

      expect({ href, reported: error.mock.calls }).toStrictEqual({
        href: "/old",
        reported: [],
      });
    });

    // The page's path cannot be compared with one the double cannot print
    // through core, so a link to another page navigates as written.
    it("a click on a link to another page navigates as the link wrote it", async () => {
      const { stub } = await stubOver();

      fireEvent.click(mountLink(stub, { routeName: "other", hash: "x" }));

      expect(vi.mocked(stub.navigate).mock.calls).toStrictEqual([
        ["other", {}, undefined, { hash: "x" }],
      ]);
    });
  });

  describe("<Link> href and click — the props a consumer combines", () => {
    const ROUTES: Route[] = [
      { name: "home", path: "/" },
      { name: "item", path: "/item/:id?q" },
      { name: "list", path: "/list?lang" },
    ];

    // `LinkProps` refuses the mix in the type; a spread from untyped code
    // still reaches the component.
    it.each<[string, Partial<LinkProps>]>([
      ["routeParams", { routeParams: { id: "1" } }],
      ["routeSearch", { routeSearch: { q: "x" } }],
    ])("a `to` beside %s warns, and `to` wins", async (_, extra) => {
      const target = await startedRouter(ROUTES, "/item/1");
      const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
      const props = { to: { name: "home" }, ...extra } as unknown as LinkProps;
      const href = mountLink(target, props).getAttribute("href");

      expect({ href, warned: warn.mock.calls.length > 0 }).toStrictEqual({
        href: "/",
        warned: true,
      });
    });

    it("prints the search a forwardState interceptor adds", async () => {
      const target = await startedRouter(ROUTES, "/");

      getPluginApi(target).addInterceptor("forwardState", (next, n, p, s) => {
        const state = next(n, p, s);

        return n === "list"
          ? { ...state, search: { ...state.search, lang: "en" } }
          : state;
      });

      expect(
        mountLink(target, { routeName: "list" }).getAttribute("href"),
      ).toBe("/list?lang=en");
    });

    it.each<[string, LinkProps, boolean, string]>([
      ["without a URL plugin", { routeName: "blank" }, false, "/"],
      [
        "without a URL plugin, with a query",
        { routeName: "blank", routeSearch: { tab: "x" } },
        false,
        "/?tab=x",
      ],
      ["under browser-plugin", { routeName: "blank" }, true, "/"],
      [
        "under browser-plugin, with a hash",
        { routeName: "blank", hash: "features" },
        true,
        "/#features",
      ],
    ])(
      "%s, leads to the address of a page declared with an empty path (#3518)",
      async (_case, props, urlPlugin, href) => {
        const target = await startedRouter(
          [{ name: "blank", path: "" }],
          "/",
          {},
          urlPlugin,
        );

        expect(mountLink(target, props).getAttribute("href")).toBe(href);
      },
    );

    // The not-found page prints the path it is given, and a link gives it none.
    it("renders no href for a route that prints an empty path, and says why", async () => {
      const target = await startedRouter(ROUTES, "/");
      const error = vi.spyOn(console, "error").mockImplementation(() => {});
      const anchor = mountLink(target, { routeName: UNKNOWN_ROUTE });

      expect({
        href: anchor.hasAttribute("href"),
        said: error.mock.calls.some(([message]) =>
          String(message).includes(
            `Route "${UNKNOWN_ROUTE}" yielded an empty path`,
          ),
        ),
      }).toStrictEqual({ href: false, said: true });
    });

    it("a link to the page without a hash keeps the page's fragment", async () => {
      history.replaceState(null, "", "/list#top");

      const target = await startedRouter(ROUTES, "/list#top", {}, true);

      await expect(clickOutcome(target, { routeName: "list" })).resolves.toBe(
        "SAME_STATES",
      );
      expect(location.pathname + location.hash).toBe("/list#top");
    });

    // The memo compares the bags key by key: a key that leaves while another
    // arrives keeps the count and still changes the link.
    it("follows a routeSearch whose key changes while the count stays", async () => {
      const target = await startedRouter(ROUTES, "/");
      const link = (search: SearchParams): React.JSX.Element => (
        <RouterProvider router={target}>
          <Link data-testid="link" routeName="list" routeSearch={search}>
            link
          </Link>
        </RouterProvider>
      );
      const { rerender } = render(link({ page: undefined }));

      rerender(link({ lang: "en" }));

      expect(screen.getByTestId("link").getAttribute("href")).toBe(
        "/list?lang=en",
      );
    });

    // A provider can render before `start()` resolves: the link has no page to
    // compare with, so it navigates as written, and core refuses it.
    it("a click before the router starts navigates as the link wrote it", async () => {
      router = createRouter(ROUTES);

      await expect(
        clickOutcome(router, { routeName: "list", hash: "top" }),
      ).resolves.toBe("NOT_STARTED");
    });

    it("an active link whose active class is blank renders no class", async () => {
      const target = await startedRouter(ROUTES, "/list");

      expect(
        mountLink(target, {
          routeName: "list",
          activeClassName: " ",
        }).hasAttribute("class"),
      ).toBe(false);
    });

    it("an active link adds each active token once", async () => {
      const target = await startedRouter(ROUTES, "/list");

      expect(
        mountLink(target, {
          routeName: "list",
          className: "nav",
          activeClassName: "on on",
        }).className,
      ).toBe("nav on");
    });
  });
});
