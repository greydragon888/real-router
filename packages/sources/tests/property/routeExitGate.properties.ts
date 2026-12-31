import { fc, test } from "@fast-check/vitest";
import { createRouter } from "@real-router/core";
import { describe, expect } from "vitest";

import { createRouteExitGate } from "../../src";
import { NAVIGABLE_ROUTE_NAMES, ROUTES } from "./helpers";

import type { RouteExitContext, RouteExitGate } from "../../src";
import type { State } from "@real-router/core";

// A small adapter: each route has a page, and "users" and "admin" have a layout around
// theirs. It shows the route of the router when a step says so, and the router may have
// gone through several by then (#3484).

const task = () => new Promise((resolve) => setTimeout(resolve));

/** An exit, and the route that was on the screen. */
interface Exit extends RouteExitContext {
  on: State;
}

interface Mounted {
  gate: RouteExitGate;
  off: () => void;
  /** The exits before it came. */
  since: number;
  heard: string[];
}

const isIn = (section: string, { name }: State) =>
  `${name}.`.startsWith(`${section}.`);

const print = ({ route, nextRoute }: RouteExitContext) =>
  `${route.name} to ${nextRoute.name}`;

/** Once a page has had its exit, the ones from a route of its own, and to one. */
const exitsOf = (section: string, exits: Exit[]) =>
  exits.filter(
    ({ route, nextRoute, on }, index) =>
      isIn(section, route) ||
      isIn(section, nextRoute) ||
      exits
        .slice(0, index)
        .every(
          (exit) =>
            exit.on !== on ||
            exit.signal.aborted ||
            isIn(section, exit.nextRoute),
        ),
  );

/** The sections that the pages of a route are for: a layout, and the page in it. */
const sectionsOf = ({ name }: State) => [
  ...new Set([name.replace(/\..*/, ""), name]),
];

const arbStep = fc.record({
  name: fc.constantFrom(...NAVIGABLE_ROUTE_NAMES),
  /** What the next navigation waits for. */
  until: fc.constantFrom("nothing", "the router is there", "the page is there"),
});

describe("createRouteExitGate — properties", () => {
  test.prop(
    [
      fc.constantFrom("a view", "a condition of the app"),
      fc.array(arbStep, { minLength: 2, maxLength: 10 }),
    ],
    {
      numRuns: 200,
      examples: [
        [
          "a view",
          [
            { name: "search", until: "the router is there" },
            { name: "users.list", until: "nothing" },
          ],
        ],
        [
          "a condition of the app",
          [
            { name: "search", until: "the router is there" },
            { name: "users.list", until: "nothing" },
          ],
        ],
        [
          "a view",
          [
            { name: "search", until: "the router is there" },
            { name: "home", until: "the page is there" },
            { name: "users.list", until: "nothing" },
          ],
        ],
        [
          "a view",
          [
            { name: "search", until: "the router is there" },
            { name: "home", until: "the router is there" },
            { name: "users.list", until: "nothing" },
          ],
        ],
      ],
    },
  )(
    "a page that can play its own exit alone never keeps the visitor from the last route; in a view it hears no other but the way back to it",
    async (shownBy, steps) => {
      const router = createRouter(ROUTES);

      await router.start("/");

      let shown: State = router.getState()!;
      const pages = new Map<string, Mounted>();
      const exits: Exit[] = [];
      let heardAround = 0;

      const mount = (
        handler: Parameters<typeof createRouteExitGate>[0],
        keeps: (route: State) => boolean,
      ) => {
        const gate = createRouteExitGate(handler, {
          shown: () => shown,
          keeps,
        });

        return { gate, off: router.subscribeLeave(gate.onLeave) };
      };

      const remove = (section: string): void => {
        const { gate, off, since, heard } = pages.get(section)!;
        const there = exits.slice(since);

        off();
        gate.release();
        pages.delete(section);

        expect(heard).toStrictEqual(
          (shownBy === "a view" ? exitsOf(section, there) : there).map((exit) =>
            print(exit),
          ),
        );
      };

      const show = (): void => {
        shown = router.getState()!;

        for (const section of pages.keys()) {
          if (!isIn(section, shown)) {
            remove(section);
          }
        }

        for (const section of sectionsOf(shown)) {
          if (!pages.has(section)) {
            const heard: string[] = [];
            const page = mount(
              (exit) => {
                heard.push(print(exit));

                // The animation that it waits for as another page is left has played.
                return isIn(section, exit.route)
                  ? Promise.resolve()
                  : new Promise(() => {});
              },
              (route) => shownBy !== "a view" || isIn(section, route),
            );

            pages.set(section, { ...page, since: exits.length, heard });
          }
        }
      };

      router.subscribeLeave((exit) => {
        if (exit.route.name !== exit.nextRoute.name) {
          exits.push({ ...exit, on: shown });
        }
      });
      mount(
        () => {
          heardAround++;
        },
        () => true,
      );
      show();

      let last = "home";

      for (const { name, until } of steps) {
        // The router refuses the route that it is on, and goes on to the one before.
        if (router.getState()!.name !== name) {
          last = name;
          void router.navigate(name, { id: "1" }).catch(() => {});
        }

        if (until !== "nothing") {
          await task();
        }

        if (until === "the page is there") {
          show();
        }
      }

      // The router may wait for a page that goes with the route it is on.
      await task();
      show();
      await task();

      expect(router.getState()!.name).toBe(last);
      expect(heardAround).toBe(exits.length);

      for (const section of pages.keys()) {
        remove(section);
      }

      router.stop();
    },
  );
});
