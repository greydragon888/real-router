import { afterEach, describe, expect, it } from "vitest";

import { createRouter, errorCodes, events } from "@real-router/core";
import { getLifecycleApi, getPluginApi } from "@real-router/core/api";

import type { Route, Router, RouterError, State } from "@real-router/core";

// The visitor opens a page, something holds that navigation, and they ask for
// the page they are on. The call is refused, and the navigation that was taking
// them away ends (#3513). A URL plugin comes through doors of its own, which
// leave the navigation alone: it also hands the router the steps that a script
// or the visitor takes inside the page.

const ROUTES: readonly Route[] = [
  { name: "list", path: "/list?page" },
  { name: "about", path: "/about" },
  { name: "report", path: "/report" },
  { name: "users", path: "/users", children: [{ name: "index", path: "/" }] },
];

/** Waits until the test releases it, and keeps the signal it was handed. */
class Gate {
  readonly reached: Promise<void>;
  signal: AbortSignal | undefined;

  #reach!: () => void;
  #open!: (allowed: boolean) => void;
  readonly #opened = new Promise<boolean>((resolve) => {
    this.#open = resolve;
  });

  constructor() {
    this.reached = new Promise((resolve) => {
      this.#reach = resolve;
    });
  }

  readonly wait = (signal: AbortSignal | undefined): Promise<boolean> => {
    this.signal = signal;
    this.#reach();

    return this.#opened;
  };

  release(): void {
    this.#open(true);
  }
}

/** What application code holds the navigation from the list to the report with. */
const HOLDS: readonly (readonly [
  label: string,
  install: (router: Router, gate: Gate) => void,
])[] = [
  [
    "its canActivate waits",
    (router, gate) => {
      getLifecycleApi(router).addActivateGuard(
        "report",
        () => (_toState, _fromState, signal) => gate.wait(signal),
      );
    },
  ],
  [
    "the page's canDeactivate waits",
    (router, gate) => {
      getLifecycleApi(router).addDeactivateGuard(
        "list",
        () => (_toState, _fromState, signal) => gate.wait(signal),
      );
    },
  ],
  [
    "a leave listener waits",
    (router, gate) => {
      holdLeave(router, gate);
    },
  ],
];

type Doors = readonly (readonly [
  label: string,
  ask: (router: Router) => Promise<State>,
])[];

/** The application's doors, each asked for the list. */
const DOORS: Doors = [
  ["navigate()", (router) => router.navigate("list")],
  ["navigateToDefault()", (router) => router.navigateToDefault()],
];

/** The doors of a plugin, each asked for the list. */
const PLUGIN_DOORS: Doors = [
  [
    "navigateToState()",
    (router) =>
      getPluginApi(router).navigateToState(
        getPluginApi(router).matchPath("/list")!,
      ),
  ],
  [
    "readPath().navigate()",
    (router) => getPluginApi(router).readPath("/list").navigate(),
  ],
];

/** Navigations that leave the page shown, and the call that names that page. */
const LEAVES: readonly (readonly [
  label: string,
  shown: readonly [name: string, search?: Record<string, string>],
  leave: (router: Router) => Promise<State>,
])[] = [
  ["to another route", ["list"], (router) => router.navigate("report")],
  [
    "to another query of its route",
    ["list", { page: "1" }],
    (router) => router.navigate("list", {}, { page: "2" }),
  ],
  [
    "to another route of its address",
    ["users"],
    (router) => router.navigate("users.index"),
  ],
];

/** Navigations that bring the page shown again. */
const REFRESHES: readonly (readonly [
  label: string,
  refresh: (router: Router) => Promise<State>,
])[] = [
  ["reload", (router) => router.navigate("list", {}, {}, { reload: true })],
  ["force", (router) => router.navigate("list", {}, {}, { force: true })],
];

const BOOM = new Error("boom");

/** What a guard does after it redirects to the list, and what the failure keeps. */
const VERDICTS: readonly (readonly [
  label: string,
  verdict: () => boolean,
  kept: unknown,
])[] = [
  [
    "refuses",
    () => false,
    expect.objectContaining({ code: errorCodes.CANNOT_ACTIVATE }),
  ],
  [
    "throws",
    () => {
      throw BOOM;
    },
    BOOM,
  ],
  ["allows", () => true, undefined],
];

