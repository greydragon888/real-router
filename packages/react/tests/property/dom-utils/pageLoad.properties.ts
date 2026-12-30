import { fc, test } from "@fast-check/vitest";
import {
  RouterError,
  createRouter,
  errorCodes,
  events,
} from "@real-router/core";
import { getLifecycleApi, getPluginApi } from "@real-router/core/api";
import { describe, expect } from "vitest";

import { skipPageLoadCommits } from "../../../src/dom-utils";

import type { Router } from "@real-router/core";

/**
 * What a helper that speaks for navigations hears (#3364), over random starts
 * and random navigations beside them: every page but the load, which is the page
 * that `start()` itself answers with, for its interceptor calls `next()` once.
 * Time is counted in microtasks, so a run is the same on every host.
 */

type Answer = "opens" | "refuses" | "throws" | "cancels";

interface Guarded {
  /** Microtasks the guard waits; none makes it synchronous. */
  readonly waits: number;
  readonly answer: Answer;
}

interface Beside extends Guarded {
  /** Microtasks after the one before it. */
  readonly at: number;
  /** Whether it names a route the router does not have. */
  readonly isUnknown: boolean;
}

interface Run {
  /** A route behind `guard`, or an address no route matches. */
  readonly address: string;
  readonly guard: Guarded;
  /** Microtasks an interceptor holds the start for; none leaves it out. */
  readonly held: number;
  /** Microtasks after the call of `start()`; none is before it. */
  readonly helperAt: number;
  readonly beside: readonly Beside[];
}

const TARGETS = ["t0", "t1", "t2", "t3"] as const;
const UNKNOWN = "missing";

/** None half of the time: two events in one microtask are a case of their own. */
const arbMicrotasks = fc.oneof(fc.constant(0), fc.integer({ min: 1, max: 12 }));

const arbRun: fc.Arbitrary<Run> = fc.record({
  address: fc.constantFrom("/first", "/first", "/nowhere"),
  guard: fc.record({
    waits: arbMicrotasks,
    answer: fc.constantFrom<Answer>("opens", "refuses", "throws", "cancels"),
  }),
  held: arbMicrotasks,
  helperAt: arbMicrotasks,
  // None cancels quietly: until `start()` rejects, a few microtasks later, the
  // next navigation still answers for it, and no event tells so.
  beside: fc.array(
    fc.record({
      at: arbMicrotasks,
      isUnknown: fc.nat({ max: 4 }).map((n) => n === 0),
      waits: arbMicrotasks,
      answer: fc.constantFrom<Answer>("opens", "refuses", "throws"),
    }),
    { maxLength: TARGETS.length },
  ),
});

async function microtasks(count: number): Promise<void> {
  for (let i = 0; i < count; i++) {
    await Promise.resolve();
  }
}

function answerWith(answer: Answer): boolean {
  if (answer === "throws") {
    throw new Error("the guard failed");
  }

  if (answer === "cancels") {
    throw new RouterError(errorCodes.TRANSITION_CANCELLED);
  }

  return answer === "opens";
}

function guardRoute(
  router: Router,
  name: string,
  { waits, answer }: Guarded,
  onAnswer?: () => void,
): void {
  const end = (): boolean => {
    onAnswer?.();

    return answerWith(answer);
  };

  getLifecycleApi(router).addActivateGuard(
    name,
    () => () => (waits === 0 ? end() : microtasks(waits).then(end)),
  );
}

/** The page a call answers with; `undefined` when it opens none. */
const pageOf = (
  call: Promise<{ readonly name: string }>,
): Promise<string | undefined> =>
  call.then(
    ({ name }) => name,
    () => undefined,
  );

interface Told {
  readonly heard: readonly string[];
  readonly expected: readonly string[];
  /**
   * Whether the helper came too late to learn which page it waits for: a
   * navigation waited for its guard though the start had failed, or one took the
   * place of the start in the very moment it was failing.
   */
  readonly isLate: boolean;
}

async function listen(run: Run): Promise<Told> {
  const router = createRouter(
    [
      { name: "home", path: "/" },
      { name: "first", path: "/first" },
      { name: "last", path: "/last" },
      ...TARGETS.map((name) => ({ name, path: `/${name}` })),
    ],
    { allowNotFound: false, logger: { level: "none" } },
  );
  const api = getPluginApi(router);
  const pages: string[] = [];
  const heard: string[] = [];
  const start = { hasLaunched: false, isOver: false, isSettled: false };
  // What the router answered as the helper was made.
  const made = { pages: 0, isLate: false, isIdle: false };

  router.subscribe(({ route }) => pages.push(route.name));
  guardRoute(router, "first", run.guard, () => {
    start.isOver = true;
  });
  // A navigation to no route fails, and leaves the start alone.
  api.addEventListener(events.TRANSITION_ERROR, (_to, _from, error) => {
    start.isOver ||= !(
      error instanceof RouterError && error.routeName === UNKNOWN
    );
  });
  api.addEventListener(events.ROUTER_START, () => {
    start.hasLaunched = true;
  });

  if (run.held > 0) {
    api.addInterceptor("start", async (next, path) => {
      await microtasks(run.held);

      return next(path);
    });
  }

  const createHelper = (): void => {
    const isUnderWay = start.hasLaunched && pages.length === 0;
    const isWaiting = router.isLeaveApproved();

    made.pages = pages.length;
    made.isLate = isUnderWay && isWaiting && start.isOver;
    made.isIdle = isUnderWay && !isWaiting && !start.isSettled;
    skipPageLoadCommits(router).subscribe(({ route }) =>
      heard.push(route.name),
    );
  };

  if (run.helperAt === 0) {
    createHelper();
  }

  const started = pageOf(router.start(run.address)).finally(() => {
    start.isSettled = true;
  });
  const beside: Promise<unknown>[] = [];

  if (run.helperAt > 0) {
    beside.push(microtasks(run.helperAt).then(createHelper));
  }

  for (const [index, { at, isUnknown, ...guarded }] of run.beside.entries()) {
    await microtasks(at);
    guardRoute(router, TARGETS[index], guarded);
    beside.push(pageOf(router.navigate(isUnknown ? UNKNOWN : TARGETS[index])));
  }

  const answered = await started;
  const loads = [answered];

  await Promise.all(beside);

  // No page yet: another start() loads one.
  if (router.getState() === undefined) {
    loads.push(await pageOf(router.start("/")));
  }

  await router.navigate("last");
  router.dispose();

  const after = pages.slice(made.pages);
  const isLoad = made.pages === 0 && loads.includes(after[0]);

  return {
    heard,
    expected: isLoad ? after.slice(1) : after,
    isLate: made.isLate || (made.isIdle && answered !== undefined),
  };
}

describe("skipPageLoadCommits (#3364)", () => {
  test.prop([arbRun], { numRuns: 200 })(
    "a helper hears every page but the one that start() answers with",
    async (run) => {
      const { heard, expected, isLate } = await listen(run);

      fc.pre(!isLate);

      expect(heard).toStrictEqual(expected);
    },
  );
});
