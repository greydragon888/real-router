import { fc, test } from "@fast-check/vitest";
import { createRouter } from "@real-router/core";
import { describe, expect } from "vitest";

import { MockNavigation } from "../helpers/mockNavigation";
import { navigationPluginOver } from "../helpers/testUtils";
import { NUM_RUNS } from "./helpers";

import type { Route, Router } from "@real-router/core";

/**
 * #3354 class guard: a sequence of navigations takes the focus off the field it
 * was made from exactly when one of them would have loaded a document or is a
 * link to a part of the page, however they overlap and whatever the guards
 * answer. The browser resets the focus after that one, or after the write that
 * ends it before; and the navigation that follows the sequence leaves the focus
 * where it is.
 *
 * A traversal that ends a link gives it no reset, and the plugin returns by
 * one from a link the router refuses. So a sequence with links holds no Back,
 * and the router refuses nothing before the last of them. The mock models the
 * reset alone, and not the focus a scroll to a fragment takes along.
 */

const ORIGIN = "http://localhost";

const tasks = async (count: number): Promise<void> => {
  for (let i = 0; i < count; i++) {
    await new Promise((resolve) => {
      setTimeout(resolve, 0);
    });
  }
};

const settle = (): Promise<void> => tasks(8);

let visits = 0;

const ROUTES: Route[] = [
  { name: "home", path: "/home" },
  { name: "list", path: "/list?q" },
  { name: "old", path: "/old", forwardTo: "home" },
  { name: "closed", path: "/closed", canActivate: () => () => false },
  {
    name: "slow",
    path: "/slow",
    // Longer than a press of the user takes to start a navigation.
    canActivate: () => async () => {
      await tasks(3);

      return true;
    },
  },
  { name: "login", path: "/login?visit" },
  {
    name: "admin",
    path: "/admin",
    canActivate: (router) => () => {
      visits += 1;
      // A redirect to the page the router shows would be no navigation, and
      // the link would be refused.
      void router.navigate("login", {}, { visit: String(visits) });

      return false;
    },
  },
];

interface Stand {
  readonly router: Router;
  readonly mock: MockNavigation;
}

interface Step {
  /** Whether browser-plugin would load a document, or go to a part of the page. */
  readonly loads: boolean;
  readonly make: (at: Stand) => Promise<void> | undefined;
  readonly text: string;
}

const arbOpenPath = fc.constantFrom(
  "/home",
  "/home#part",
  "/list",
  "/list#part",
  "/list?q=1",
  "/old",
  "/nowhere",
);
const arbGuardedPath = fc.constantFrom("/slow", "/closed", "/admin");

/** The user presses the link, or a script calls its `click()`. */
const link = (path: string, byUser: boolean): Step => ({
  loads: true,
  make: ({ mock }) => {
    const click = (): void => {
      mock
        .clickLink(ORIGIN + path, document.body)
        .committed.catch(() => undefined);
    };

    if (byUser) {
      return mock.byUser(click);
    }

    click();

    return;
  },
  text: `link ${path}${byUser ? " by the user" : ""}`,
});

/**
 * A link the router takes. One that a guard redirects comes often: a write
 * that ends the redirect's in turn makes a chain. So does one a guard holds:
 * the next press ends it.
 */
const arbLink: fc.Arbitrary<Step> = fc
  .tuple(
    fc.oneof(
      { weight: 1, arbitrary: fc.constant("/admin") },
      { weight: 2, arbitrary: fc.constant("/slow") },
      {
        weight: 2,
        arbitrary: fc.constantFrom(
          "/home",
          "/home#part",
          "/list",
          "/list#part",
          "/list?q=1",
          "/old",
        ),
      },
    ),
    fc.boolean(),
  )
  .map(([path, byUser]) => link(path, byUser));

const arbRefusedLink = fc
  .boolean()
  .map((byUser): Step => link("/closed", byUser));

/** What the History API writes: a URL, by a script of the page. */
const historyWrites = (
  arbPath: fc.Arbitrary<string>,
): fc.Arbitrary<Omit<Step, "loads">> =>
  fc.oneof(
    arbPath.map((path) => ({
      make: ({ mock }: Stand): undefined => {
        mock.historyPushState(ORIGIN + path).committed.catch(() => undefined);
      },
      text: `pushState ${path}`,
    })),
    arbPath.map((path) => ({
      make: ({ mock }: Stand): undefined => {
        mock
          .historyReplaceState(ORIGIN + path)
          .committed.catch(() => undefined);
      },
      text: `replaceState ${path}`,
    })),
  );