/** The leave listeners are awaited on every navigation, a reload included. */
function holdLeave(router: Router, gate: Gate): void {
  router.subscribeLeave(async ({ signal }) => {
    await gate.wait(signal);
  });
}

/** Where a call ended: the route it opened, or the code it was refused with. */
const endOf = (call: Promise<State>): Promise<string> =>
  call.then(
    ({ name }) => name,
    (error: unknown) => (error as RouterError).code,
  );

const routers: Router[] = [];

/** A router on the list, with what it tells its observers and its logger. */
async function onTheList(): Promise<{
  router: Router;
  heard: string[];
  logged: string[];
}> {
  const heard: string[] = [];
  const logged: string[] = [];
  const router = createRouter([...ROUTES], {
    defaultRoute: "list",
    logger: {
      level: "none",
      callbackIgnoresLevel: true,
      callback: (level, _context, message) => {
        logged.push(`${level}: ${message}`);
      },
    },
  });

  routers.push(router);
  await router.start("/list");
  router.usePlugin(() => ({
    onTransitionSuccess: ({ name }) => {
      heard.push(`SUCCESS ${name}`);
    },
    onTransitionCancel: ({ name }, fromState) => {
      heard.push(`CANCEL ${fromState?.name ?? "-"} > ${name}`);
    },
    onTransitionError: (toState, _fromState, error) => {
      heard.push(
        `ERROR ${toState?.name ?? "-"} ${(error as RouterError).code}`,
      );
    },
  }));

  return { router, heard, logged };
}

