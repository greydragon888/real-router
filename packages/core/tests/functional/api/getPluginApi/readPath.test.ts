import { describe, expect, it } from "vitest";

import {
  createRouter,
  errorCodes,
  events,
  noMatch,
  RouterError,
  UNKNOWN_ROUTE,
} from "@real-router/core";
import {
  getLifecycleApi,
  getPluginApi,
  getRoutesApi,
} from "@real-router/core/api";

import { captureSyncThrow } from "../../../helpers";
import { watchProcess } from "../../../helpers/thenables";

import type { NavigationOptions, PathReading, Router } from "@real-router/core";
import type { PluginApi } from "@real-router/core/api";

/**
 * `PluginApi.readPath` (#3017): the one place an address is read for a
 * navigation. The reading tells what the address is and reports nothing; its
 * `navigate` acts on that answer, runs no callback of the reading again, and
 * fails as `router.navigate()` does — one object for the caller and every
 * observer, one line for what core does not expect.
 */

const THE_LINE = "error [router] Unexpected navigation error";

interface Watched {
  readonly router: Router;
  readonly api: PluginApi;
  /** The router's events, by name, in order. */
  readonly seen: string[];
  /** What `onTransitionError` received. */
  readonly errors: unknown[];
  /** The router's logger, a line for each report. */
  readonly logged: string[];
  /** How many times each callback of a route's address ran. */
  readonly ran: { decode: number; encode: number };
}

async function started(allowNotFound = true): Promise<Watched> {
  const logged: string[] = [];
  const seen: string[] = [];
  const errors: unknown[] = [];
  const ran = { decode: 0, encode: 0 };
  const router = createRouter(
    [
      { name: "home", path: "/" },
      {
        name: "item",
        path: "/item/:id",
        decodeParams: (channels) => {
          ran.decode++;

          return channels;
        },
        encodeParams: (channels) => {
          ran.encode++;

          return channels;
        },
      },
      {
        name: "gone",
        path: "/gone/:id",
        decodeParams: () => {
          throw noMatch();
        },
      },
    ],
    {
      allowNotFound,
      logger: {
        callback: (level, context, message) => {
          logged.push(`${level} [${context}] ${message}`);
        },
      },
    },
  );
  const api = getPluginApi(router);

  await router.start("/");

  api.addEventListener(events.TRANSITION_START, () => {
    seen.push("start");
  });
  api.addEventListener(events.TRANSITION_CANCEL, () => {
    seen.push("cancel");
  });
  api.addEventListener(events.TRANSITION_SUCCESS, () => {
    seen.push("success");
  });
  api.addEventListener(events.TRANSITION_ERROR, (toState, _from, error) => {
    seen.push(toState === undefined ? "error" : "error of a transition");
    errors.push(error);
  });
  logged.length = 0;

  return { router, api, seen, errors, logged, ran };
}

/** A route whose `decodeParams` throws `value`. */
function addRefusing(router: Router, value: unknown): void {
  getRoutesApi(router).add({
    name: "refusing",
    path: "/refusing/:id",
    decodeParams: () => {
      throw value;
    },
  });
}

/** What a promise rejected with; a promise that fulfils fails the cell. */
async function rejectionOf(promise: Promise<unknown>): Promise<unknown> {
  let state: unknown;

  try {
    state = await promise;
  } catch (error: unknown) {
    return error;
  }

  throw new Error(`fulfilled with ${JSON.stringify(state)}`);
}

/** What a door passes to `navigate`. */
const OPTIONS: readonly (readonly [
  which: string,
  options: NavigationOptions | undefined,
])[] = [
  ["no options", undefined],
  ["options", { replace: true }],
];

/** An address no route takes, and why. */
const OF_NO_ROUTE: readonly (readonly [why: string, address: string])[] = [
  ["no route matches", "/nowhere"],
  ["a route's decodeParams throws noMatch()", "/gone/1"],
];

