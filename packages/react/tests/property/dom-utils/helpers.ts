import { fc } from "@fast-check/vitest";

import type { Router, State } from "@real-router/core";

const STUB_TRANSITION = Object.freeze({
  phase: "activating",
  reason: "success",
  segments: Object.freeze({
    deactivated: Object.freeze([]),
    activated: Object.freeze([]),
    intersection: "",
  }),
}) as unknown as State["transition"];

export const NUM_RUNS = {
  standard: 100,
} as const;

export const arbMouseEventProps: fc.Arbitrary<MouseEventInit> = fc.record({
  button: fc.integer({ min: 0, max: 5 }),
  metaKey: fc.boolean(),
  altKey: fc.boolean(),
  ctrlKey: fc.boolean(),
  shiftKey: fc.boolean(),
});

export const arbClassName: fc.Arbitrary<string> = fc.stringMatching(
  /^[a-zA-Z][a-zA-Z0-9_-]{0,19}$/,
);

export const arbOptionalClassName: fc.Arbitrary<string | undefined> = fc.option(
  arbClassName,
  { nil: undefined },
);

export const arbNonEmptyPrefix: fc.Arbitrary<string> = fc.string({
  minLength: 1,
  maxLength: 50,
});

export const arbRouteName: fc.Arbitrary<string> =
  fc.stringMatching(/^[a-z]{2,5}$/);

export const arbGenericTagName: fc.Arbitrary<string> = fc.constantFrom(
  "div",
  "span",
  "p",
  "section",
  "article",
);

export const arbRepeatCount: fc.Arbitrary<number> = fc.integer({
  min: 1,
  max: 10,
});

export const arbInstanceCount: fc.Arbitrary<number> = fc.integer({
  min: 1,
  max: 5,
});

export function createMockRouter(): {
  router: Router;
  /**
   * A navigation: its leave, what the page draws for it, its commit. `rest` is what the
   * path has after the name of the route.
   */
  trigger: (routeName: string, rest?: string, draw?: () => void) => void;
} {
  type Callback = (data: { route: State; previousRoute?: State }) => void;
  type LeaveCallback = (data: { route: State; nextRoute: State }) => void;
  const callbacks: Callback[] = [];
  const leaveCallbacks = new Set<LeaveCallback>();
  // As a router does, every commit after the first carries the one before it,
  // and `getState()` answers the last one.
  let committed: State | undefined;

  const mockRouter = {
    getState(): State | undefined {
      return committed;
    },
    subscribe(cb: Callback): () => void {
      callbacks.push(cb);

      return () => {
        const idx = callbacks.indexOf(cb);

        if (idx !== -1) {
          callbacks.splice(idx, 1);
        }
      };
    },
    subscribeLeave(cb: LeaveCallback): () => void {
      leaveCallbacks.add(cb);

      return () => {
        leaveCallbacks.delete(cb);
      };
    },
  };

  return {
    router: mockRouter as unknown as Router,
    trigger(routeName: string, rest = "", draw?: () => void): void {
      const route: State = {
        name: routeName,
        params: {},
        search: {},
        path: `/${routeName}${rest}`,
        transition: STUB_TRANSITION,
        context: {},
      };

      const previousRoute = committed;

      if (previousRoute) {
        for (const cb of leaveCallbacks) {
          // As in a router: another object than the commit has, with one `context`.
          cb({ route: previousRoute, nextRoute: { ...route } });
        }
      }

      draw?.();
      committed = route;

      for (const cb of callbacks) {
        cb({ route, ...(previousRoute && { previousRoute }) });
      }
    },
  };
}
