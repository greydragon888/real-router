import { fc, test } from "@fast-check/vitest";
import { describe, expect } from "vitest";

import { createRouter, errorCodes } from "@real-router/core";
import { getLifecycleApi, getPluginApi } from "@real-router/core/api";

import { NUM_RUNS } from "./helpers";

import type { Route, Router, State } from "@real-router/core";

/**
 * A `start()` whose first page does not open, or whose navigation another one
 * supersedes (#3294), over random failures and random navigations beside it.
 * Time is counted in microtasks, so a run is the same on every host.
 */

/** Why the start's own page may not open: its guard, its address, its chain. */
type Failure =
  | "nothing"
  | "guard refuses"
  | "guard throws"
  | "codec throws"
  | "no route"
  | "interceptor throws before next()"
  | "interceptor throws after next()";

const FAILURES: readonly Failure[] = [
  "nothing",
  "guard refuses",
  "guard throws",
  "codec throws",
  "no route",
  "interceptor throws before next()",
  "interceptor throws after next()",
];

type Answer = "true" | "false" | "throw";

interface Beside {
  /** Microtasks after the call of `start()`. */
  readonly at: number;
  /** Microtasks its guard waits; none makes it synchronous. */
  readonly waits: number;
  readonly answer: Answer;
}

const TARGETS = ["t0", "t1", "t2", "t3"] as const;

/** None half of the time: two navigations in one microtask are a case of their own. */
const arbMicrotasks = fc.oneof(fc.constant(0), fc.integer({ min: 1, max: 12 }));

const arbBeside: fc.Arbitrary<Beside> = fc.record({
  at: arbMicrotasks,
  waits: arbMicrotasks,
  answer: fc.constantFrom<Answer>("true", "false", "throw"),
});

const arbRun = fc.record({
  failure: fc.constantFrom(...FAILURES),
  /** Microtasks the start's own guard waits; none makes it synchronous. */
  waits: arbMicrotasks,
  beside: fc.array(arbBeside, { maxLength: TARGETS.length }),
});

async function microtasks(count: number): Promise<void> {
  for (let i = 0; i < count; i++) {
    await Promise.resolve();
  }
}

function answerWith(answer: Answer, name: string): boolean {
  if (answer === "throw") {
    throw new Error(`the guard of ${name} failed`);
  }

  return answer === "true";
}

const settled = (run: Promise<State>): Promise<unknown> =>
  run.then(
    ({ name }) => name,
    (error: unknown) => (error as { code?: unknown }).code ?? error,
  );

const ROUTES: Route[] = [
  { name: "home", path: "/" },
  { name: "first", path: "/first" },
  {
    name: "broken",
    path: "/broken",
    decodeParams: () => {
      throw new Error("the decoder failed");
    },
  },
  ...TARGETS.map((name) => ({ name, path: `/${name}` })),
];

const ADDRESS: Partial<Record<Failure, string>> = {
  "codec throws": "/broken",
  "no route": "/nowhere",
};

function build(failure: Failure, waits: number): Router {
  const router = createRouter(ROUTES, {
    allowNotFound: false,
    logger: { level: "none" },
  });
  const answer = (): boolean => {
    if (failure === "guard throws") {
      throw new Error("the guard failed");
    }

    return failure !== "guard refuses";
  };

  getLifecycleApi(router).addActivateGuard(
    "first",
    () => () => (waits === 0 ? answer() : microtasks(waits).then(answer)),
  );

  if (failure.startsWith("interceptor")) {
    let failed = false;

    getPluginApi(router).addInterceptor("start", async (next, path) => {
      if (failed) {
        return next(path);
      }

      failed = true;

      if (failure === "interceptor throws after next()") {
        await next(path);
      }

      throw new Error("the chunk did not load");
    });
  }

  return router;
}

describe("the first page (#3294)", () => {
  test.prop([arbRun], { numRuns: NUM_RUNS.standard })(
    "only stop() stops a router: whatever the first navigation ends with, it runs, and the next one opens a page",
    async ({ failure, waits, beside }) => {
      const router = build(failure, waits);
      const heard: string[] = [];

      router.usePlugin(() => ({
        onStart: () => {
          heard.push("start");
        },
        onStop: () => {
          heard.push("stop");
        },
      }));

      const started = settled(router.start(ADDRESS[failure] ?? "/first"));

      for (const { at } of beside) {
        await microtasks(at);
        void router.navigate("home").catch(() => undefined);
      }

      await started;

      expect(router.isActive()).toBe(true);
      expect(heard).toStrictEqual(["start"]);

      // A page opens from here, by a navigation or, where there is none, by a
      // start() that begins anew.
      if (router.getState() === undefined && beside.length % 2 === 0) {
        await router.start("/");

        expect(heard).toStrictEqual(["start", "stop", "start"]);
      } else {
        await router.navigate("home", {}, undefined, { force: true });
      }

      expect(router.getState()?.name).toBe("home");

      router.dispose();
    },
  );

  test.prop([arbRun], { numRuns: NUM_RUNS.standard })(
    "a superseded start() settles as the first navigation that was not superseded itself",
    async ({ waits, beside }) => {
      const router = build("nothing", waits);
      const lifecycle = getLifecycleApi(router);
      let superseded = false;

      router.usePlugin(() => ({
        onTransitionCancel: (toState) => {
          superseded ||= toState.name === "first";
        },
      }));

      const started = settled(router.start("/first"));
      const navigations: Promise<unknown>[] = [];

      for (const [index, { at, waits: held, answer }] of beside.entries()) {
        const name = TARGETS[index];

        lifecycle.addActivateGuard(
          name,
          () => () =>
            held === 0
              ? answerWith(answer, name)
              : microtasks(held).then(() => answerWith(answer, name)),
        );
        await microtasks(at);
        navigations.push(settled(router.navigate(name)));
      }

      const outcomes = await Promise.all(navigations);
      const expected = superseded
        ? outcomes.find((end) => end !== errorCodes.TRANSITION_CANCELLED)
        : "first";

      await expect(started).resolves.toStrictEqual(expected);

      router.dispose();
    },
  );
});