const writes = (...names: string[]): fc.Arbitrary<Step> =>
  fc
    .oneof(
      fc.constantFrom(...names).map((name) => ({
        make: ({ router }: Stand): undefined => {
          router.navigate(name).catch(() => undefined);
        },
        text: `navigate ${name}`,
      })),
      fc.nat({ max: 9 }).map((q) => ({
        make: ({ router }: Stand): undefined => {
          router.replaceHistoryState("list", {}, { q: String(q) });
        },
        text: `replaceHistoryState q=${q}`,
      })),
      historyWrites(arbOpenPath),
    )
    .map((step) => ({ ...step, loads: false }));

const arbTakenWrite = writes("home", "list", "old", "slow");
const arbWrite = writes("home", "list", "old", "slow", "closed");

const arbReturn: fc.Arbitrary<Step> = fc
  .oneof(
    historyWrites(arbGuardedPath),
    fc.nat({ max: 5 }).map((pick) => ({
      make: ({ mock }: Stand): undefined => {
        const entries = mock.entries();

        mock
          .traverseTo(entries[pick % entries.length].key)
          .committed.catch(() => undefined);
      },
      text: `traverseTo #${pick}`,
    })),
  )
  .map((step) => ({ ...step, loads: false }));

/** How long the next navigation waits: some microtasks, or a task. */
const arbGap = fc.oneof(
  { weight: 4, arbitrary: fc.nat({ max: 6 }) },
  { weight: 1, arbitrary: fc.constant("task" as const) },
);

type Sequence = [Step, number | "task"][];

const sequence = (
  arbStep: fc.Arbitrary<Step>,
  minLength: number,
  maxLength: number,
): fc.Arbitrary<Sequence> =>
  fc.array(fc.tuple(arbStep, arbGap), { minLength, maxLength });

/** Navigations the router takes, then a link of any kind, then writes. */
const arbWithLinks: fc.Arbitrary<Sequence> = fc
  .tuple(
    sequence(fc.oneof(arbLink, arbTakenWrite), 0, 3),
    fc.tuple(
      fc.oneof(
        { weight: 3, arbitrary: arbLink },
        { weight: 1, arbitrary: arbRefusedLink },
      ),
      arbGap,
    ),
    sequence(arbWrite, 0, 3),
  )
  .map(([before, last, after]) => [...before, last, ...after]);

const wait = async (gap: number | "task"): Promise<void> => {
  if (gap === "task") {
    await tasks(1);

    return;
  }

  for (let i = 0; i < gap; i++) {
    await Promise.resolve();
  }
};

describe("the focus after a sequence of navigations — navigation-plugin (#3354)", () => {
  test.prop(
    [
      fc.oneof(
        { weight: 2, arbitrary: arbWithLinks },
        { weight: 1, arbitrary: sequence(fc.oneof(arbWrite, arbReturn), 1, 5) },
      ),
      fc.boolean(),
    ],
    { numRuns: NUM_RUNS.fast },
  )(
    "leaves the field exactly when one of them would load a document or goes to a part of the page, and once",
    async (steps, precommit) => {
      const mock = new MockNavigation(`${ORIGIN}/home`);

      mock.deferTraversals();

      if (!precommit) {
        mock.disablePrecommit();
      }

      const router = createRouter(ROUTES, { allowNotFound: true });

      router.usePlugin(navigationPluginOver(mock));

      const field = document.createElement("input");
      const part = document.createElement("section");

      part.id = "part";
      document.body.append(field, part);

      try {
        await router.start("/home");
        await settle();
        field.focus();

        for (const [{ make }, gap] of steps) {
          const started = make({ router, mock });

          if (started) {
            await started;
          }

          await wait(gap);
        }

        await settle();

        const loads = steps.some(([step]) => step.loads);

        expect(document.activeElement).toBe(loads ? document.body : field);

        field.focus();
        router.replaceHistoryState("list", {}, { q: "last" });
        await settle();

        expect(document.activeElement).toBe(field);
      } finally {
        router.stop();
        field.remove();
        part.remove();
      }
    },
  );
});