/** The application code reading an address runs, each made to throw. */
const THROWERS: readonly (readonly [
  where: string,
  arrange: (router: Router, error: Error) => void,
])[] = [
  [
    "decodeParams",
    (router, error) => {
      addRefusing(router, error);
    },
  ],
  [
    "encodeParams",
    (router, error) => {
      getRoutesApi(router).add({
        name: "refusing",
        path: "/refusing/:id",
        encodeParams: () => {
          throw error;
        },
      });
    },
  ],
  [
    "forwardTo",
    (router, error) => {
      getRoutesApi(router).add({
        name: "refusing",
        path: "/refusing/:id",
        forwardTo: () => {
          throw error;
        },
      });
    },
  ],
  [
    "a forwardState interceptor",
    (router, error) => {
      getRoutesApi(router).add({ name: "refusing", path: "/refusing/:id" });
      getPluginApi(router).addInterceptor("forwardState", () => {
        throw error;
      });
    },
  ],
];

/** What a codec throws. */
const THROWN: readonly (readonly [kind: string, value: unknown])[] = [
  ["an Error", new Error("reading failed")],
  ["a RouterError of the application's code", new RouterError("APP")],
  ["a string", "reading failed"],
  ["a plain object", { reason: "reading failed" }],
  ["undefined", undefined],
];

/** What the departing route's guard does, and what the promise rejects with. */
const GUARDS: readonly (readonly [
  how: string,
  guard: () => boolean,
  rejection: object,
  line: boolean,
])[] = [
  [
    "refuses",
    () => false,
    { code: errorCodes.CANNOT_DEACTIVATE },
    /* line */ false,
  ],
  [
    "throws",
    () => {
      throw new Error("guard failed");
    },
    { message: "guard failed" },
    /* line */ true,
  ],
];

/** An address of each kind, under the option that makes it one. */
const ADDRESSES: readonly (readonly [
  kind: string,
  address: string,
  allowNotFound: boolean,
])[] = [
  ["of a route", "/item/1", true],
  ["that could not be read", "/refusing/1", true],
  ["of no route, tolerated", "/nowhere", true],
  ["of no route, strict", "/nowhere", false],
];

describe("PluginApi.readPath() — reading an address moves and reports nothing", () => {
  it("the tables above hold their rows: an empty one registers no cell, in silence", () => {
    expect(OPTIONS).toHaveLength(2);
    expect(OF_NO_ROUTE).toHaveLength(2);
    expect(THROWERS).toHaveLength(4);
    expect(THROWN).toHaveLength(5);
    expect(GUARDS).toHaveLength(2);
    expect(ADDRESSES).toHaveLength(4);
  });

  it("an address of a route: the state `matchPath` answers", async () => {
    const { api, seen, logged } = await started();
    const reading = api.readPath("/item/1?tab=a");

    expect(reading.state).toStrictEqual(api.matchPath("/item/1?tab=a"));
    expect(reading.state?.name).toBe("item");
    expect(reading.refused).toBeUndefined();
    expect({ seen, logged }).toStrictEqual({ seen: [], logged: [] });
  });

  it.each(OF_NO_ROUTE)(
    "%s, `allowNotFound: true`: the not-found page at it",
    async (_why, address) => {
      const { api, seen, logged } = await started();
      const { state, refused } = api.readPath(address);

      expect({ name: state?.name, path: state?.path, refused }).toStrictEqual({
        name: UNKNOWN_ROUTE,
        path: address,
        refused: undefined,
      });
      expect({ seen, logged }).toStrictEqual({ seen: [], logged: [] });
    },
  );

  it.each(OF_NO_ROUTE)(
    "%s, `allowNotFound: false`: neither a state nor a refusal",
    async (_why, address) => {
      const { api, seen, logged } = await started(false);
      const { state, refused } = api.readPath(address);

      expect({ state, refused }).toStrictEqual({
        state: undefined,
        refused: undefined,
      });
      expect({ seen, logged }).toStrictEqual({ seen: [], logged: [] });
    },
  );

  it.each(THROWERS)(
    "what %s throws is carried as `refused`, and leaves neither the call nor a report",
    async (_where, arrange) => {
      const error = new Error("reading failed");
      const { router, api, seen, logged } = await started();

      arrange(router, error);

      const reading = api.readPath("/refusing/1");

      expect(reading.state).toBeUndefined();
      expect(reading.refused).toBe(error);
      expect({ seen, logged }).toStrictEqual({ seen: [], logged: [] });
    },
  );

  it("the reading is frozen: nobody re-points the navigation another holder calls", async () => {
    const { router, api } = await started(false);

    addRefusing(router, new Error("reading failed"));

    expect(
      ["/item/1", "/nowhere", "/refusing/1"].map((address) =>
        Object.isFrozen(api.readPath(address)),
      ),
    ).toStrictEqual([true, true, true]);
  });
});

