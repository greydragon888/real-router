import { fc, test } from "@fast-check/vitest";
import { createRouter, errorCodes } from "@real-router/core";
import { getRoutesApi } from "@real-router/core/api";
import { afterEach, describe, expect, vi } from "vitest";

import { loggerPluginFactory } from "../../src";
import { NUM_RUNS } from "./helpers";

import type { Plugin, Route, RouterError } from "@real-router/core";

/**
 * One router or two of one page go through the same random calls, and the
 * logger is registered after a random number of them. What it owes comes from
 * the driver: a call in which a transition started while the logger was there,
 * and how the promise of that call settled. A plugin registered right after the
 * logger hears the same start and reads the time of the mark just made.
 */

type Answer = "allow" | "refuse" | "hold" | "hold the leave";

interface Subject {
  /** The measures the logger owes, as `measured` writes them. */
  owed: string[];
  register: () => void;
  start: (path: string) => void;
  stop: () => void;
  navigate: (name: string, answer: Answer) => void;
  replace: (...names: string[]) => void;
  notFound: () => void;
  /** Lets the held navigations by. */
  release: () => void;
}

const STEPS: Record<string, (subject: Subject) => void> = {
  "go home": ({ navigate }) => {
    navigate("home", "allow");
  },
  "go to users": ({ navigate }) => {
    navigate("users", "allow");
  },
  "be refused users": ({ navigate }) => {
    navigate("users", "refuse");
  },
  "be held on the way home": ({ navigate }) => {
    navigate("home", "hold");
  },
  "be held on the way to users": ({ navigate }) => {
    navigate("users", "hold");
  },
  "be held on leaving for home": ({ navigate }) => {
    navigate("home", "hold the leave");
  },
  "be held on leaving for users": ({ navigate }) => {
    navigate("users", "hold the leave");
  },
  "release what is held": ({ release }) => {
    release();
  },
  "replace the table with the same": ({ replace }) => {
    replace("home", "users");
  },
  "replace the table with one without users": ({ replace }) => {
    replace("home");
  },
  "show not found": ({ notFound }) => {
    notFound();
  },
  "restart at home": ({ stop, start }) => {
    stop();
    start("/home");
  },
  "restart at a URL no route matches": ({ stop, start }) => {
    stop();
    start("/nowhere");
  },
};

const arbSteps = fc.array(fc.constantFrom(...Object.keys(STEPS)), {
  minLength: 1,
  maxLength: 10,
});

/** The hook in which a plugin registered before the logger replaces the table. */
const arbReplacesIn = fc.option(
  fc.constantFrom<keyof Plugin>(
    "onTransitionSuccess",
    "onTransitionError",
    "onTransitionCancel",
  ),
  { nil: undefined },
);

const noop = (): void => {};

/** A measure: its name and the time of its start. */
const measured = (name: string, startTime: number): string =>
  `${name} from ${startTime}`;

/** The time of the last mark under `name`. */
const lastMarkAt = (name: string): number =>
  performance.getEntriesByName(name, "mark").at(-1)?.startTime ?? Number.NaN;

const sorted = (measures: string[]): string[] =>
  measures.toSorted((a, b) => a.localeCompare(b));

/** Lets the promises a step settled run their handlers. */
const settled = (): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, 0);
  });

