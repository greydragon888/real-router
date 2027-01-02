import { format } from "node:util";

import { describe, expect, it, vi } from "vitest";

import {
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

import { captureSyncThrow } from "../../helpers";
import {
  CONTAINER_SHAPES,
  NON_OBJECT_CONTAINERS,
} from "../../helpers/hostileBags";
import { printsAsNode } from "../../helpers/nodeConsole";
import { watchProcess } from "../../helpers/thenables";

import type { Options, Params, Router, State } from "@real-router/core";

/**
 * Core reads what application code threw — its prototype, and the `code` of a
 * `RouterError` — and a read may itself throw (#3244, class D′ #3195,
 * requirements 3 and 4). At every door below the failure still reaches the
 * caller by the channel the door promises and every observer once, as one
 * object (#3088): an `Error` whose `cause` the value is. The net that logs a
 * rejection can read it, so the line goes through the router's logger.
 *
 * The console of these cells formats what it is handed, as Node's does, and so
 * throws on an `Error` whose `cause` is one of the two Proxies. The line then
 * goes out again with what the console threw in place of the failure, the
 * logger's callback hears the failure, and nothing is left unhandled.
 *
 * The whole body of `navigate()` and `navigateToDefault()` in the namespace is
 * under the net, as `navigateToState()`'s is: a throw anywhere in it rejects
 * the call rather than leaving it synchronously.
 */

const NAVIGATION_LINE = "[router] Unexpected navigation error";
const NOT_FOUND_LINE =
  "[router.navigateToNotFound] Unexpected navigation error";
const START_LINE = "[router.start] Unexpected start error";

/**
 * They stand in for the thrown value and for the `Error` that carries it: a
 * deep comparison, and the diff of a failed one, would read its prototype.
 */
const THE_VALUE = "the thrown value";
const ITS_CARRIER = "an Error whose cause it is";

/** The descriptor of a `code` that throws when it is read. */
const THROWING_CODE: PropertyDescriptor = {
  get: (): never => {
    throw new Error("code getter");
  },
};

/** Values a read by core throws on — of the prototype, or of `code`. */
const UNREADABLE: readonly (readonly [kind: string, build: () => unknown])[] = [
  [
    "a Proxy whose getPrototypeOf trap throws",
    () =>
      new Proxy(
        {},
        {
          getPrototypeOf: (): never => {
            throw new Error("prototype trap");
          },
        },
      ),
  ],
  [
    "a revoked Proxy",
    () => {
      const { proxy, revoke } = Proxy.revocable({}, {});

      revoke();

      return proxy;
    },
  ],
  [
    "an object on RouterError.prototype whose code getter throws",
    () =>
      Object.create(RouterError.prototype, { code: THROWING_CODE }) as unknown,
  ],
];

interface Door {
  readonly options?: Partial<Options>;
  /** Puts the throw where application code runs, before the call. */
  readonly arrange?: (router: Router) => void;
  readonly call: (router: Router) => Promise<unknown>;
}

/** An own enumerable getter that throws `value` when it is read. */
function throwingField(field: string, value: unknown): object {
  return Object.defineProperty({}, field, {
    enumerable: true,
    get: (): never => {
      throw value;
    },
  });
}

/** A route whose codec throws `value` as its address is read. */
const refuseAddress =
  (value: unknown) =>
  (router: Router): void => {
    getRoutesApi(router).add({
      name: "refusing",
      path: "/refusing/:id",
      decodeParams: () => {
        throw value;
      },
    });
  };

const toItem = (router: Router): Promise<State> =>
  router.navigate("item", { id: "1" });

const toDefault = (router: Router): Promise<State> =>
  router.navigateToDefault();

/** The public methods the navigation net serves, by where the value is thrown. */
const NAVIGATE_DOORS: readonly (readonly [
  door: string,
  open: (value: unknown) => Door,
])[] = [
  [
    "navigate(), a descriptor getter throws it",
    (value) => ({
      call: (router) =>
        router.navigate(throwingField("name", value) as { name: string }),
    }),
  ],
  [
    "navigate(), a params getter throws it",
    (value) => ({
      call: (router) =>
        router.navigate("item", throwingField("id", value) as Params),
    }),
  ],
  [
    "navigate(), a guard throws it",
    (value) => ({
      arrange: (router) => {
        getLifecycleApi(router).addActivateGuard("item", () => () => {
          throw value;
        });
      },
      call: toItem,
    }),
  ],
  [
    "navigate(), a subscribeLeave listener throws it",
    (value) => ({
      arrange: (router) => {
        router.subscribeLeave(() => {
          throw value;
        });
      },
      call: toItem,
    }),
  ],
  [
    "navigate(), an async guard rejects with it",
    (value) => ({
      arrange: (router) => {
        getLifecycleApi(router).addActivateGuard(
          "item",
          () => () => Promise.reject(value),
        );
      },
      call: toItem,
    }),
  ],
  [
    "navigate(), a subscribeLeave listener rejects with it",
    (value) => ({
      arrange: (router) => {
        router.subscribeLeave(() => Promise.reject(value));
      },
      call: toItem,
    }),
  ],
  [
    "navigateToDefault(), a defaultParams callback throws it",
    (value) => ({
      options: {
        defaultRoute: "item",
        defaultParams: (): never => {
          throw value;
        },
      },
      call: toDefault,
    }),
  ],
  [
    "navigateToDefault(), a subscribeLeave listener throws it",
    (value) => ({
      options: { defaultRoute: "item", defaultParams: { id: "1" } },
      arrange: (router) => {
        router.subscribeLeave(() => {
          throw value;
        });
      },
      call: toDefault,
    }),
  ],
  [
    "PluginApi.navigateToState(), a name getter throws it",
    (value) => ({
      call: (router) =>
        getPluginApi(router).navigateToState(
          throwingField("name", value) as State,
        ),
    }),
  ],
  [
    "PathReading.navigate(), a codec threw it as the address was read",
    (value) => ({
      arrange: refuseAddress(value),
      call: (router) => getPluginApi(router).readPath("/refusing/1").navigate(),
    }),
  ],
];

const boot = (router: Router): Promise<State> => router.start("/item/1");

/** Places of `start()` that may throw, on a router not started yet. */
const START_DOORS: readonly (readonly [
  door: string,
  open: (value: unknown) => Door,
])[] = [
  [
    "start(), an interceptor throws it",
    (value) => ({
      arrange: (router) => {
        getPluginApi(router).addInterceptor("start", (): never => {
          throw value;
        });
      },
      call: boot,
    }),
  ],
  [
    "start(), an interceptor rejects with it",
    (value) => ({
      arrange: (router) => {
        getPluginApi(router).addInterceptor("start", () =>
          Promise.reject(value),
        );
      },
      call: boot,
    }),
  ],
  [
    "start(), an async guard of the start route rejects with it",
    (value) => ({
      arrange: (router) => {
        getLifecycleApi(router).addActivateGuard(
          "item",
          () => () => Promise.reject(value),
        );
      },
      call: boot,
    }),
  ],
  [
    "start(), a guard of the start route throws it",
    (value) => ({
      arrange: (router) => {
        getLifecycleApi(router).addActivateGuard("item", () => () => {
          throw value;
        });
      },
      call: boot,
    }),
  ],
];

const cellsOf = (
  doors: typeof NAVIGATE_DOORS,
): {
  door: string;
  kind: string;
  open: (value: unknown) => Door;
  build: () => unknown;
}[] =>
  doors.flatMap(([door, open]) =>
    UNREADABLE.map(([kind, build]) => ({ door, kind, open, build })),
  );

const NAVIGATE_CELLS = cellsOf(NAVIGATE_DOORS);
const START_CELLS = cellsOf(START_DOORS);

/**
 * Values core can read. Every `Error` arrives as it is: core reads the `code`
 * of a `RouterError` alone, and takes whatever it finds there. The containers
 * carry a code core expects, which alone does not make them a `RouterError`.
 */
const READABLE: readonly (readonly [shape: string, value: unknown])[] = [
  ["an Error", new Error("getter failed")],
  [
    "an Error, no RouterError, whose code getter throws",
    Object.defineProperty(new Error("getter failed"), "code", THROWING_CODE),
  ],
  [
    "a RouterError whose code is not a string",
    Object.defineProperty(new RouterError("APP"), "code", { value: undefined }),
  ],
  ...CONTAINER_SHAPES.map(
    ([label, wrap]) =>
      [`a bag ${label}`, wrap({ code: errorCodes.SAME_STATES })] as const,
  ),
  ...NON_OBJECT_CONTAINERS,
];

interface Watched {
  readonly router: Router;
  /** What the router's logger reported, as its callback sees it. */
  readonly logged: string[];
  /** What `onTransitionError` received. */
  readonly observed: unknown[];
}

function watchedRouter({ options, arrange }: Partial<Door> = {}): Watched {
  const logged: string[] = [];
  const observed: unknown[] = [];
  const router = createRouter(
    [
      { name: "home", path: "/" },
      { name: "item", path: "/item/:id" },
    ],
    {
      ...options,
      logger: {
        callback: (level, context, message) => {
          logged.push(`${level} [${context}] ${message}`);
        },
      },
    },
  );

  router.usePlugin(() => ({
    onTransitionError: (_toState, _fromState, error) => {
      observed.push(error);
    },
  }));
  arrange?.(router);

  return { router, logged, observed };
}

async function startedRouter(door: Partial<Door> = {}): Promise<Watched> {
  const { arrange, ...rest } = door;
  const watched = watchedRouter(rest);

  await watched.router.start("/");
  arrange?.(watched.router);
  watched.logged.length = 0;

  return watched;
}

/** `THE_VALUE` and `ITS_CARRIER` for what they stand in for, `each` otherwise. */
const naming =
  (value: unknown) =>
  (each: unknown): unknown => {
    if (each === value) {
      return THE_VALUE;
    }

    return each instanceof Error && each.cause === value ? ITS_CARRIER : each;
  };

/** Puts a console that prints as Node's does in place of the test's. */
function nodeConsole() {
  const written: unknown[][] = [];
  const spy = vi
    .spyOn(console, "error")
    .mockImplementation(printsAsNode(written));

  return { spy, written };
}

/** What a report left: with the logger's callback, and on the console. */
interface Reported {
  readonly logged: string[];
  /** The line as core first handed it to the console. */
  readonly handed: unknown[] | undefined;
  /** The text of each line the console wrote. */
  readonly written: unknown[];
}

/** What the net writes about a value core cannot read, through the logger. */
const lineOf = (line: string): Reported => ({
  logged: [`error ${line}`],
  handed: [line, ITS_CARRIER],
  written: [line],
});

const NO_LINE: Reported = { logged: [], handed: undefined, written: [] };

const reportedBy = (
  logged: string[],
  { spy, written }: ReturnType<typeof nodeConsole>,
  name: (each: unknown) => unknown,
): Reported => ({
  logged,
  handed: spy.mock.calls.at(0)?.map((each) => name(each)),
  written: written.map(([line]) => line),
});

type Outcome =
  | { channel: "sync"; error: unknown }
  | { channel: "rejection"; error: unknown }
  | { channel: "resolved"; state: unknown };

/** The channel of the failure apart from its value: a sync throw is caught alone. */
async function outcomeOf(call: () => Promise<unknown>): Promise<Outcome> {
  let pending: Promise<unknown>;

  // eslint-disable-next-line sonarjs/no-try-promise -- the try captures the SYNC throw alone; the rejection half is awaited below, on its own
  try {
    pending = call();
  } catch (error: unknown) {
    return { channel: "sync", error };
  }

  try {
    return { channel: "resolved", state: await pending };
  } catch (error: unknown) {
    return { channel: "rejection", error };
  }
}

/** Runs `call` without `await`: what was logged, printed, observed, and left. */
async function leaveUnawaited(
  { router, logged, observed }: Watched,
  value: unknown,
  call: Door["call"],
): Promise<object> {
  const name = naming(value);
  const printed = nodeConsole();

  const seen = await watchProcess(async () => {
    void call(router);
  });

  return {
    ...reportedBy(logged, printed, name),
    observed: observed.map((each) => name(each)),
    // The line names the object the observers received.
    oneObject: printed.spy.mock.calls.at(0)?.[1] === observed[0],
    unhandled: seen.unhandled.map((each) => name(each)),
    uncaught: seen.uncaught.map((each) => name(each)),
  };
}

/** Runs `call` for a caller that catches: how it failed, and the same readings. */
async function catchOutcome(
  { router, logged, observed }: Watched,
  value: unknown,
  call: Door["call"],
): Promise<object> {
  const name = naming(value);
  const printed = nodeConsole();
  let outcome: Outcome | undefined;

  const seen = await watchProcess(async () => {
    outcome = await outcomeOf(() => call(router));
  });
  const caught =
    outcome !== undefined && "error" in outcome ? outcome.error : undefined;

  return {
    channel: outcome?.channel,
    caught: name(caught),
    ...reportedBy(logged, printed, name),
    observed: observed.map((each) => name(each)),
    oneObject: caught === observed[0],
    unhandled: seen.unhandled.map((each) => name(each)),
    uncaught: seen.uncaught.map((each) => name(each)),
  };
}

/** What core refused another router's navigation with, its `code` redefined. */
async function unreadableEnd(): Promise<unknown> {
  const other = createRouter([
    { name: "home", path: "/" },
    { name: "closed", path: "/closed", canActivate: () => () => false },
  ]);

  await other.start("/");

  const end: unknown = await other
    .navigate("closed")
    .catch((error: unknown) => error);

  other.dispose();

  return Object.defineProperty(end as RouterError, "code", THROWING_CODE);
}

const NOTHING_LEFT = { oneObject: true, unhandled: [], uncaught: [] };

describe("a thrown value core cannot read (#3244)", () => {
  it("CONTROL — the watch sees a rejection a `.catch()` reaction leaves", async () => {
    const fault = new Error("the reaction threw");

    const seen = await watchProcess(async () => {
      void Promise.reject(new Error("handled")).catch(() => {
        throw fault;
      });
    });

    expect(seen).toStrictEqual({ unhandled: [fault], uncaught: [] });
  });

  it("each table registers its cells: fourteen doors, three values", () => {
    expect(NAVIGATE_DOORS).toHaveLength(10);
    expect(START_DOORS).toHaveLength(4);
    expect(UNREADABLE).toHaveLength(3);
    expect(NAVIGATE_CELLS).toHaveLength(30);
    expect(START_CELLS).toHaveLength(12);
  });

  it.each(NAVIGATE_CELLS)(
    "$door — $kind: left without `await`, it is one line and one report, and nothing is unhandled",
    async ({ open, build }) => {
      const value = build();
      const door = open(value);
      const watched = await startedRouter(door);

      await expect(
        leaveUnawaited(watched, value, door.call),
      ).resolves.toStrictEqual({
        ...NOTHING_LEFT,
        ...lineOf(NAVIGATION_LINE),
        observed: [ITS_CARRIER],
      });

      watched.router.dispose();
    },
  );

  it.each(NAVIGATE_CELLS)(
    "$door — $kind: a caller that awaits it gets the rejection the observers got, and the same line is written",
    async ({ open, build }) => {
      const value = build();
      const door = open(value);
      const watched = await startedRouter(door);

      await expect(
        catchOutcome(watched, value, door.call),
      ).resolves.toStrictEqual({
        ...NOTHING_LEFT,
        ...lineOf(NAVIGATION_LINE),
        channel: "rejection",
        caught: ITS_CARRIER,
        observed: [ITS_CARRIER],
      });

      watched.router.dispose();
    },
  );

  it.each(START_CELLS)(
    "$door — $kind: left without `await`, it is one line and one report, and nothing is unhandled",
    async ({ open, build }) => {
      const value = build();
      const door = open(value);
      const watched = watchedRouter(door);

      await expect(
        leaveUnawaited(watched, value, door.call),
      ).resolves.toStrictEqual({
        ...NOTHING_LEFT,
        ...lineOf(START_LINE),
        observed: [ITS_CARRIER],
      });

      watched.router.dispose();
    },
  );

  it.each(START_CELLS)(
    "$door — $kind: a caller that awaits it gets the rejection the observers got, and no line is written",
    async ({ open, build }) => {
      const value = build();
      const door = open(value);
      const watched = watchedRouter(door);

      await expect(
        catchOutcome(watched, value, door.call),
      ).resolves.toStrictEqual({
        ...NOTHING_LEFT,
        ...NO_LINE,
        channel: "rejection",
        caught: ITS_CARRIER,
        observed: [ITS_CARRIER],
      });

      watched.router.dispose();
    },
  );

  it.each(UNREADABLE)(
    "navigateToNotFound(), a canDeactivate guard throws it — %s: thrown to the caller as the observers got it, and one line is written",
    async (_kind, build) => {
      const value = build();
      const { router, logged, observed } = await startedRouter({
        arrange: (started) => {
          getLifecycleApi(started).addDeactivateGuard("home", () => () => {
            throw value;
          });
        },
      });
      const name = naming(value);
      const printed = nodeConsole();
      const thrown = captureSyncThrow(() =>
        router.navigateToNotFound("/nowhere"),
      );

      expect({
        thrown: name(thrown),
        observed: observed.map((each) => name(each)),
        oneObject: thrown === observed[0],
        ...reportedBy(logged, printed, name),
      }).toStrictEqual({
        thrown: ITS_CARRIER,
        observed: [ITS_CARRIER],
        oneObject: true,
        ...lineOf(NOT_FOUND_LINE),
      });

      router.dispose();
    },
  );

  it.each(UNREADABLE)(
    "PluginApi.readPath(), a codec throws it — %s: the reading carries it, and reports nothing",
    async (_kind, build) => {
      const value = build();
      const { router, logged, observed } = await startedRouter({
        arrange: refuseAddress(value),
      });
      const { state, refused } = getPluginApi(router).readPath("/refusing/1");

      expect({
        state,
        refused: naming(value)(refused),
        observed,
        logged,
      }).toStrictEqual({
        state: undefined,
        refused: ITS_CARRIER,
        observed: [],
        logged: [],
      });

      router.dispose();
    },
  );

  it.each(NAVIGATE_DOORS)(
    "%s — another navigation's end whose code cannot be read: a caller that awaits it gets the rejection the observers got",
    async (_door, open) => {
      const value = await unreadableEnd();
      const door = open(value);
      const watched = await startedRouter(door);

      await expect(
        catchOutcome(watched, value, door.call),
      ).resolves.toStrictEqual({
        ...NOTHING_LEFT,
        ...lineOf(NAVIGATION_LINE),
        channel: "rejection",
        caught: ITS_CARRIER,
        observed: [ITS_CARRIER],
      });

      watched.router.dispose();
    },
  );

  it("the readable table registers its cells: three Errors, six containers, six non-objects", () => {
    expect(READABLE).toHaveLength(15);
  });

  it.each(READABLE)(
    "CONTROL — %s, which core can read, goes to the router's logger with no throw beside it",
    async (_shape, value) => {
      const watched = await startedRouter();
      const arrives = value instanceof Error ? THE_VALUE : ITS_CARRIER;

      await expect(
        leaveUnawaited(watched, value, (router) =>
          router.navigate("item", throwingField("id", value) as Params),
        ),
      ).resolves.toStrictEqual({
        ...NOTHING_LEFT,
        logged: [`error ${NAVIGATION_LINE}`],
        handed: [NAVIGATION_LINE, arrives],
        written: [NAVIGATION_LINE],
        observed: [arrives],
      });

      watched.router.dispose();
    },
  );

  it("a line the console refuses goes out again with what the console threw, the logger's callback hears the failure, and nothing is unhandled", async () => {
    const thrown = new Error("getter failed");
    const consoleFault = new Error("console.error threw");
    const { router, logged } = await startedRouter();
    let throwsNext = true;
    const printed = vi.spyOn(console, "error").mockImplementation(() => {
      if (throwsNext) {
        throwsNext = false;

        throw consoleFault;
      }
    });

    const seen = await watchProcess(async () => {
      void router.navigate("item", throwingField("id", thrown) as Params);
    });

    expect({ logged, printed: printed.mock.calls, seen }).toStrictEqual({
      logged: [`error ${NAVIGATION_LINE}`],
      printed: [
        [NAVIGATION_LINE, thrown],
        [NAVIGATION_LINE, consoleFault],
      ],
      seen: { unhandled: [], uncaught: [] },
    });

    router.dispose();
  });
});

/**
 * A throw out of the body of `navigate()` or `navigateToDefault()` of the
 * namespace, through the public API: the body announces its own refusal,
 * `ROUTE_NOT_FOUND`, a listener of it throws, and the logger cannot print the
 * listener's error because `console.error` throws.
 */
const BODY_DOORS: readonly (readonly [
  door: string,
  options: Partial<Options>,
  call: (router: Router) => Promise<unknown>,
])[] = [
  [
    "navigate() to a route that does not exist",
    {},
    (router) => router.navigate("nope"),
  ],
  [
    "navigateToDefault() to a defaultRoute that does not exist",
    { defaultRoute: () => "nope" },
    (router) => router.navigateToDefault(),
  ],
];

describe("a throw in the namespace's body rejects the call (#3244)", () => {
  it("the table registers its cells: two doors", () => {
    expect(BODY_DOORS).toHaveLength(2);
  });

  it.each(BODY_DOORS)(
    "%s: a listener's throw the logger cannot print rejects the promise",
    async (_door, options, call) => {
      const router = createRouter(
        [
          { name: "home", path: "/" },
          { name: "item", path: "/item/:id" },
        ],
        options,
      );

      await router.start("/");

      const listenerFault = new Error("listener threw");
      const consoleFault = new Error("console.error threw");
      const listenerLine = `[router] Error in listener for ${events.TRANSITION_ERROR}:`;

      getPluginApi(router).addEventListener(events.TRANSITION_ERROR, () => {
        throw listenerFault;
      });

      const printed = vi
        .spyOn(console, "error")
        .mockImplementation((line: unknown) => {
          if (line === listenerLine) {
            throw consoleFault;
          }
        });
      let outcome: Outcome | undefined;

      const seen = await watchProcess(async () => {
        outcome = await outcomeOf(() => call(router));
      });

      expect({ outcome, printed: printed.mock.calls, seen }).toStrictEqual({
        outcome: { channel: "rejection", error: consoleFault },
        printed: [
          [listenerLine, listenerFault],
          [listenerLine, consoleFault],
          [NAVIGATION_LINE, consoleFault],
        ],
        seen: { unhandled: [], uncaught: [] },
      });

      router.dispose();
    },
  );
});

/** An `Error` of the application's own that Node's console cannot print. */
function unprintableError(): Error {
  const { proxy, revoke } = Proxy.revocable({}, {});

  revoke();

  return new Error("application", { cause: proxy });
}

/** The ways the logger's `callback` fails with it, and the line core writes of each. */
const FAILING_CALLBACKS: readonly (readonly [
  way: string,
  line: string,
  callback: () => unknown,
])[] = [
  [
    "throws",
    "[router] Error in callback:",
    () => {
      throw unprintableError();
    },
  ],
  [
    "rejects with",
    "[router] Error in async callback:",
    () => Promise.reject(unprintableError()),
  ],
];

describe("an error the console cannot print stays inside the report (#3244)", () => {
  it("the table registers its cells: two ways a callback fails", () => {
    expect(FAILING_CALLBACKS).toHaveLength(2);
  });

  it("CONTROL — formatting it throws, as Node's console does", () => {
    expect(() => format(unprintableError())).toThrow(TypeError);
  });

  it("a subscribe() listener throws it: the navigation succeeds, and the next listener hears it", async () => {
    const { router } = await startedRouter();
    const heard: string[] = [];

    router.subscribe(() => {
      throw unprintableError();
    });
    router.subscribe(({ route }) => {
      heard.push(route.name);
    });

    const { written } = nodeConsole();
    const state = await toItem(router);

    expect({
      state: state.name,
      heard,
      written: written.map(([line]) => line),
    }).toStrictEqual({
      state: "item",
      heard: ["item"],
      written: [`[router] Error in listener for ${events.TRANSITION_SUCCESS}:`],
    });

    router.dispose();
  });

  it.each(FAILING_CALLBACKS)(
    "the logger's callback %s it: the navigation that logged succeeds, and nothing is left unhandled",
    async (_way, line, callback) => {
      const router = createRouter(
        [
          { name: "home", path: "/" },
          { name: "item", path: "/item/:id" },
        ],
        { logger: { callback } },
      );

      await router.start("/");
      router.subscribe(() => {
        throw new Error("listener threw");
      });

      const { written } = nodeConsole();
      let state: State | undefined;

      const seen = await watchProcess(async () => {
        state = await toItem(router);
      });

      expect({
        state: state?.name,
        written: written.map(([text]) => text),
        seen,
      }).toStrictEqual({
        state: "item",
        written: [
          `[router] Error in listener for ${events.TRANSITION_SUCCESS}:`,
          line,
        ],
        seen: { unhandled: [], uncaught: [] },
      });

      router.dispose();
    },
  );
});
