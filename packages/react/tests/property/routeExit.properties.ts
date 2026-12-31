// @vitest-environment jsdom

// packages/react/tests/property/routeExit.properties.ts

/**
 * `useRouteExit` in the pages of an application: a page hears the navigations
 * that leave its route, and no other (#3375) but the way back to it (#3484).
 */

import { test, fc } from "@fast-check/vitest";
import {
  createRouter,
  errorCodes,
  RouterError,
  UNKNOWN_ROUTE,
} from "@real-router/core";
import { act, cleanup, configure, render } from "@testing-library/react";
import {
  createElement as h,
  Fragment,
  lazy,
  Suspense,
  useEffect,
  useLayoutEffect,
  useState,
} from "react";
import { afterEach, describe, expect } from "vitest";

import {
  RouterProvider,
  RouteView,
  useRoute,
  useRouteExit,
} from "@real-router/react";

import { NUM_RUNS } from "./helpers";

import type { State } from "@real-router/core";
import type { ReactElement, ReactNode } from "react";

/** The pages that make up each route. */
const PAGES_OF: Record<string, readonly string[]> = {
  a: ["a"],
  b: ["b"],
  c: ["c"],
  users: ["users", "index"],
  "users.list": ["users", "list"],
  "users.list.edit": ["edit"],
  "users.view": ["users", "view"],
  [UNKNOWN_ROUTE]: ["404"],
};
const ROUTES = Object.keys(PAGES_OF);
const PAGES = [...new Set(Object.values(PAGES_OF).flat())];
const INNER_PAGES = new Set(Object.values(PAGES_OF).map(([, inner]) => inner));

const arbPage = fc.record({
  keepAlive: fc.boolean(),
  hasFallback: fc.boolean(),
  opens: fc.constantFrom("at once", "at once", "never", "and redirects to c"),
});

type PageKind = typeof arbPage extends fc.Arbitrary<infer Kind> ? Kind : never;

/**
 * What shows the pages: nested views, the same under a <Suspense> that hides the
 * page that has left until the next one has loaded, or a `switch` of the
 * application, which removes it.
 */
const SHOWN_BY = ["views", "views under a <Suspense>", "a switch"] as const;

type ShownBy = (typeof SHOWN_BY)[number];

const arbApp = fc.record({
  pages: fc.record(Object.fromEntries(PAGES.map((page) => [page, arbPage]))),
  shownBy: fc.constantFrom(...SHOWN_BY),
  isStrict: fc.boolean(),
});

/**
 * The visitor goes to a route, by way of others in the same task as a redirect does
 * (#3484), or a page starts to wait for its data.
 */
const arbStep = fc.oneof(
  {
    weight: 4,
    arbitrary: fc.record({
      go: fc.array(fc.constantFrom(...ROUTES), { minLength: 1, maxLength: 3 }),
    }),
  },
  { weight: 1, arbitrary: fc.record({ wait: fc.constantFrom(...PAGES) }) },
);

type App = typeof arbApp extends fc.Arbitrary<infer Value> ? Value : never;
type Step = typeof arbStep extends fc.Arbitrary<infer Value> ? Value : never;

/** An app whose pages open at once, but for the ones given. */
const appWith = (
  pages: Record<string, Partial<PageKind>>,
  shownBy: ShownBy = "views",
) => ({
  pages: Object.fromEntries(
    PAGES.map((page): [string, PageKind] => [
      page,
      {
        keepAlive: false,
        hasFallback: false,
        opens: "at once",
        ...pages[page],
      },
    ]),
  ),
  shownBy,
  isStrict: false,
});

const Never = lazy(() => new Promise<never>(() => {}));

const view = (nodeName: string, ...slots: ReactElement[]) =>
  h(RouteView, { nodeName, children: h(Fragment, null, ...slots) });

