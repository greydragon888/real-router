import { fc, test } from "@fast-check/vitest";
import { createRouter, errorCodes, RouterError } from "@real-router/core";
import { getLifecycleApi } from "@real-router/core/api";
import { describe, expect } from "vitest";

import { PLUGIN_SYNC_INFO } from "../../src/navigation-browser";
import { MockNavigation } from "../helpers/mockNavigation";
import { navigationPluginOver } from "../helpers/testUtils";
import { NUM_RUNS, ROUTES, createPluginRouterWithMock } from "./helpers";

import type { Router } from "@real-router/core";

/**
 * #2740 class guard: a browser navigation the router refuses leaves every
 * entry where it was and the browser on the entry the navigation started from.
 * A refused push adds its own entry, ahead of that one, and nothing else. One
 * a newer router navigation cancels leaves what that navigation's end decides,
 * whenever it ends (#2802); one the browser ends, what has ended it (#3354).
 */

/** How a newer navigation that cancels the browser's one ends. */
const ENDINGS = ["refuses", "cancels quietly", "commits"] as const;

type Ending = (typeof ENDINGS)[number];

const PATHS: Readonly<Record<string, string>> = {
  index: "/",
  home: "/home",
  "users.list": "/users/list",
  "users.view": "/users/view/1",
};
const NAMES = Object.keys(PATHS);
const ORIGIN = "http://localhost";

const routeOf = (url: string): string | undefined =>
  NAMES.find((name) => ORIGIN + PATHS[name] === url);

const settle = async (): Promise<void> => {
  for (let i = 0; i < 5; i++) {
    await new Promise((resolve) => {
      setTimeout(resolve, 0);
    });
  }
};

type Arc = { type: "traverse"; to: number } | { type: "push"; name: string };

const arbArc: fc.Arbitrary<Arc> = fc.oneof(
  fc.record({ type: fc.constant("traverse" as const), to: fc.nat({ max: 9 }) }),
  fc.record({
    type: fc.constant("push" as const),
    name: fc.constantFrom(...NAMES),
  }),
);

/** Every arc from the entry at `index`: a push anywhere, a traversal elsewhere. */
function arcsFrom({ entries, index }: Place): readonly Arc[] {
  return [
    ...NAMES.map((name): Arc => ({ type: "push", name })),
    ...entries.flatMap((_entry, to): Arc[] =>
      to === index ? [] : [{ type: "traverse", to }],
    ),
  ];
}

/** The route the arc leads to. */
function targetOf(arc: Arc, urls: readonly string[]): string | undefined {
  return arc.type === "push" ? arc.name : routeOf(urls[arc.to % urls.length]);
}

function perform(mock: MockNavigation, arc: Arc): void {
  if (arc.type === "push") {
    mock.navigate(ORIGIN + PATHS[arc.name]);
  } else {
    const entries = mock.entries();

    mock.traverseTo(entries[arc.to % entries.length].key);
  }
}

/** The entries after the refusal: a refused push keeps its own entry ahead. */
function expectedUrls(
  arc: Arc,
  before: readonly string[],
  originIndex: number,
): readonly string[] {
  return arc.type === "push"
    ? [...before.slice(0, originIndex + 1), ORIGIN + PATHS[arc.name]]
    : before;
}

function refuse(
  router: Router,
  guard: "leave" | "enter",
  origin: string,
  target: string,
): void {
  const lifecycle = getLifecycleApi(router);

  if (guard === "leave") {
    lifecycle.addDeactivateGuard(origin, () => () => false);
  } else {
    lifecycle.addActivateGuard(target, () => () => false);
  }
}

/** Holds the arc: the guard never answers it, and allows the others. */
function hold(
  router: Router,
  guard: "leave" | "enter",
  origin: string,
  target: string,
): void {
  const lifecycle = getLifecycleApi(router);
  let first = true;
  const once = () => (): boolean | Promise<boolean> => {
    if (!first) {
      return true;
    }

    first = false;

    return new Promise<boolean>(() => {});
  };

  if (guard === "leave") {
    lifecycle.addDeactivateGuard(origin, once);
  } else {
    lifecycle.addActivateGuard(target, once);
  }
}

