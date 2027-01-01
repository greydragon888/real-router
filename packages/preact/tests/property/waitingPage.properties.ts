// @vitest-environment jsdom

// packages/preact/tests/property/waitingPage.properties.ts

/**
 * A page whose parts wait for their data under one `<Suspense>`: in whatever order the
 * user goes on and the data come, it ends as the same page does when it is opened at
 * the last address (#3479).
 *
 * No part stands in a portal: on a page of the server that has one Preact can put the
 * parts in another order, though the user stays.
 */

import { test, fc } from "@fast-check/vitest";
import { createRouter } from "@real-router/core";
import { createElement as h, hydrate, render } from "preact";
import { memo, Suspense } from "preact/compat";
import { afterEach, beforeEach, describe, expect, vi } from "vitest";

import { RouterProvider, useRoute, useRouteNode } from "@real-router/preact";

import { NUM_RUNS } from "./helpers";

import type { Router } from "@real-router/core";
import type { ComponentChildren, FunctionComponent } from "preact";

/** The root element of a part that has another one for each user. */
const ROOT_OF: Record<string, string> = { 1: "p", 2: "b", 3: "i" };
const USERS = Object.keys(ROOT_OF);

const arbPart = fc.record({
  /** Where a part takes the id of the user from. With a prop it waits below the hook. */
  reads: fc.constantFrom("useRoute()", "useRouteNode()", "a prop", "nothing"),
  standsIn: fc.constantFrom(
    "the boundary",
    "an element",
    "a layout",
    "a memo() in a layout",
  ),
  hasOneRoot: fc.boolean(),
});

type Part = typeof arbPart extends fc.Arbitrary<infer Kind> ? Kind : never;

const arbPage = fc.record({
  parts: fc.array(arbPart, { minLength: 1, maxLength: 3 }),
  isFromServer: fc.boolean(),
});

/** The user goes on, or one of the loads that are on their way comes. */
const arbStep = fc.oneof(
  fc.record({ go: fc.constantFrom(...USERS) }),
  fc.record({ load: fc.nat({ max: 5 }) }),
);

const Layout = ({ children }: { children?: ComponentChildren }) =>
  h("section", null, children);

describe("a page that waits for its data", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  /** Past the paint, and the effects that Preact leaves until after it. */
  const settle = () => vi.advanceTimersByTimeAsync(50);

  test.prop(
    [
      arbPage,
      fc.array(arbStep, { maxLength: 8 }),
      fc.array(fc.nat({ max: 5 })),
    ],
    { numRuns: NUM_RUNS.thorough },
  )(
    "ends as the page of the last address",
    async ({ parts, isFromServer }, steps, rest) => {
      const promises = new Map<string, Promise<void>>();
      /** The loads that are on their way, by what they load. */
      const loads = new Map<string, () => void>();

      const read = (key: string): string => {
        if (!promises.has(key)) {
          promises.set(
            key,
            new Promise((resolve) => {
              loads.set(key, resolve);
            }),
          );
        }

        if (loads.has(key)) {
          // eslint-disable-next-line @typescript-eslint/only-throw-error -- Suspense
          throw promises.get(key);
        }

        return key;
      };

      const open = async (id: string, isLoaded: boolean) => {
        const place = (part: Part, index: number): ComponentChildren => {
          const Shown: FunctionComponent<{ id: string }> = (user) => {
            const key = `${index} of ${user.id}`;

            return h(
              part.hasOneRoot ? "p" : ROOT_OF[user.id],
              null,
              isLoaded ? key : read(key),
            );
          };
          const Reader = {
            "useRoute()": () =>
              Shown({ id: useRoute().route.params.id as string }),
            "useRouteNode()": () =>
              Shown({ id: useRouteNode("user").route!.params.id as string }),
            "a prop": () =>
              h(Shown, { id: useRoute().route.params.id as string }),
            nothing: () => h(Shown, { id: "1" }),
          }[part.reads] as FunctionComponent;
          const Memo = memo(() => h(Reader, null));

          return {
            "the boundary": () => h(Reader, null),
            "an element": () => h("div", null, h(Reader, null)),
            "a layout": () => h(Layout, null, h(Reader, null)),
            "a memo() in a layout": () =>
              h(Layout, null, h(Layout, null, h(Memo, null))),
          }[part.standsIn]();
        };
        const router: Router = createRouter([
          { name: "user", path: "/user/:id" },
        ]);

        await router.start(`/user/${id}`);

        const app = h(RouterProvider, {
          router,
          children: h(
            Suspense,
            { fallback: "loading" },
            ...parts.map((part, index) => place(part, index)),
          ),
        });

        return { router, app, root: document.createElement("main") };
      };

      /** The page of an address whose data are there. */
      const opened = async (id: string): Promise<string> => {
        const { router, app, root } = await open(id, true);

        render(app, root);
        await settle();

        const { innerHTML } = root;

        render(null, root);
        router.stop();

        return innerHTML;
      };

      const load = async (index: number): Promise<void> => {
        const next = [...loads].at(index % loads.size);

        if (next) {
          const [key, finish] = next;

          loads.delete(key);
          finish();
          await settle();
        }
      };

      const { router, app, root } = await open("1", false);

      if (isFromServer) {
        root.innerHTML = await opened("1");
        hydrate(app, root);
      } else {
        render(app, root);
      }

      await settle();

      for (const step of steps) {
        if ("go" in step) {
          await router.navigate("user", { id: step.go }).catch(() => {});
          await settle();
        } else {
          await load(step.load);
        }
      }

      for (const index of rest) {
        await load(index);
      }

      while (loads.size > 0) {
        await load(0);
      }

      expect(root.innerHTML).toBe(
        await opened(router.getState()!.params.id as string),
      );

      render(null, root);
      router.stop();
    },
  );
});
