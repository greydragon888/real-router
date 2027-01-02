import { fc, test } from "@fast-check/vitest";
import { createRouter, UNKNOWN_ROUTE } from "@real-router/core";
import { getRoutesApi } from "@real-router/core/api";
import { describe, expect } from "vitest";

import { browserPluginFactory } from "@real-router/browser-plugin";

import { NUM_RUNS } from "./helpers";

import type { Route, Router } from "@real-router/core";

/**
 * #3320 class guard: the router can show a page its address does not open, and
 * no event within the document at that address takes the page off the screen —
 * whatever entries scripts put there, before the page came or after it, and
 * however the user walks them. An entry the user steps onto becomes the page's.
 * It runs on jsdom's own history.
 */

const HOME: Route = { name: "home", path: "/" };
const REPORT: Route = { name: "report", path: "/reports/:id" };
const USERS: Route = {
  name: "users",
  path: "/users",
  children: [{ name: "index", path: "/" }],
};

/** Shows a page: its address, and the route the router is left on. */
const PAGES = {
  "the page of the address": {
    url: "/reports/q3",
    routes: [REPORT],
    show: () => undefined,
    shown: "report",
  },
  "the 404 that page showed in its place": {
    url: "/reports/q3",
    routes: [REPORT],
    show: (router: Router) => router.navigateToNotFound(),
    shown: UNKNOWN_ROUTE,
  },
  "the 404 of an address whose route came after it": {
    url: "/reports/q3",
    routes: [],
    show: (router: Router) => {
      getRoutesApi(router).add([REPORT]);
    },
    shown: UNKNOWN_ROUTE,
  },
  "the parent of an index route": {
    url: "/users",
    routes: [USERS],
    show: (router: Router) => router.navigate("users"),
    shown: "users",
  },
} as const;

type PageName = keyof typeof PAGES;

const arbPage = fc.constantFrom(...(Object.keys(PAGES) as PageName[]));

/** What a script of the page writes on an entry. */
const STATES = {
  nothing: () => null,
  "a state of its own": () => ({ dialog: true }),
  "the state of the page with its own": () => ({
    ...(globalThis.history.state as object | null),
    dialog: true,
  }),
} as const;

type StateName = keyof typeof STATES;

interface Write {
  readonly how: "pushState" | "replaceState";
  readonly writes: StateName;
}

type Step =
  | Write
  | { readonly how: "go"; readonly delta: number }
  | { readonly how: "link to #" };

const arbWrite: fc.Arbitrary<Write> = fc.record({
  how: fc.constantFrom("pushState" as const, "replaceState" as const),
  writes: fc.constantFrom(...(Object.keys(STATES) as StateName[])),
});

const arbStep: fc.Arbitrary<Step> = fc.oneof(
  arbWrite,
  {
    weight: 2,
    arbitrary: fc.record({
      how: fc.constant("go" as const),
      delta: fc.constantFrom(-2, -1, 1, 2),
    }),
  },
  fc.constant({ how: "link to #" as const }),
);

const settle = async (): Promise<void> => {
  for (let i = 0; i < 4; i++) {
    await new Promise((resolve) => {
      setTimeout(resolve, 0);
    });
  }
};

function clickPlaceholder(): void {
  const link = document.createElement("a");

  link.href = "#";
  document.body.append(link);
  link.click();
  link.remove();
}

describe("a page at its own address — browser-plugin (#3320)", () => {
  test.prop(
    [
      arbPage,
      fc.array(arbWrite, { maxLength: 2 }),
      fc.array(arbStep, { minLength: 1, maxLength: 6 }),
    ],
    { numRuns: NUM_RUNS.fast },
  )("no event within the document replaces it", async (page, before, steps) => {
    const { url, routes, show, shown } = PAGES[page];

    // This run's first entry; earlier runs' entries stay behind it.
    globalThis.history.pushState(null, "", url);

    const router = createRouter([HOME, ...routes], { allowNotFound: true });

    router.usePlugin(browserPluginFactory());
    await router.start();

    // The entries of the address, and the one the browser stands on. The page
    // takes the entry it finds there.
    let last = 0;

    for (const { how, writes } of before) {
      globalThis.history[how](STATES[writes](), "");
      last += how === "pushState" ? 1 : 0;
    }

    let index = last;

    await show(router);

    try {
      for (const step of steps) {
        switch (step.how) {
          case "go": {
            if (index + step.delta < 0 || index + step.delta > last) {
              continue;
            }

            index += step.delta;
            globalThis.history.go(step.delta);

            break;
          }
          case "link to #": {
            clickPlaceholder();
            index++;
            last = index;

            break;
          }
          case "pushState": {
            globalThis.history.pushState(STATES[step.writes](), "");
            index++;
            last = index;

            break;
          }
          case "replaceState": {
            globalThis.history.replaceState(STATES[step.writes](), "");
          }
        }

        await settle();

        expect({
          page: router.getState()?.name,
          path: router.getState()?.path,
          bar: globalThis.location.pathname,
        }).toStrictEqual({ page: shown, path: url, bar: url });

        // A script's write keeps the state it was given.
        if (step.how === "go" || step.how === "link to #") {
          expect(globalThis.history.state).toMatchObject({ name: shown });
        }
      }
    } finally {
      router.stop();
    }
  });
});