describe("a call for the page shown, while a navigation is in flight (#3513)", () => {
  afterEach(() => {
    for (const router of routers.splice(0)) {
      router.dispose();
    }
  });

  it("the tables hold every row", () => {
    expect(HOLDS).toHaveLength(3);
    expect(DOORS).toHaveLength(2);
    expect(PLUGIN_DOORS).toHaveLength(2);
    expect(LEAVES).toHaveLength(3);
    expect(REFRESHES).toHaveLength(2);
    expect(VERDICTS).toHaveLength(3);
  });

  describe.each(HOLDS)("%s", (_hold, install) => {
    it.each(DOORS)(
      "%s is refused and cancels the navigation",
      async (_door, ask) => {
        const { router, heard, logged } = await onTheList();
        const shown = router.getState();
        const gate = new Gate();

        install(router, gate);

        const first = endOf(router.navigate("report"));

        await gate.reached;

        const second = await endOf(ask(router));
        const aborted = gate.signal?.aborted;

        gate.release();

        expect({
          first: await first,
          second,
          aborted,
          heard,
          logged,
        }).toStrictEqual({
          first: errorCodes.TRANSITION_CANCELLED,
          second: errorCodes.SAME_STATES,
          aborted: true,
          heard: ["ERROR list SAME_STATES", "CANCEL list > report"],
          logged: [],
        });
        expect(router.getState()).toBe(shown);
      },
    );

    it.each(PLUGIN_DOORS)(
      "%s is refused and leaves the navigation alone",
      async (_door, ask) => {
        const { router, heard } = await onTheList();
        const gate = new Gate();

        install(router, gate);

        const first = endOf(router.navigate("report"));

        await gate.reached;

        const second = await endOf(ask(router));

        gate.release();

        expect([await first, second]).toStrictEqual([
          "report",
          errorCodes.SAME_STATES,
        ]);
        expect(heard).toStrictEqual([
          "ERROR list SAME_STATES",
          "SUCCESS report",
        ]);
      },
    );
  });

  it.each(VERDICTS)(
    "a guard that redirects to it and then %s ends the navigation it guards",
    async (_label, verdict, kept) => {
      const { router, heard, logged } = await onTheList();
      const shown = router.getState();

      getLifecycleApi(router).addActivateGuard("report", () => () => {
        void router.navigate("list");

        return verdict();
      });

      const failure = await router
        .navigate("report")
        .catch((error: unknown) => error as RouterError);

      expect(failure).toMatchObject({ code: errorCodes.TRANSITION_CANCELLED });
      expect((failure as RouterError).getField("reason")).toStrictEqual(kept);
      expect(heard).toStrictEqual([
        "ERROR list SAME_STATES",
        "CANCEL list > report",
      ]);
      expect(logged).toStrictEqual([]);
      expect(router.getState()).toBe(shown);
    },
  );

  it.each(LEAVES)(
    "cancels one that leaves the page %s",
    async (_leave, [name, search], leave) => {
      const { router } = await onTheList();

      await router.navigate(name, {}, search, { force: true });

      const shown = router.getState();
      const gate = new Gate();

      holdLeave(router, gate);

      const first = endOf(leave(router));

      await gate.reached;

      const second = await endOf(router.navigate(name, {}, search));

      gate.release();

      expect([await first, second]).toStrictEqual([
        errorCodes.TRANSITION_CANCELLED,
        errorCodes.SAME_STATES,
      ]);
      expect(router.getState()).toBe(shown);
    },
  );

  it.each(REFRESHES)(
    "leaves alone one that brings the page again, by %s",
    async (_refresh, refresh) => {
      const { router, heard } = await onTheList();
      const shown = router.getState();
      const gate = new Gate();

      holdLeave(router, gate);

      const first = endOf(refresh(router));

      await gate.reached;

      const second = await endOf(router.navigate("list"));

      gate.release();

      expect([await first, second]).toStrictEqual([
        "list",
        errorCodes.SAME_STATES,
      ]);
      expect(heard).toStrictEqual(["ERROR list SAME_STATES", "SUCCESS list"]);
      expect(router.getState()).not.toBe(shown);
    },
  );

  it("leaves the navigation to the calls that name no page", async () => {
    const { router, heard } = await onTheList();
    const gate = new Gate();

    holdLeave(router, gate);

    const first = endOf(router.navigate("report"));

    await gate.reached;

    const second = await endOf(router.navigate("nowhere"));

    gate.release();

    expect([await first, second]).toStrictEqual([
      "report",
      errorCodes.ROUTE_NOT_FOUND,
    ]);
    expect(heard).toStrictEqual(["ERROR - ROUTE_NOT_FOUND", "SUCCESS report"]);
  });

  it("cancels nothing when nothing is in flight", async () => {
    const { router, heard } = await onTheList();

    await expect(endOf(router.navigate("list"))).resolves.toBe(
      errorCodes.SAME_STATES,
    );
    expect(heard).toStrictEqual(["ERROR list SAME_STATES"]);
  });

  // Both read the page shown after it is gone.
  it("is refused as it is when an observer of the refusal stops the router", async () => {
    const { router, heard } = await onTheList();
    const gate = new Gate();

    holdLeave(router, gate);
    getPluginApi(router).addEventListener(events.TRANSITION_ERROR, () => {
      router.stop();
    });

    const first = endOf(router.navigate("report"));

    await gate.reached;

    const second = await endOf(router.navigate("list"));

    gate.release();

    expect([await first, second]).toStrictEqual([
      errorCodes.TRANSITION_CANCELLED,
      errorCodes.SAME_STATES,
    ]);
    expect(heard).toStrictEqual([
      "ERROR list SAME_STATES",
      "CANCEL list > report",
    ]);
  });

  it("is refused as it is when that observer finds nothing in flight", async () => {
    const { router, heard } = await onTheList();

    getPluginApi(router).addEventListener(events.TRANSITION_ERROR, () => {
      router.stop();
    });

    await expect(endOf(router.navigate("list"))).resolves.toBe(
      errorCodes.SAME_STATES,
    );
    expect(heard).toStrictEqual(["ERROR list SAME_STATES"]);
  });

  it("CONTROL: a navigation to a third page writes the line that `logged` is empty of", async () => {
    const { router, heard, logged } = await onTheList();
    const gate = new Gate();

    getLifecycleApi(router).addActivateGuard(
      "report",
      () => () => gate.wait(undefined),
    );

    const first = endOf(router.navigate("report"));

    await gate.reached;
    await router.navigate("about");

    await expect(first).resolves.toBe(errorCodes.TRANSITION_CANCELLED);
    expect(heard).toStrictEqual(["CANCEL list > report", "SUCCESS about"]);
    expect(logged).toStrictEqual([
      expect.stringMatching(/^warn: Concurrent navigation detected/u),
    ]);
  });
});
