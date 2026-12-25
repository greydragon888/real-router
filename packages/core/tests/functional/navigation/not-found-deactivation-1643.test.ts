// A `canDeactivate` guard is consulted by every channel that leaves a committed
// state — including the one that is not a transition.
//
// Written as a TABLE over the channels rather than as a test of
// `navigateToNotFound`, because that is how the defect was found: the sweep that
// went looking for siblings turned up a second cell (`replace()`'s
// revalidation) that a single-site test would have left standing. The rows that
// are correct today are as load-bearing as the rows that were fixed — they are
// the control that says the guard is registered and effective at all.
//
// #1643. Related to #524, which was the same contract broken one layer up, in
// `navigation-plugin`'s `forceDeactivate` default.

import { describe, expect, it, vi } from "vitest";

import {
  constants,
  createRouter,
  errorCodes,
  events,
  RouterError,
} from "@real-router/core";
import {
  getLifecycleApi,
  getPluginApi,
  getRoutesApi,
} from "@real-router/core/api";

import { captureSyncThrow, carries } from "../../helpers";
import { settle } from "../../helpers/thenables";

import type { Router } from "@real-router/core";

const ROUTES = [
  { name: "edit", path: "/edit" },
  { name: "home", path: "/" },
  { name: "other", path: "/other" },
];

/**
 * A router sitting on `edit` with a `canDeactivate` that counts its calls.
 * `block: false` gives the same instrumentation with a permissive verdict, so
 * "the guard ran" and "the guard refused" never get conflated.
 */
async function onGuardedEdit(
  block = true,
): Promise<{ router: Router; calls: () => number }> {
  const router = createRouter(ROUTES, { allowNotFound: true });
  const guard = vi.fn(() => !block);

  getLifecycleApi(router).addDeactivateGuard("edit", () => guard);

  await router.start("/edit");

  return { router, calls: () => guard.mock.calls.length };
}