describe("PathReading.navigate() — an address of a route", () => {
  it("commits the state read, running no callback of the address again", async () => {
    const { router, api, seen, logged, ran } = await started();
    const reading = api.readPath("/item/1?tab=a");
    const read = { ...ran };
    const state = await reading.navigate();

    expect(read.decode).toBeGreaterThan(0);
    expect(read.encode).toBeGreaterThan(0);
    expect(ran).toStrictEqual(read);
    expect(state).toBe(router.getState());
    expect({ name: state.name, path: state.path }).toStrictEqual({
      name: reading.state?.name,
      path: reading.state?.path,
    });
    expect({ seen, logged }).toStrictEqual({
      seen: ["start", "success"],
      logged: [],
    });
  });

  it("carries the options to the transition", async () => {
    const { api } = await started();
    const state = await api.readPath("/item/1").navigate({ replace: true });

    expect(state.transition.replace).toBe(true);
  });
});

describe("PathReading.navigate() — an address that could not be read", () => {
  it.each(THROWN)(
    "%s: `refused`, the rejection and what the observers get are one object, and one line is written",
    async (_kind, value) => {
      const { router, api, seen, errors, logged } = await started();
      const before = router.getState();

      addRefusing(router, value);

      const reading = api.readPath("/refusing/1");
      const rejection = await rejectionOf(reading.navigate());

      expect(rejection).toBeInstanceOf(Error);
      expect(
        value instanceof Error ? rejection : (rejection as Error).cause,
      ).toBe(value);
      expect(reading.refused).toBe(rejection);
      expect(errors).toHaveLength(1);
      expect(errors[0]).toBe(rejection);
      expect({ seen, logged }).toStrictEqual({
        seen: ["error"],
        logged: [THE_LINE],
      });
      expect(router.getState()).toBe(before);
    },
  );

  it("a quiet cancel a codec throws rejects, and reaches no observer and no line", async () => {
    const cancel = new RouterError(errorCodes.TRANSITION_CANCELLED);
    const { router, api, seen, logged } = await started();

    addRefusing(router, cancel);

    await expect(
      rejectionOf(api.readPath("/refusing/1").navigate()),
    ).resolves.toBe(cancel);
    expect({ seen, logged }).toStrictEqual({ seen: [], logged: [] });
  });

  it("leaves the transition in flight alone", async () => {
    const { router, api, seen } = await started();
    let allow!: (verdict: boolean) => void;

    addRefusing(router, new Error("reading failed"));
    getLifecycleApi(router).addActivateGuard(
      "item",
      () => () =>
        new Promise<boolean>((resolve) => {
          allow = resolve;
        }),
    );

    const held = router.navigate("item", { id: "1" });

    await rejectionOf(api.readPath("/refusing/1").navigate());
    allow(true);

    await expect(held).resolves.toMatchObject({ name: "item" });
    expect(seen).toStrictEqual(["start", "error", "success"]);
  });
});