/**
 * The guard of the newer navigation: it answers at once, or when the
 * returned function is called.
 */
function gate(
  router: Router,
  route: string,
  ending: Ending,
  later: boolean,
): () => void {
  const decide = (): boolean => {
    if (ending === "cancels quietly") {
      throw new RouterError(errorCodes.TRANSITION_CANCELLED);
    }

    return ending === "commits";
  };
  let release = (): void => {};

  getLifecycleApi(router).addActivateGuard(route, () => () => {
    if (!later) {
      return decide();
    }

    return new Promise<boolean>((resolve, reject) => {
      release = () => {
        Promise.resolve().then(decide).then(resolve, reject);
      };
    });
  });

  return () => {
    release();
  };
}

/** A refusal of the arc's first guard call; every later one is allowed. */
function refuseOnce(
  router: Router,
  guard: "leave" | "enter",
  origin: string,
  target: string,
): void {
  const lifecycle = getLifecycleApi(router);
  let first = true;
  const once = () => (): boolean => {
    if (!first) {
      return true;
    }

    first = false;

    return false;
  };

  if (guard === "leave") {
    lifecycle.addDeactivateGuard(origin, once);
  } else {
    lifecycle.addActivateGuard(target, once);
  }
}

/** What ends a navigation of the browser that a guard holds. */
const NEWER = [
  "one the router allows",
  "one it refuses",
  "a file of the server",
  "a stop",
] as const;

interface HistoryEntry {
  readonly url: string;
}

interface Place {
  readonly entries: readonly HistoryEntry[];
  readonly index: number;
}

/** Where the history stands once the browser has performed the arc. */
function follow(arc: Arc, { entries, index }: Place): Place {
  if (arc.type === "traverse") {
    return { entries, index: arc.to % entries.length };
  }

  const url = ORIGIN + PATHS[arc.name];

  // A navigation to the URL of the entry replaces it.
  return entries[index].url === url
    ? { entries, index }
    : { entries: [...entries.slice(0, index + 1), { url }], index: index + 1 };
}

/** The page of `origin` again, after navigations that have led to `place`. */
function returned(origin: HistoryEntry, { entries, index }: Place): Place {
  // A push has dropped the entry of the page: the current one becomes it.
  return entries.includes(origin)
    ? { entries, index: entries.indexOf(origin) }
    : { entries: entries.with(index, origin), index };
}

const paramsOf = (name: string): Record<string, string> =>
  name === "users.view" ? { id: "1" } : {};

async function walk(
  router: Router,
  mock: MockNavigation,
  journey: readonly string[],
  back: number,
): Promise<void> {
  for (const name of journey) {
    // A repeat of the current route is refused as SAME_STATES, and adds none.
    await router.navigate(name, paramsOf(name)).catch(() => undefined);
  }

  const current = mock.currentEntry?.index ?? 0;
  const origin = Math.max(0, current - back);

  if (origin !== current) {
    mock.traverseTo(mock.entries()[origin].key);
    await settle();
  }
}