describe("#1643 — leaving a state always asks canDeactivate", () => {
  describe("the channels that were already correct — the control", () => {
    it("navigate is refused", async () => {
      const { router, calls } = await onGuardedEdit();

      await expect(router.navigate("home")).rejects.toMatchObject({
        code: errorCodes.CANNOT_DEACTIVATE,
      });

      expect(router.getState()?.name).toBe("edit");
      expect(calls()).toBe(1);
    });

    it("navigateToState — the primitive URL plugins commit through — is refused", async () => {
      const { router, calls } = await onGuardedEdit();
      const api = getPluginApi(router);

      await expect(
        api.navigateToState(api.makeState("home")),
      ).rejects.toMatchObject({ code: errorCodes.CANNOT_DEACTIVATE });

      expect(router.getState()?.name).toBe("edit");
      expect(calls()).toBe(1);
    });
  });

  describe("navigateToNotFound — the channel that never asked", () => {
    it("refuses, keeps the committed state, and reports on the error channel", async () => {
      const { router, calls } = await onGuardedEdit();
      const onError = vi.fn();

      getPluginApi(router).addEventListener(events.TRANSITION_ERROR, onError);

      // `path` names the URL that was refused (#2538).
      expect(() => router.navigateToNotFound("/no/such/url")).toThrow(
        expect.objectContaining({
          code: errorCodes.CANNOT_DEACTIVATE,
          path: "/no/such/url",
        }),
      );

      // The state is HELD — that is the whole point; before #1643 it was
      // replaced by UNKNOWN_ROUTE and whatever the guard protected was gone.
      expect(router.getState()?.name).toBe("edit");
      expect(calls()).toBe(1);

      // Reported, not just thrown: the popstate handlers' `catch` is written
      // against "navigate() already emitted $$error, just sync the URL".
      expect(onError).toHaveBeenCalledTimes(1);
    });

    it("commits when the guard allows — the refusal is the guard's, not the channel's", async () => {
      const { router, calls } = await onGuardedEdit(false);

      const state = router.navigateToNotFound("/no/such/url");

      expect(state.name).toBe(constants.UNKNOWN_ROUTE);
      expect(router.getState()?.name).toBe(constants.UNKNOWN_ROUTE);
      expect(calls()).toBe(1);
    });

    it("commits with no guard at all", async () => {
      const router = createRouter(ROUTES, { allowNotFound: true });

      await router.start("/edit");
      router.navigateToNotFound("/no/such/url");

      expect(router.getState()?.name).toBe(constants.UNKNOWN_ROUTE);
    });

    it("the path-less form is guarded too", async () => {
      const { router } = await onGuardedEdit();

      expect(() => router.navigateToNotFound()).toThrow(
        expect.objectContaining({ code: errorCodes.CANNOT_DEACTIVATE }),
      );
      expect(router.getState()?.name).toBe("edit");
    });

    // An async guard cannot be answered by a synchronous commit primitive, and
    // the fail-safe direction is DECIDED, not incidental: "cannot ask" resolves
    // to "do not leave", because the guard exists to prevent loss. It mirrors
    // `canNavigateTo`, which resolves an async guard to `false` for the same
    // reason.
    it("an async guard refuses — the conservative direction", async () => {
      const router = createRouter(ROUTES, { allowNotFound: true });

      getLifecycleApi(router).addDeactivateGuard(
        "edit",
        () => () => Promise.resolve(true),
      );

      await router.start("/edit");

      expect(() => router.navigateToNotFound("/no/such/url")).toThrow(
        expect.objectContaining({ code: errorCodes.CANNOT_DEACTIVATE }),
      );
      expect(router.getState()?.name).toBe("edit");
    });

    describe("from a nested route: every segment the 404 leaves is asked", () => {
      /** A router on `p.c`, where `p`'s guard runs `parent` and its own `own`. */
      async function onChild(
        parent: () => boolean,
        own: () => boolean = () => true,
      ): Promise<Router> {
        const router = createRouter(
          [{ name: "p", path: "/p", children: [{ name: "c", path: "/c" }] }],
          { allowNotFound: true, logger: { level: "none" } },
        );
        const lifecycle = getLifecycleApi(router);

        lifecycle.addDeactivateGuard("p.c", () => own);
        lifecycle.addDeactivateGuard("p", () => parent);
        await router.start("/p/c");

        return router;
      }

      it("a parent that refuses holds the state", async () => {
        const router = await onChild(() => false);

        expect(
          captureSyncThrow(() => router.navigateToNotFound("/no/such/url")),
        ).toMatchObject({ code: errorCodes.CANNOT_DEACTIVATE });
        expect(router.getState()?.name).toBe("p.c");
      });

      it("the route itself refusing, under a parent that allows, holds the state", async () => {
        const router = await onChild(
          () => true,
          () => false,
        );

        expect(
          captureSyncThrow(() => router.navigateToNotFound("/no/such/url")),
        ).toMatchObject({ code: errorCodes.CANNOT_DEACTIVATE });
        expect(router.getState()?.name).toBe("p.c");
      });

      it("a parent that throws holds the state", async () => {
        const failure = new Error("the draft could not be read");
        const router = await onChild(() => {
          throw failure;
        });

        expect(
          captureSyncThrow(() => router.navigateToNotFound("/no/such/url")),
        ).toBe(failure);
        expect(router.getState()?.name).toBe("p.c");
      });

      it("they are asked from the leaf up to the first refusal, each with the 404 and the committed state", async () => {
        const router = createRouter(
          [
            {
              name: "p",
              path: "/p",
              children: [
                {
                  name: "c",
                  path: "/c",
                  children: [{ name: "d", path: "/d" }],
                },
              ],
            },
          ],
          { allowNotFound: true, logger: { level: "none" } },
        );
        const lifecycle = getLifecycleApi(router);
        const asked: unknown[][] = [];

        for (const [name, answer] of [
          ["p", true],
          ["p.c", false],
          ["p.c.d", true],
        ] as const) {
          lifecycle.addDeactivateGuard(name, () => (toState, fromState) => {
            asked.push([name, toState.name, toState.path, fromState]);

            return answer;
          });
        }

        const committed = await router.start("/p/c/d");

        expect(
          captureSyncThrow(() => router.navigateToNotFound("/no/such/url")),
        ).toMatchObject({ code: errorCodes.CANNOT_DEACTIVATE });
        expect(asked).toStrictEqual([
          ["p.c.d", constants.UNKNOWN_ROUTE, "/no/such/url", committed],
          ["p.c", constants.UNKNOWN_ROUTE, "/no/such/url", committed],
        ]);
        expect(router.getState()).toBe(committed);
      });

      it("CONTROL — a parent that allows lets the 404 commit", async () => {
        const router = await onChild(() => true);

        router.navigateToNotFound("/no/such/url");

        expect(router.getState()?.name).toBe(constants.UNKNOWN_ROUTE);
      });
    });

    describe("a guard that throws (#3088)", () => {
      /** A router on `edit` whose guard runs `answer`; what it logs and reports. */
      async function onEditAnswering(answer: () => unknown): Promise<{
        router: Router;
        logged: unknown[][];
        observed: unknown[];
      }> {
        const logged: unknown[][] = [];
        const observed: unknown[] = [];
        const router = createRouter(ROUTES, {
          allowNotFound: true,
          logger: {
            level: "none",
            callbackIgnoresLevel: true,
            callback: (...entry) => {
              logged.push(entry);
            },
          },
        });

        getLifecycleApi(router).addDeactivateGuard(
          "edit",
          () => answer as () => boolean,
        );
        await router.start("/edit");
        router.usePlugin(() => ({
          onTransitionError: (_toState, _fromState, error) => {
            observed.push(error);
          },
          onTransitionCancel: (toState) => {
            observed.push(["cancel", toState.name]);
          },
        }));
        logged.length = 0;

        return { router, logged, observed };
      }

      const leave = (router: Router): unknown =>
        captureSyncThrow(() => router.navigateToNotFound("/no/such/url"));

      /** The line of `navigate`'s net, under the name of this door. */
      const lineAbout = (failure: unknown): unknown[] => [
        "error",
        "router.navigateToNotFound",
        "Unexpected navigation error",
        failure,
      ];

      it("the caller and the observers get what it threw, one object, and core logs it once", async () => {
        const failure = new TypeError("the draft could not be read");
        const { router, logged, observed } = await onEditAnswering(() => {
          throw failure;
        });

        expect(leave(router)).toBe(failure);
        expect(observed).toHaveLength(1);
        expect(observed[0]).toBe(failure);
        expect(logged).toStrictEqual([lineAbout(failure)]);
        expect(logged[0][3]).toBe(failure);
        expect(router.getState()?.name).toBe("edit");
      });

      it("a value that is not an Error arrives as the cause of one", async () => {
        const { router, logged, observed } = await onEditAnswering(() => {
          // eslint-disable-next-line @typescript-eslint/only-throw-error -- a thrown non-Error is the subject
          throw "unsaved";
        });
        const thrown = leave(router);

        expect(thrown).toSatisfy(carries("unsaved"));
        expect(observed).toHaveLength(1);
        expect(observed[0]).toBe(thrown);
        expect(logged).toStrictEqual([lineAbout(thrown)]);
      });

      it("a guard that redirects gets the ban's sentence, and so does the log", async () => {
        const redirecting: { router?: Router } = {};
        const { router, logged, observed } = await onEditAnswering(() => {
          void redirecting.router?.navigate("home");

          return false;
        });

        redirecting.router = router;

        const thrown = leave(router);

        expect(thrown).toMatchObject({
          code: errorCodes.REENTRANT_NAVIGATION,
          message: expect.stringMatching(
            /navigateToNotFound\(\) consults.*return false to stay.*queueMicrotask/su,
          ) as string,
        });
        expect(observed).toStrictEqual([thrown]);
        expect(logged).toStrictEqual([lineAbout(thrown)]);
        expect(router.getState()?.name).toBe("edit");
      });

      it("another navigation's end is a refusal of this one, on a copy", async () => {
        const other = createRouter([
          { name: "home", path: "/" },
          { name: "closed", path: "/closed", canActivate: () => () => false },
        ]);

        await other.start("/");

        const end: unknown = await other
          .navigate("closed")
          .catch((error: unknown) => error);
        const { router, logged, observed } = await onEditAnswering(() => {
          throw end;
        });
        const thrown = leave(router);

        expect(thrown).toMatchObject({ code: errorCodes.CANNOT_DEACTIVATE });
        expect(thrown).not.toBe(end);
        expect(end).toMatchObject({ code: errorCodes.CANNOT_ACTIVATE });
        expect(observed).toHaveLength(1);
        expect(observed[0]).toBe(thrown);
        expect(logged).toStrictEqual([]);

        other.dispose();
      });

      it("a quiet cancel of its own reaches the caller, and no observer", async () => {
        const cancel = new RouterError(errorCodes.TRANSITION_CANCELLED);
        const { router, logged, observed } = await onEditAnswering(() => {
          throw cancel;
        });

        expect(leave(router)).toBe(cancel);
        expect(observed).toStrictEqual([]);
        expect(logged).toStrictEqual([]);
        expect(router.getState()?.name).toBe("edit");
      });

      it("CONTROL — a guard that answers false is a refusal, and nothing is logged", async () => {
        const { router, logged, observed } = await onEditAnswering(() => false);
        const thrown = leave(router);

        expect(thrown).toMatchObject({ code: errorCodes.CANNOT_DEACTIVATE });
        expect(observed).toStrictEqual([thrown]);
        expect(logged).toStrictEqual([]);
      });

      it("CONTROL — an async guard's rejection is a refusal, and a line of the log", async () => {
        const failure = new Error("the draft could not be read");
        const { router, logged, observed } = await onEditAnswering(() =>
          Promise.reject(failure),
        );
        const thrown = leave(router);

        await settle();

        expect(thrown).toMatchObject({ code: errorCodes.CANNOT_DEACTIVATE });
        expect(observed).toStrictEqual([thrown]);
        expect(logged).toStrictEqual([
          [
            "warn",
            "router.navigateToNotFound",
            'Guard for "edit" threw — treated as navigation-blocking (returned false)',
            failure,
          ],
        ]);
      });

      it("CONTROL — canNavigateTo, asked of the same guard, answers false and logs the throw", async () => {
        const failure = new Error("the draft could not be read");
        const { router, logged, observed } = await onEditAnswering(() => {
          throw failure;
        });

        expect(router.canNavigateTo("home")).toBe(false);
        expect(observed).toStrictEqual([]);
        expect(logged).toStrictEqual([
          [
            "warn",
            "router.canNavigateTo",
            'Guard for "edit" threw — treated as navigation-blocking (returned false)',
            failure,
          ],
        ]);
      });
    });

    it("start() with allowNotFound is untouched — nothing is committed to leave", async () => {
      const router = createRouter([{ name: "home", path: "/" }], {
        allowNotFound: true,
      });

      await router.start("/no/such/url");

      expect(router.getState()?.name).toBe(constants.UNKNOWN_ROUTE);
    });
  });

  // The second cell the sweep found, and #1652 closed it by SUBTRACTION: all
  // THREE revalidation arms now agree that a tree swap does not consult
  // `canDeactivate`. Survivor and vanished-route already did (each with its
  // reason written in `getRoutesApi.ts`); route-identity change was the odd one
  // out — it asked, was refused, and evicted to 404 anyway, which made having a
  // guard WORSE than having none. These pin the rule on every arm, so a future
  // "let's consult here too" re-opens the defect loudly.
  describe("replace() revalidation — a tree swap does not ask canDeactivate", () => {
    // Both assertions below were a RECORD of open behaviour until #1652; they
    // are a contract now. The count went 1 -> 0 and the outcome UNKNOWN_ROUTE ->
    // the new route, because the arm stopped putting a question it could not
    // honour.
    it("route-identity change does not ask canDeactivate, and commits the new route", async () => {
      const { router, calls } = await onGuardedEdit(); // guard REFUSES

      // `/edit` now belongs to `other`, so #1201 consults its ACTIVATION guards.
      getRoutesApi(router).replace([
        { name: "other", path: "/edit" },
        { name: "home", path: "/" },
      ]);

      expect(calls()).toBe(0);
      expect(router.getState()?.name).toBe("other");
    });

    // The `skipDeactivation` opt-out on the fallback keeps its job even though
    // its REASON changed (#1652): it is no longer "already asked above" but the
    // arm-wide rule. Dropping it makes this 1 and turns the fallback into a
    // CANNOT_DEACTIVATE throw out of a route-CRUD call.
    it("the not-found fallback does not ask it either", async () => {
      const { router, calls } = await onGuardedEdit(); // guard REFUSES

      // `other` refuses activation, so the arm falls back to not-found.
      getRoutesApi(router).replace([
        { name: "other", path: "/edit", canActivate: () => () => false },
        { name: "home", path: "/" },
      ]);

      expect(calls()).toBe(0);
      expect(router.getState()?.name).toBe(constants.UNKNOWN_ROUTE);
    });

    // `replace()` returns nothing to reject, so a guard's throw is its refusal.
    it("an activation guard that throws falls back to not-found too, and does not throw out of replace()", async () => {
      const { router } = await onGuardedEdit();

      getRoutesApi(router).replace([
        {
          name: "other",
          path: "/edit",
          canActivate: () => () => {
            throw new Error("the guard failed");
          },
        },
        { name: "home", path: "/" },
      ]);

      expect(router.getState()?.name).toBe(constants.UNKNOWN_ROUTE);
    });

    // #1652 RED — the discriminator is the COMPARISON, not the outcome: a guard
    // that cannot be honoured must not make things WORSE than having no guard.
    it("a refusing canDeactivate does not leave the user worse off than no guard", async () => {
      const withoutGuard = createRouter(ROUTES, { allowNotFound: true });

      await withoutGuard.start("/edit");
      getRoutesApi(withoutGuard).replace([
        { name: "other", path: "/edit" },
        { name: "home", path: "/" },
      ]);
      const baseline = withoutGuard.getState()?.name;

      const { router } = await onGuardedEdit(); // canDeactivate REFUSES

      getRoutesApi(router).replace([
        { name: "other", path: "/edit" },
        { name: "home", path: "/" },
      ]);

      expect(baseline).toBe("other");
      expect(router.getState()?.name).toBe(baseline);
    });

    it("a vanished route is not asked at all", async () => {
      const { router, calls } = await onGuardedEdit();

      // `edit` is gone from the new tree — there is no route left whose guard
      // could speak for it.
      getRoutesApi(router).replace([{ name: "home", path: "/" }]);

      expect(router.getState()?.name).toBe(constants.UNKNOWN_ROUTE);
      expect(calls()).toBe(0);
    });

    it("a survivor keeps its state and is not asked (#1201 parity)", async () => {
      const { router, calls } = await onGuardedEdit();

      getRoutesApi(router).replace([
        { name: "edit", path: "/edit" },
        { name: "home", path: "/" },
      ]);

      expect(router.getState()?.name).toBe("edit");
      expect(calls()).toBe(0);
    });
  });
});