describe("useRouteExit", () => {
  afterEach(() => {
    cleanup();
    configure({ reactStrictMode: true });
  });

  test.prop([arbApp, fc.array(arbStep, { minLength: 2, maxLength: 7 })], {
    numRuns: NUM_RUNS.thorough,
    examples: [
      [appWith({ b: { opens: "and redirects to c" } }), [{ go: ["b"] }]],
      [
        appWith({
          a: { keepAlive: true },
          b: { opens: "and redirects to c" },
        }),
        [{ go: ["b"] }],
      ],
      [
        appWith({ b: { opens: "and redirects to c" } }, "a switch"),
        [{ go: ["b"] }],
      ],
      [
        appWith({ b: { opens: "never" } }, "views under a <Suspense>"),
        [{ go: ["b"] }, { go: ["c"] }],
      ],
      [
        appWith({ view: { opens: "never" } }, "views under a <Suspense>"),
        [{ go: ["users.list"] }, { go: ["users.view"] }, { go: ["c"] }],
      ],
      [
        appWith({ edit: { opens: "never" } }, "views under a <Suspense>"),
        [{ go: ["users.list"] }, { go: ["users.list.edit"] }, { go: ["c"] }],
      ],
      [appWith({ a: { hasFallback: true } }), [{ wait: "a" }, { go: ["c"] }]],
      [
        appWith({ 404: { opens: "never" } }, "views under a <Suspense>"),
        [{ go: [UNKNOWN_ROUTE] }, { go: ["c"] }],
      ],
      ...SHOWN_BY.map((shownBy): [App, Step[]] => [
        appWith({}, shownBy),
        [{ go: ["b", "c"] }],
      ]),
      ...SHOWN_BY.map((shownBy): [App, Step[]] => [
        appWith({}, shownBy),
        [{ go: ["b", "a", "c"] }],
      ]),
      [appWith({ b: { opens: "never" } }), [{ go: ["b"] }, { go: ["c"] }]],
      [
        appWith({ users: { hasFallback: true } }),
        [{ go: ["users.view"] }, { wait: "view" }, { go: ["a", "users.list"] }],
      ],
      // The view inside the section would show page edit's route on page list.
      [
        appWith({ users: { hasFallback: true }, view: { opens: "never" } }),
        [
          { go: ["users.list"] },
          { go: ["users.view"] },
          { go: ["users.list.edit", "users.list"] },
        ],
      ],
      [
        appWith({ users: { hasFallback: true } }),
        [
          { go: ["users.list"] },
          { wait: "users" },
          { go: ["users.list.edit", UNKNOWN_ROUTE, "users.list"] },
        ],
      ],
      [
        appWith({ users: { hasFallback: true }, list: { opens: "never" } }),
        [
          { go: ["users"] },
          { go: ["users.list"] },
          { go: ["a", "users", UNKNOWN_ROUTE, "b"] },
        ],
      ],
    ],
  })(
    "a page hears the navigations that leave its route, and no other but the way back to it",
    async ({ pages, shownBy, isStrict }, steps) => {
      const router = createRouter([
        { name: "a", path: "/a" },
        { name: "b", path: "/b" },
        { name: "c", path: "/c" },
        {
          name: "users",
          path: "/users",
          children: [
            {
              name: "list",
              path: "/list",
              children: [{ name: "edit", path: "/edit" }],
            },
            { name: "view", path: "/view" },
          ],
        },
      ]);
      /** The pages whose effects React has run and not cleaned up. */
      const mounted = new Set<string>();
      /** The same, and the pages that are opening in this commit. */
      const opened = new Set<string>();
      /** The pages that React has neither removed nor hidden, and the views around them. */
      const onScreen = new Set<string>();
      /** The pages that have had their exit since React has shown a route last. */
      const exited = new Set<string>();
      const waits = new Map<string, () => void>();
      /** The pages that wait for something. */
      const waiting = new Set<string>();
      const refusals: unknown[] = [];
      /** For each navigation, the pages that it leaves and the ones that heard it. */
      const leaves: { left: Set<string>; heard: string[] }[] = [];
      /** The visitor goes on: React has not rendered since. */
      let isInOneTask = false;

      const go = (name: string) =>
        router.navigate(name).catch((error: unknown) => {
          if (
            !(error instanceof RouterError) ||
            error.code !== errorCodes.SAME_STATES
          ) {
            refusals.push(error);
          }
        });

      await router.start("/a");
      const isLeft = (
        page: string,
        { name, transition: { from } }: State,
        nextRoute: State,
      ) => {
        if (PAGES_OF[name].includes(page)) {
          return true;
        }

        if (exited.has(page)) {
          if (!PAGES_OF[nextRoute.name].includes(page)) {
            return false;
          }

          // It may wait under a fallback of its own, still in its place in the view.
          if (onScreen.has(INNER_PAGES.has(page) ? "users" : "views")) {
            return true;
          }
        }

        // The router asks no page as it goes to a 404. While the page of the 404 is
        // still loading, the one before it has its exit as the 404 is left. So does,
        // with the next navigation, a page that has sent the visitor on as it opened
        // and is still there.
        return (
          onScreen.has(page) ||
          (name === UNKNOWN_ROUTE &&
            !opened.has("404") &&
            (from === UNKNOWN_ROUTE || PAGES_OF[from!].includes(page)))
        );
      };

      router.subscribeLeave(({ route, nextRoute }) => {
        // Nothing tells the hook which page a `switch` shows, so the one that React
        // is about to remove hears each navigation.
        const hearsAll = shownBy === "a switch" && isInOneTask;
        const left = [...mounted].filter(
          (page) => hearsAll || isLeft(page, route, nextRoute),
        );

        leaves.push({ left: new Set(left), heard: [] });

        for (const page of left) {
          if (!PAGES_OF[nextRoute.name].includes(page)) {
            exited.add(page);
          }
        }
      });

      function Header(): null {
        const { route } = useRoute();

        useLayoutEffect(() => {
          exited.clear();
        }, [route]);

        return null;
      }

      function Page({
        id,
        children,
      }: Readonly<{ id: string; children?: ReactNode }>): ReactElement {
        // Page c is where the redirects end.
        const opens = id === "c" ? "at once" : pages[id].opens;
        const [isWaiting, setIsWaiting] = useState(opens === "never");

        // No effect can say so: React runs none for a page that waits as it opens.
        if (isWaiting) {
          waiting.add(id);
        } else {
          waiting.delete(id);
        }

        useRouteExit(() => {
          leaves.at(-1)!.heard.push(id);
        });
        useLayoutEffect(() => {
          opened.add(id);
          onScreen.add(id);

          if (opens === "and redirects to c") {
            void go("c");
          }

          return () => {
            onScreen.delete(id);
          };
        }, [id, opens]);
        useEffect(() => {
          mounted.add(id);
          waits.set(id, () => {
            setIsWaiting(true);
          });

          return () => {
            mounted.delete(id);
            opened.delete(id);
            waits.delete(id);
          };
        }, [id]);

        return h("section", null, children, isWaiting && h(Never));
      }

      // A page that waits is under a <Suspense>, its own or the one around the
      // views. With none React keeps the page that has left on the screen, and
      // page a, where the application opens, has none before it.
      const fallbackOf = (id: string) =>
        (pages[id].hasFallback || id === "a") && { fallback: "loading" };
      const match = (id: string, segment: string, children?: ReactNode) =>
        h(RouteView.Match, {
          segment,
          keepAlive: pages[id].keepAlive,
          ...fallbackOf(id),
          children: h(Page, { id }, children),
        });

      const notFoundPage = h(Page, { id: "404" });
      const views = view(
        "",
        match("edit", "users.list.edit"),
        match("a", "a"),
        match("b", "b"),
        match("c", "c"),
        match(
          "users",
          "users",
          view(
            "users",
            h(RouteView.Self, {
              ...fallbackOf("index"),
              children: h(Page, { id: "index" }),
            }),
            match("list", "list"),
            match("view", "view"),
          ),
        ),
        h(RouteView.NotFound, {
          children: fallbackOf("404")
            ? h(Suspense, { fallback: "loading" }, notFoundPage)
            : notFoundPage,
        }),
      );

      /** Each page is under a <Suspense> of its own. */
      function Switch(): ReactElement {
        const [page, inner] = PAGES_OF[useRoute().route.name];
        const open = (id: string, children?: ReactNode) =>
          h(
            Suspense,
            { key: id, fallback: "loading" },
            h(Page, { id }, children),
          );

        return open(page, inner && open(inner));
      }

      function BesideViews(): null {
        useLayoutEffect(() => {
          onScreen.add("views");

          return () => {
            onScreen.delete("views");
          };
        }, []);

        return null;
      }

      const apps: Record<ShownBy, ReactElement> = {
        views: h(Fragment, null, h(BesideViews), views),
        "views under a <Suspense>": h(Suspense, null, h(BesideViews), views),
        "a switch": h(Switch),
      };

      configure({ reactStrictMode: isStrict });
      render(
        h(RouterProvider, { router, children: [h(Header), apps[shownBy]] }),
      );

      for (const step of steps) {
        const [page] = PAGES_OF[router.getState()!.name];

        // In a `switch` React keeps the page inside a layout that waits, and
        // nothing tells the hook that the visitor has gone to another one there.
        if (
          shownBy === "a switch" &&
          waiting.has(page) &&
          "go" in step &&
          PAGES_OF[step.go.at(-1)!][0] === page
        ) {
          continue;
        }

        await act(async () => {
          if ("wait" in step) {
            waits.get(step.wait)?.();
          } else {
            isInOneTask = true;

            for (const name of step.go) {
              if (name === UNKNOWN_ROUTE) {
                router.navigateToNotFound("/nowhere");
              } else {
                void go(name);
              }
            }

            isInOneTask = false;
          }
        });

        const open = PAGES_OF[router.getState()!.name];
        // The view inside the section is not told of a route below the page that it
        // shows (#3434), so a section that React keeps comes back from page edit with the
        // page that it had. One that waits, with no fallback of its own, holds it back.
        const isHeldBack =
          open[0] === "users" &&
          pages.users.keepAlive &&
          [...INNER_PAGES].some(
            (page) => waiting.has(page) && !pages[page].hasFallback,
          );

        if (!isHeldBack && open.every((page) => !waiting.has(page))) {
          expect(open.filter((page) => !mounted.has(page))).toStrictEqual([]);
        }
      }

      expect(refusals).toStrictEqual([]);

      for (const { left, heard } of leaves) {
        expect(new Set(heard)).toStrictEqual(left);
        expect(heard).toHaveLength(left.size);
      }

      cleanup();
      router.dispose();
    },
  );
});