describe("refused browser navigation — navigation-plugin (#2740)", () => {
  test.prop(
    [
      fc.array(fc.constantFrom(...NAMES), { minLength: 1, maxLength: 5 }),
      fc.nat({ max: 5 }),
      fc.constantFrom("leave" as const, "enter" as const),
      arbArc,
    ],
    { numRuns: NUM_RUNS.fast },
  )(
    "leaves the entries where they were and the browser on the entry it started from",
    async (journey, back, guard, arc) => {
      const { router, mockNav } = createPluginRouterWithMock();

      await router.start();

      try {
        await walk(router, mockNav, journey, back);

        const origin = router.getState()?.name ?? "";
        const originIndex = mockNav.currentEntry?.index ?? -1;
        const before = mockNav.entries().map((entry) => entry.url);
        const target = targetOf(arc, before) ?? "";

        fc.pre(target !== origin);
        refuse(router, guard, origin, target);

        perform(mockNav, arc);
        await settle();

        expect(mockNav.entries().map((entry) => entry.url)).toStrictEqual(
          expectedUrls(arc, before, originIndex),
        );
        expect(mockNav.currentEntry?.index).toBe(originIndex);
        expect(router.getState()?.name).toBe(origin);
      } finally {
        router.stop();
      }
    },
  );

  test.prop(
    [
      fc.array(fc.constantFrom(...NAMES), { minLength: 1, maxLength: 5 }),
      fc.nat({ max: 5 }),
      fc.constantFrom("leave" as const, "enter" as const),
      arbArc,
      fc.nat({ max: 1 }),
      fc.constantFrom(...ENDINGS),
      fc.boolean(),
    ],
    { numRuns: NUM_RUNS.fast },
  )(
    "one a newer router navigation cancels leaves what that navigation's end decides, whenever it ends (#2802)",
    async (journey, back, guard, arc, pick, ending, later) => {
      const { router, mockNav } = createPluginRouterWithMock();

      await router.start();

      try {
        await walk(router, mockNav, journey, back);

        const origin = router.getState()?.name ?? "";
        const originIndex = mockNav.currentEntry?.index ?? -1;
        const before = mockNav.entries().map((entry) => entry.url);
        const target = targetOf(arc, before) ?? "";

        fc.pre(target !== origin);

        const others = NAMES.filter(
          (name) => name !== origin && name !== target,
        );
        const newer = others[pick % others.length];

        hold(router, guard, origin, target);

        const release = gate(router, newer, ending, later);

        perform(mockNav, arc);
        await settle();
        void router.navigate(newer, paramsOf(newer)).catch(() => undefined);
        await settle();
        release();
        await settle();

        const urls = mockNav.entries().map((entry) => entry.url);

        if (ending === "commits") {
          // It writes after the entry the browser's navigation committed.
          const reached = expectedUrls(arc, before, originIndex).slice(
            0,
            arc.type === "push"
              ? originIndex + 2
              : (arc.to % before.length) + 1,
          );

          expect(urls).toStrictEqual([...reached, ORIGIN + PATHS[newer]]);
          expect(mockNav.currentEntry?.index).toBe(reached.length);
          expect(router.getState()?.name).toBe(newer);
        } else {
          expect(urls).toStrictEqual(expectedUrls(arc, before, originIndex));
          expect(mockNav.currentEntry?.index).toBe(originIndex);
          expect(router.getState()?.name).toBe(origin);
        }
      } finally {
        router.stop();
      }
    },
  );

  test.prop(
    [
      fc.array(fc.constantFrom(...NAMES), { minLength: 1, maxLength: 5 }),
      fc.nat({ max: 5 }),
      fc.nat(),
      fc.constantFrom(...NEWER),
      fc.nat(),
      fc.boolean(),
    ],
    { numRuns: NUM_RUNS.fast },
  )(
    "one the browser ends while a guard holds it leaves what has ended it, whoever starts that (#3354)",
    async (journey, back, pickHeld, newer, pickNewer, byUser) => {
      const mock = new MockNavigation("http://localhost/");
      const router = createRouter(ROUTES, { defaultRoute: "home" });
      const refusals: string[] = [];

      router.usePlugin(navigationPluginOver(mock), () => ({
        onTransitionError: (_toState, _fromState, error) => {
          refusals.push((error as RouterError).code);
        },
      }));
      await router.start("/");

      try {
        await walk(router, mock, journey, back);

        const origin = router.getState()?.name ?? "";
        const before: Place = {
          entries: mock.entries().map(({ url }) => ({ url })),
          index: mock.currentEntry?.index ?? -1,
        };
        const urls = before.entries.map(({ url }) => url);
        const leaving = arcsFrom(before).filter(
          (candidate) => targetOf(candidate, urls) !== origin,
        );
        const held = leaving[pickHeld % leaving.length];
        const between = follow(held, before);
        const arcs = arcsFrom(between);
        const arc = arcs[pickNewer % arcs.length];
        const opens =
          newer === "one the router allows" || newer === "one it refuses";
        const after = opens ? follow(arc, between) : between;
        const target = routeOf(after.entries[after.index].url) ?? "";

        refusals.length = 0;

        let asked = 0;

        getLifecycleApi(router).addDeactivateGuard(origin, () => () => {
          asked += 1;

          return asked === 1
            ? new Promise<boolean>(() => {})
            : newer === "one the router allows";
        });
        mock.deferTraversals();
        mock.loadNothing();

        const make = (): void => {
          if (newer === "a stop") {
            mock.stop();
          } else if (newer === "a file of the server") {
            mock.navigate(`${ORIGIN}/files/report`);
          } else if (arc.type === "push") {
            mock.navigate(ORIGIN + PATHS[arc.name]);
          } else {
            mock.go(after.index - between.index);
          }
        };

        perform(mock, held);
        await settle();

        // The browser starts every traversal as it starts the user's.
        if (byUser || (opens && arc.type === "traverse")) {
          await mock.byUser(make);
        } else {
          make();
        }

        await settle();

        // A page the router shows already is left by no guard.
        const allowed =
          newer === "one the router allows" ||
          (newer === "one it refuses" && target === origin);
        const stood = before.entries[before.index];
        const place = allowed ? after : returned(stood, after);
        // A return to the entry it stands on asks the router for nothing.
        const refusal =
          target === origin
            ? after.entries[after.index] !== stood && errorCodes.SAME_STATES
            : newer === "one it refuses" && errorCodes.CANNOT_DEACTIVATE;

        expect({
          urls: mock.entries().map(({ url }) => url),
          index: mock.currentEntry?.index,
          route: router.getState()?.name,
          refusals,
        }).toStrictEqual({
          urls: place.entries.map(({ url }) => url),
          index: place.index,
          route: allowed ? target : origin,
          refusals: refusal ? [refusal] : [],
        });
      } finally {
        router.stop();
      }
    },
  );

  test.prop(
    [
      fc.array(fc.constantFrom(...NAMES), { minLength: 1, maxLength: 5 }),
      fc.nat({ max: 5 }),
      fc.constantFrom("leave" as const, "enter" as const),
      arbArc,
      fc.nat({ max: 3 }),
      fc.boolean(),
    ],
    { numRuns: NUM_RUNS.fast },
  )(
    "a navigation committed while the return travels stands, written where the return lands (#2879)",
    async (journey, back, guard, arc, pick, replace) => {
      const mock = new MockNavigation("http://localhost/");
      const router = createRouter(ROUTES, { defaultRoute: "home" });

      router.usePlugin(navigationPluginOver(mock));
      await router.start("/");

      try {
        await walk(router, mock, journey, back);

        const origin = router.getState()?.name ?? "";
        const before = mock.entries().map((entry) => entry.url);
        const originIndex = mock.currentEntry?.index ?? -1;
        const target = targetOf(arc, before) ?? "";

        fc.pre(target !== origin);

        const others = NAMES.filter((name) => name !== origin);
        const redirect = others[pick % others.length];
        const traverseTo = mock.traverseTo.bind(mock);

        mock.deferTraversals();
        mock.traverseTo = (key, options) => {
          const result = traverseTo(key, options);

          if (options?.info === PLUGIN_SYNC_INFO) {
            void router
              .navigate(redirect, paramsOf(redirect), undefined, { replace })
              .catch(() => undefined);
          }

          return result;
        };
        refuseOnce(router, guard, origin, target);

        perform(mock, arc);
        await settle();

        const left = expectedUrls(arc, before, originIndex);
        const written = ORIGIN + PATHS[redirect];

        expect(mock.entries().map((entry) => entry.url)).toStrictEqual(
          replace
            ? left.with(originIndex, written)
            : [...left.slice(0, originIndex + 1), written],
        );
        expect(mock.currentEntry?.index).toBe(
          replace ? originIndex : originIndex + 1,
        );
        expect(router.getState()?.name).toBe(redirect);
      } finally {
        router.stop();
      }
    },
  );
});