describe("PathReading.navigate() — an address of no route", () => {
  it.each(OPTIONS)(
    "`allowNotFound: false`, %s: rejects ROUTE_NOT_FOUND with the path, reported once and never logged",
    async (_which, options) => {
      const { router, api, seen, errors, logged } = await started(false);
      const before = router.getState();
      const rejection = await rejectionOf(
        api.readPath("/nowhere").navigate(options),
      );

      expect(rejection).toBeInstanceOf(RouterError);
      expect(rejection).toMatchObject({
        code: errorCodes.ROUTE_NOT_FOUND,
        path: "/nowhere",
      });
      expect(errors).toHaveLength(1);
      expect(errors[0]).toBe(rejection);
      expect({ seen, logged }).toStrictEqual({ seen: ["error"], logged: [] });
      expect(router.getState()).toBe(before);
    },
  );

  it("`allowNotFound: true`, no options: commits the page without a transition, once the departing route allows it", async () => {
    const { router, api, seen, logged } = await started();
    let asked = 0;

    getLifecycleApi(router).addDeactivateGuard("home", () => () => {
      asked++;

      return true;
    });

    const state = await api.readPath("/nowhere").navigate();

    expect(state).toBe(router.getState());
    expect({ name: state.name, path: state.path }).toStrictEqual({
      name: UNKNOWN_ROUTE,
      path: "/nowhere",
    });
    expect(asked).toBe(1);
    expect({ seen, logged }).toStrictEqual({ seen: ["success"], logged: [] });
  });

  it("`allowNotFound: true`, options: the page is a transition's target", async () => {
    const { router, api, seen } = await started();
    const state = await api
      .readPath("/nowhere")
      .navigate({ forceDeactivate: true });

    expect(state).toBe(router.getState());
    expect(state.path).toBe("/nowhere");
    expect(seen).toStrictEqual(["start", "success"]);
  });

  it("cancels the transition in flight, as router.navigateToNotFound() does", async () => {
    const { router, api, seen } = await started();

    getLifecycleApi(router).addActivateGuard(
      "item",
      () => () => new Promise<boolean>(() => {}),
    );

    const held = rejectionOf(router.navigate("item", { id: "1" }));

    await api.readPath("/nowhere").navigate();

    await expect(held).resolves.toMatchObject({
      code: errorCodes.TRANSITION_CANCELLED,
    });
    expect(router.getState()?.path).toBe("/nowhere");
    expect(seen).toStrictEqual(["start", "cancel", "success"]);
  });

  it("a page the router shows at that address stays, and is not announced again (#1448)", async () => {
    const { router, api, seen } = await started();
    const shown = await api.readPath("/nowhere").navigate();

    seen.length = 0;

    await expect(api.readPath("/nowhere").navigate()).resolves.toBe(shown);
    expect(router.getState()).toBe(shown);
    expect(seen).toStrictEqual([]);
  });

  it("a route's page the router shows at that address is left for the not-found page", async () => {
    const { router, api } = await started();
    let gone = false;

    getRoutesApi(router).add({
      name: "record",
      path: "/record/:id",
      decodeParams: (channels) => {
        if (gone) {
          throw noMatch();
        }

        return channels;
      },
    });
    await router.navigate("record", { id: "1" });
    gone = true;
    await api.readPath("/record/1").navigate();

    expect(router.getState()).toMatchObject({
      name: UNKNOWN_ROUTE,
      path: "/record/1",
    });
  });

  it("an address that could not be read is refused over the not-found page the router shows there", async () => {
    const { router, api, errors } = await started();
    const refusal = new Error("decode refused");
    const shown = router.navigateToNotFound("/refusing/1");

    addRefusing(router, refusal);

    await expect(api.readPath("/refusing/1").navigate()).rejects.toBe(refusal);
    expect(errors).toStrictEqual([refusal]);
    expect(router.getState()).toBe(shown);
  });

  it("the not-found page keeps the query of its address", async () => {
    const { router, api } = await started();
    const reading = api.readPath("/nowhere?from=mail");

    expect(reading.state?.path).toBe("/nowhere?from=mail");

    await reading.navigate({ replace: true });

    expect(router.getState()?.path).toBe("/nowhere?from=mail");
  });

  it("a page the router shows at another address is left for the one read", async () => {
    const { router, api, seen } = await started();

    await api.readPath("/nowhere").navigate();
    seen.length = 0;
    await api.readPath("/elsewhere").navigate();

    expect(router.getState()?.path).toBe("/elsewhere");
    expect(seen).toStrictEqual(["success"]);
  });

  it.each(GUARDS)(
    "a departing route whose guard %s rejects the promise: never a synchronous throw, reported once",
    async (_how, guard, expected, line) => {
      const { router, api, seen, errors, logged } = await started();
      const before = router.getState();

      getLifecycleApi(router).addDeactivateGuard("home", () => guard);

      const reading = api.readPath("/nowhere");
      const pending: Promise<unknown>[] = [];
      const thrown = captureSyncThrow(() => {
        pending.push(reading.navigate());
      });

      expect(thrown).toBeUndefined();

      const rejection = await rejectionOf(pending[0]);

      expect(rejection).toMatchObject(expected);
      expect(errors).toHaveLength(1);
      expect(errors[0]).toBe(rejection);
      expect({ seen, logged }).toStrictEqual({
        seen: ["error"],
        logged: line ? [THE_LINE] : [],
      });
      expect(router.getState()).toBe(before);
    },
  );
});