function makeSubject(replacesIn: keyof Plugin | undefined): Subject {
  const owed: string[] = [];
  const heard: (readonly [label: string, startTime: number])[] = [];
  const held: (() => void)[] = [];
  let next: Answer = "allow";
  let startedAt: number | undefined;

  const hold = (): Promise<boolean> =>
    new Promise((resolve) => {
      held.push(() => {
        resolve(true);
      });
    });
  const canDeactivate = () => () => (next === "hold the leave" ? hold() : true);
  const canActivate = () => () =>
    next === "hold" ? hold() : next !== "refuse";
  const routes = (names: string[]): Route[] =>
    names.map((name) => ({
      name,
      path: `/${name}`,
      canDeactivate,
      canActivate,
    }));
  const router = createRouter(routes(["home", "users"]), {
    logger: { level: "none" },
  });

  /** A call owes the measure of a start the logger heard in it. */
  const owe = (call: () => Promise<unknown>): void => {
    heard.length = 0;

    const promise = call();
    const starts = [...heard];
    const endedAs = (measure: string): void => {
      owed.push(
        ...starts.map(([label, at]) => measured(`${measure}:${label}`, at)),
      );
    };

    promise.then(
      () => {
        endedAs("router:transition");
      },
      (error: unknown) => {
        endedAs(
          (error as RouterError).code === errorCodes.TRANSITION_CANCELLED
            ? "router:transition-cancelled"
            : "router:transition-failed",
        );
      },
    );
  };

  if (replacesIn) {
    router.usePlugin(() => ({
      [replacesIn]: () => {
        getRoutesApi(router).replace(routes(["home", "users"]));
      },
    }));
  }

  return {
    owed,
    register: () => {
      router.usePlugin(loggerPluginFactory({ usePerformanceMarks: true }));
      router.usePlugin(() => ({
        onStart: () => {
          startedAt = lastMarkAt("router:start");
        },
        onTransitionStart: (toState, fromState) => {
          const label = `${fromState?.name ?? "(none)"}→${toState.name}`;

          heard.push([label, lastMarkAt(`router:transition-start:${label}`)]);
        },
      }));
    },
    start: (path) => {
      owe(() => router.start(path));
    },
    stop: () => {
      router.stop();

      if (startedAt !== undefined) {
        owed.push(measured("router:lifetime", startedAt));
        startedAt = undefined;
      }
    },
    navigate: (name, answer) => {
      next = answer;
      owe(() => router.navigate(name));
      next = "allow";
    },
    replace: (...names) => {
      getRoutesApi(router).replace(routes(names));
    },
    notFound: () => {
      router.navigateToNotFound("/gone");
    },
    release: () => {
      for (const letBy of held.splice(0)) {
        letBy();
      }
    },
  };
}

describe("User Timing: an interval is measured from its own start", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  test.prop(
    [arbSteps, fc.nat({ max: 3 }), arbReplacesIn, fc.constantFrom(1, 2)],
    {
      numRuns: NUM_RUNS.fast,
      // Registered while a leave is held: a random run seldom gets there.
      examples: [[["be held on leaving for users"], 2, undefined, 1]],
    },
  )(
    "every start the logger heard is measured once, by the end of its own call, and no other end is",
    async (steps, registeredAt, replacesIn, routers) => {
      vi.restoreAllMocks();
      performance.clearMarks();
      performance.clearMeasures();
      vi.spyOn(console, "error").mockImplementation(noop);
      const log = vi.spyOn(console, "log").mockImplementation(noop);

      vi.spyOn(console, "warn").mockImplementation(noop);
      const group = vi.spyOn(console, "group").mockImplementation(noop);
      const groupEnd = vi.spyOn(console, "groupEnd").mockImplementation(noop);
      const mark = vi.spyOn(performance, "mark");
      const measure = vi.spyOn(performance, "measure");
      const subjects = Array.from({ length: routers }, () =>
        makeSubject(replacesIn),
      );
      const all = async (act: (subject: Subject) => void): Promise<void> => {
        for (const subject of subjects) {
          act(subject);
        }

        await settled();
      };
      const calls = [
        ({ start }: Subject) => {
          start("/home");
        },
        ...steps.map((name) => STEPS[name]),
      ];

      for (const call of calls.slice(0, registeredAt)) {
        await all(call);
      }

      await all(({ register }) => {
        register();
      });

      for (const call of calls.slice(registeredAt)) {
        await all(call);
      }

      await all(({ release }) => {
        release();
      });

      // Taken before stop(), which closes a group its transition has left open.
      const openGroups = group.mock.calls.length - groupEnd.mock.calls.length;

      await all(({ stop }) => {
        stop();
      });

      const results = measure.mock.results;

      expect({
        measured: sorted(
          results.flatMap(({ type, value }) =>
            type === "return" ? [measured(value.name, value.startTime)] : [],
          ),
        ),
        failed: results.filter(({ type }) => type === "throw"),
        unlabelled: mark.mock.calls.filter(([name]) => name.endsWith(":")),
        left: performance
          .getEntries()
          .filter(({ name }) => name.startsWith("router:")),
        openGroups,
        lastLines: log.mock.calls.slice(-routers).map(([line]) => line),
      }).toStrictEqual({
        measured: sorted(subjects.flatMap(({ owed }) => owed)),
        failed: [],
        unlabelled: [],
        left: [],
        openGroups: 0,
        // Every router has its logger: with none, nothing is owed or measured.
        lastLines: subjects.map(() => "[logger-plugin] Router stopped"),
      });
    },
  );
});