describe("PathReading.navigate() — the router cannot navigate", () => {
  const read = async (
    address: string,
    allowNotFound: boolean,
  ): Promise<Watched & { reading: PathReading }> => {
    const watched = await started(allowNotFound);

    addRefusing(watched.router, new Error("reading failed"));

    return { ...watched, reading: watched.api.readPath(address) };
  };

  it.each(ADDRESSES)(
    "an address %s, on a router that has stopped: ROUTER_NOT_STARTED, reported to nobody",
    async (_kind, address, allowNotFound) => {
      const { router, reading, seen, logged } = await read(
        address,
        allowNotFound,
      );

      router.stop();

      const process_ = await watchProcess(async () => {
        void reading.navigate();
      });

      await expect(rejectionOf(reading.navigate())).resolves.toMatchObject({
        code: errorCodes.ROUTER_NOT_STARTED,
      });
      expect(process_).toStrictEqual({ unhandled: [], uncaught: [] });
      expect({ seen, logged }).toStrictEqual({ seen: [], logged: [] });
    },
  );

  it.each(ADDRESSES)(
    "an address %s, on a disposed router: throws ROUTER_DISPOSED",
    async (_kind, address, allowNotFound) => {
      const { router, reading } = await read(address, allowNotFound);

      router.dispose();

      expect(captureSyncThrow(() => reading.navigate())).toMatchObject({
        code: errorCodes.ROUTER_DISPOSED,
      });
    },
  );

  it.each(ADDRESSES)(
    "an address %s, from inside a router notification: throws REENTRANT_NAVIGATION, as navigateToState() does",
    async (_kind, address, allowNotFound) => {
      const { router, api, reading } = await read(address, allowNotFound);
      const thrown: unknown[] = [];
      const unsubscribe = router.subscribe(() => {
        thrown.push(
          captureSyncThrow(() => api.navigateToState(api.makeState("home"))),
          captureSyncThrow(() => reading.navigate()),
        );
      });

      await router.navigate("item", { id: "2" });
      unsubscribe();

      expect(
        thrown.map((error) => (error as RouterError | undefined)?.code),
      ).toStrictEqual([
        errorCodes.REENTRANT_NAVIGATION,
        errorCodes.REENTRANT_NAVIGATION,
      ]);
      expect(router.getState()?.path).toBe("/item/2");
    },
  );
});
