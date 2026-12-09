// A handler the adapter calls itself (#3116): its synchronous throw and its
// rejection take one channel — Vue's error pipeline, an ancestor's
// `onErrorCaptured` and then `app.config.errorHandler` — with the info string
// Vue gives when it calls a handler of that kind.

import { getLifecycleApi } from "@real-router/core/api";
import { flushPromises, mount } from "@vue/test-utils";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  expectTypeOf,
  it,
  vi,
} from "vitest";
import { KeepAlive, defineComponent, h, onErrorCaptured, ref } from "vue";

import { Link } from "../../src/components/Link";
import { RouterErrorBoundary } from "../../src/components/RouterErrorBoundary";
import { RouteView } from "../../src/components/RouteView";
import { useRoute } from "../../src/composables/useRoute";
import { useRouteEnter } from "../../src/composables/useRouteEnter";
import { RouterProvider } from "../../src/RouterProvider";
import { createTestRouterWithADefaultRouter } from "../helpers";

import type { RouterErrorBoundaryProps } from "../../src/components/RouterErrorBoundary";
import type { RouteEnterHandler } from "../../src/composables/useRouteEnter";
import type { Router } from "@real-router/core";
import type { VueWrapper } from "@vue/test-utils";
import type { Component, ComponentPublicInstance } from "vue";

type Handler = (...args: unknown[]) => unknown;

type ErrorHandler = (
  error: unknown,
  instance: ComponentPublicInstance | null,
  info: string,
) => void;

interface Place {
  readonly name: string;
  /** The info string Vue passes for a handler of this kind. */
  readonly info: string;
  /** The component whose instance the pipeline names. */
  readonly owner: string;
  readonly content: (handler: Handler) => unknown;
  readonly act: (router: Router, wrapper: VueWrapper) => Promise<unknown>;
}

const LinkAsComponent = Link as unknown as Component;

const EnterProbe = (handler: Handler) =>
  defineComponent({
    name: "EnterProbe",
    setup() {
      useRouteEnter(handler);

      return () => h("span", "entered");
    },
  });

/** A page that shows its Link only while the router is on the start route. */
const StartPage = (onClick: Handler) =>
  defineComponent({
    name: "StartPage",
    setup() {
      const { route } = useRoute();

      return () =>
        route.value.name === "test"
          ? h(
              LinkAsComponent,
              { routeName: "one-more-test", onClick },
              { default: () => "go" },
            )
          : h("span", "left");
    },
  });

const PLACES: readonly Place[] = [
  {
    name: "<Link @click>",
    info: "native event handler",
    owner: "Link",
    content: (handler) =>
      h(
        LinkAsComponent,
        { routeName: "one-more-test", onClick: handler },
        { default: () => "go" },
      ),
    act: (_router, wrapper) => wrapper.find("a").trigger("click"),
  },
  {
    name: "useRouteEnter",
    info: "watcher callback",
    owner: "EnterProbe",
    content: (handler) => h(EnterProbe(handler)),
    act: (router) => router.navigate("about"),
  },
  {
    name: "useRouteEnter on the navigation that mounts it",
    info: "mounted hook",
    owner: "EnterProbe",
    content: (handler) =>
      h(
        RouteView,
        { nodeName: "" },
        {
          default: () => [
            h(
              RouteView.Match,
              { segment: "about" },
              { default: () => h(EnterProbe(handler)) },
            ),
          ],
        },
      ),
    act: (router) => router.navigate("about"),
  },
  {
    name: "RouterErrorBoundary onError",
    info: "watcher callback",
    owner: "RouterErrorBoundary",
    content: (handler) =>
      h(
        RouterErrorBoundary,
        { fallback: () => h("span", "fallback"), onError: handler },
        { default: () => h("span", "child") },
      ),
    act: (router) => {
      getLifecycleApi(router).addActivateGuard("about", () => () => false);

      return router.navigate("about").catch(() => undefined);
    },
  },
];

const FAILURES = [
  {
    name: "a synchronous throw",
    handler: (error: Error): Handler => {
      return () => {
        throw error;
      };
    },
    /** Where the error lands when the pipeline throws it back. */
    escapesAs: "uncaught",
  },
  {
    name: "a rejection",
    handler: (error: Error): Handler => {
      return () => Promise.reject(error);
    },
    escapesAs: "unhandled",
  },
  {
    name: "a thenable that rejects",
    handler: (error: Error): Handler => {
      return () => ({
        // eslint-disable-next-line unicorn/no-thenable -- a value carrying `then` and no `catch` is the shape under test
        then(_onFulfilled: unknown, onRejected: (reason: unknown) => void) {
          onRejected(error);
        },
      });
    },
    escapesAs: "unhandled",
  },
] as const;

const CELLS = PLACES.flatMap((place) =>
  FAILURES.map((failure) => ({ place, failure })),
);

const NOTHING_ESCAPED = { unhandled: [], uncaught: [] };

function mountPlace(
  router: Router,
  content: () => unknown,
  options: {
    errorHandler?: ErrorHandler;
    captured?: (error: unknown, info: string) => boolean | undefined;
  } = {},
) {
  const { captured, errorHandler } = options;

  return mount(
    defineComponent({
      setup() {
        if (captured) {
          onErrorCaptured((error, _instance, info) => captured(error, info));
        }

        return () => h(RouterProvider, { router }, { default: content });
      },
    }),
    errorHandler ? { global: { config: { errorHandler } } } : {},
  );
}

/**
 * Runs `run` and lets it settle with the process-level fault listeners
 * detached — vitest's among them — and returns what reached them. The shape
 * is `watchProcess` in core's `thenable-adoption-3110.test.ts`.
 */
async function watchPlatform(run: () => Promise<unknown>) {
  const seen = { unhandled: [] as unknown[], uncaught: [] as unknown[] };
  const previousUnhandled = process.listeners("unhandledRejection");
  const previousUncaught = process.listeners("uncaughtException");
  const onUnhandled = (reason: unknown) => {
    seen.unhandled.push(reason);
  };
  const onUncaught = (error: unknown) => {
    seen.uncaught.push(error);
  };

  process.removeAllListeners("unhandledRejection");
  process.removeAllListeners("uncaughtException");
  process.on("unhandledRejection", onUnhandled);
  process.on("uncaughtException", onUncaught);

  try {
    await run();
    await flushPromises();
    await new Promise((resolve) => setTimeout(resolve, 0));
  } finally {
    process.off("unhandledRejection", onUnhandled);
    process.off("uncaughtException", onUncaught);

    for (const listener of previousUnhandled) {
      process.on("unhandledRejection", listener);
    }

    for (const listener of previousUncaught) {
      process.on("uncaughtException", listener);
    }
  }

  return seen;
}

describe("a handler's throw and rejection reach Vue's error pipeline (#3116)", () => {
  let router: Router;

  beforeEach(async () => {
    router = createTestRouterWithADefaultRouter();
    await router.start("/");
  });

  afterEach(() => {
    router.stop();
  });

  it("covers every place with every failure, each failure of its own shape", async () => {
    expect(PLACES.map((place) => place.name)).toStrictEqual([
      "<Link @click>",
      "useRouteEnter",
      "useRouteEnter on the navigation that mounts it",
      "RouterErrorBoundary onError",
    ]);
    expect(FAILURES.map((failure) => failure.name)).toStrictEqual([
      "a synchronous throw",
      "a rejection",
      "a thenable that rejects",
    ]);
    expect(
      new Set(
        CELLS.map(({ place, failure }) => `${place.name}/${failure.name}`),
      ).size,
    ).toBe(12);

    const probe = new Error("probe");
    const [throws, rejects, thenable] = FAILURES.map((failure) =>
      failure.handler(probe),
    );
    const bare = thenable() as { then?: unknown; catch?: unknown };

    expect(throws).toThrow(probe);
    await expect(rejects()).rejects.toBe(probe);
    expect(typeof bare.then).toBe("function");
    expect(bare.catch).toBeUndefined();
  });

  it.each(CELLS)(
    "$place.name — $failure.name reaches app.config.errorHandler once, named by its owner",
    async ({ place, failure }) => {
      const error = new Error(`${place.name}: ${failure.name}`);
      const errorHandler = vi.fn<ErrorHandler>();
      const wrapper = mountPlace(
        router,
        () => place.content(failure.handler(error)),
        { errorHandler },
      );

      const platform = await watchPlatform(() => place.act(router, wrapper));

      expect(errorHandler).toHaveBeenCalledTimes(1);

      const [reported, instance, info] = errorHandler.mock.calls[0];

      expect(reported).toBe(error);
      expect(instance?.$options.name).toBe(place.owner);
      expect(info).toBe(place.info);
      expect(platform).toStrictEqual(NOTHING_ESCAPED);

      wrapper.unmount();
    },
  );

  it.each(CELLS)(
    "$place.name — $failure.name reaches an ancestor's onErrorCaptured first",
    async ({ place, failure }) => {
      const error = new Error(`${place.name}: ${failure.name}`);
      const errorHandler = vi.fn<ErrorHandler>();
      const captured = vi.fn<(error: unknown, info: string) => boolean>(
        () => false,
      );
      const wrapper = mountPlace(
        router,
        () => place.content(failure.handler(error)),
        { errorHandler, captured },
      );

      const platform = await watchPlatform(() => place.act(router, wrapper));

      expect(captured).toHaveBeenCalledTimes(1);
      expect(captured).toHaveBeenCalledWith(error, place.info);
      expect(errorHandler).not.toHaveBeenCalled();
      expect(platform).toStrictEqual(NOTHING_ESCAPED);

      wrapper.unmount();
    },
  );

  it("useRouteEnter on a mount in the patch that wakes its kept-alive branch reaches app.config.errorHandler as a mounted hook", async () => {
    const error = new Error("a mount its branch woke");
    const errorHandler = vi.fn<ErrorHandler>();
    const View = EnterProbe(() => Promise.reject(error));
    // The section's own RouteView mounts the view page inside the waking patch.
    const section = () =>
      h(
        RouteView,
        { nodeName: "users" },
        {
          default: () => [
            h(
              RouteView.Match,
              { segment: "list" },
              { default: () => h("span", "list") },
            ),
            h(RouteView.Match, { segment: "view" }, { default: () => h(View) }),
          ],
        },
      );
    const wrapper = mountPlace(
      router,
      () =>
        h(
          RouteView,
          { nodeName: "", keepAlive: true },
          {
            default: () => [
              h(RouteView.Match, { segment: "users" }, { default: section }),
              h(
                RouteView.Match,
                { segment: "about" },
                { default: () => h("span", "about") },
              ),
            ],
          },
        ),
      { errorHandler },
    );

    const platform = await watchPlatform(async () => {
      await router.navigate("users.list");
      await flushPromises();
      await router.navigate("about");
      await flushPromises();
      await router.navigate("users.view", { id: "1" });
    });

    expect(errorHandler).toHaveBeenCalledTimes(1);

    const [reported, instance, info] = errorHandler.mock.calls[0];

    expect(reported).toBe(error);
    expect(instance?.$options.name).toBe("EnterProbe");
    expect(info).toBe("mounted hook");
    expect(platform).toStrictEqual(NOTHING_ESCAPED);

    wrapper.unmount();
  });

  it("useRouteEnter on a mount that waited for local state to wake its kept-alive branch reaches app.config.errorHandler as an activated hook", async () => {
    const error = new Error("a mount that waited");
    const errorHandler = vi.fn<ErrorHandler>();
    const View = EnterProbe(() => Promise.reject(error));
    const shown = ref(true);
    const withView = ref(false);
    const Branch = defineComponent({
      setup: () => () => (withView.value ? h(View) : h("p", "empty")),
    });
    const Other = defineComponent({ setup: () => () => h("p", "other") });
    const wrapper = mountPlace(
      router,
      () => h(KeepAlive, null, [shown.value ? h(Branch) : h(Other)]),
      { errorHandler },
    );

    const platform = await watchPlatform(async () => {
      await router.navigate("about");
      await flushPromises();
      shown.value = false;
      await flushPromises();
      withView.value = true; // it mounts inside the sleeping branch
      await flushPromises();
      shown.value = true; // no navigation wakes it
    });

    expect(errorHandler).toHaveBeenCalledTimes(1);

    const [reported, instance, info] = errorHandler.mock.calls[0];

    expect(reported).toBe(error);
    expect(instance?.$options.name).toBe("EnterProbe");
    expect(info).toBe("activated hook");
    expect(platform).toStrictEqual(NOTHING_ESCAPED);

    wrapper.unmount();
  });
});

describe("<Link @click>: a failing handler leaves the navigation and its siblings (#1352, #3116)", () => {
  let router: Router;

  beforeEach(async () => {
    router = createTestRouterWithADefaultRouter();
    await router.start("/");
  });

  afterEach(() => {
    router.stop();
  });

  const clickLink = async (onClick: unknown, errorHandler?: ErrorHandler) => {
    const wrapper = mountPlace(
      router,
      () =>
        h(
          LinkAsComponent,
          { routeName: "one-more-test", onClick },
          { default: () => "go" },
        ),
      errorHandler ? { errorHandler } : {},
    );
    const platform = await watchPlatform(() =>
      wrapper.find("a").trigger("click"),
    );

    wrapper.unmount();

    expect(platform).toStrictEqual(NOTHING_ESCAPED);
  };

  it.each(FAILURES)("navigates after $name", async (failure) => {
    const errorHandler = vi.fn<ErrorHandler>();

    await clickLink(failure.handler(new Error(failure.name)), errorHandler);

    expect(errorHandler).toHaveBeenCalledTimes(1);
    expect(router.getState()?.name).toBe("one-more-test");
  });

  it.each([false, 0, { value: 1 }])(
    "a handler that returns %o, as an inline template expression does, is not reported",
    async (value) => {
      const errorHandler = vi.fn<ErrorHandler>();

      await clickLink(() => value, errorHandler);

      expect(errorHandler).not.toHaveBeenCalled();
      expect(router.getState()?.name).toBe("one-more-test");
    },
  );

  it("array form — each handler's failure is reported, every sibling runs, the Link navigates", async () => {
    const errorHandler = vi.fn<ErrorHandler>();
    const thrown = new Error("first throws");
    const rejected = new Error("second rejects");
    const third = vi.fn();

    await clickLink(
      [
        () => {
          throw thrown;
        },
        () => Promise.reject(rejected),
        third,
      ],
      errorHandler,
    );

    expect(errorHandler.mock.calls.map(([error]) => error)).toStrictEqual([
      thrown,
      rejected,
    ]);
    expect(third).toHaveBeenCalledTimes(1);
    expect(router.getState()?.name).toBe("one-more-test");
  });

  it("a handler that prevents default and then rejects stops the navigation and is reported", async () => {
    const errorHandler = vi.fn<ErrorHandler>();
    const error = new Error("prevented, then rejected");

    await clickLink(async (evt: MouseEvent) => {
      evt.preventDefault();
      await Promise.resolve();

      throw error;
    }, errorHandler);

    expect(errorHandler).toHaveBeenCalledWith(
      error,
      expect.anything(),
      "native event handler",
    );
    expect(router.getState()?.name).toBe("test");
  });

  it.each(FAILURES)(
    "an errorHandler that navigates after $name has the last word",
    async (failure) => {
      const errorHandler = vi.fn<ErrorHandler>(() => {
        router.navigate("about").catch(() => undefined);
      });

      await clickLink(failure.handler(new Error(failure.name)), errorHandler);

      expect(errorHandler).toHaveBeenCalledTimes(1);
      expect(router.getState()?.name).toBe("about");
    },
  );

  it("a rejection that settles after the navigation unmounted the Link still reaches app.config.errorHandler", async () => {
    const errorHandler = vi.fn<ErrorHandler>();
    const error = new Error("settles after the Link is gone");
    let rejectLater!: (reason: unknown) => void;
    const pending = new Promise<never>((_resolve, reject) => {
      rejectLater = reject;
    });
    const wrapper = mountPlace(router, () => h(StartPage(() => pending)), {
      errorHandler,
    });

    const platform = await watchPlatform(async () => {
      await wrapper.find("a").trigger("click");
      await flushPromises();

      expect(wrapper.find("a").exists()).toBe(false);
      expect(errorHandler).not.toHaveBeenCalled();

      rejectLater(error);
    });

    expect(errorHandler).toHaveBeenCalledTimes(1);

    const [reported, instance, info] = errorHandler.mock.calls[0];

    expect(reported).toBe(error);
    expect(instance?.$options.name).toBe("Link");
    expect(info).toBe("native event handler");
    expect(platform).toStrictEqual(NOTHING_ESCAPED);

    wrapper.unmount();
  });

  it.each(FAILURES)(
    "with no errorHandler, $name is logged through Vue, nothing escapes, the Link navigates",
    async (failure) => {
      const error = new Error(failure.name);
      const consoleError = vi
        .spyOn(console, "error")
        .mockImplementation(() => undefined);
      const consoleWarn = vi
        .spyOn(console, "warn")
        .mockImplementation(() => undefined);

      await clickLink(failure.handler(error));

      expect(consoleError).toHaveBeenCalledWith(error);
      expect(router.getState()?.name).toBe("one-more-test");

      consoleError.mockRestore();
      consoleWarn.mockRestore();
    },
  );
});

// What the pipeline throws back — an `errorHandler` that rethrows, as
// `@sentry/vue`'s does when the app has none of its own — lands outside the
// click.
describe("<Link @click>: what the pipeline throws back reaches the platform once (#3116)", () => {
  let router: Router;

  beforeEach(async () => {
    router = createTestRouterWithADefaultRouter();
    await router.start("/");
  });

  afterEach(() => {
    router.stop();
  });

  it.each(FAILURES)(
    "after $name the sibling runs, the Link navigates, and the error escapes once",
    async (failure) => {
      const error = new Error(failure.name);
      const errorHandler = vi.fn<ErrorHandler>((reported) => {
        throw reported;
      });
      const sibling = vi.fn();
      const consoleWarn = vi
        .spyOn(console, "warn")
        .mockImplementation(() => undefined);
      const wrapper = mountPlace(
        router,
        () =>
          h(
            LinkAsComponent,
            {
              routeName: "one-more-test",
              onClick: [failure.handler(error), sibling],
            },
            { default: () => "go" },
          ),
        { errorHandler },
      );

      const platform = await watchPlatform(() =>
        wrapper.find("a").trigger("click"),
      );

      expect(errorHandler).toHaveBeenCalledTimes(1);
      expect(sibling).toHaveBeenCalledTimes(1);
      expect(router.getState()?.name).toBe("one-more-test");
      expect(platform).toStrictEqual({
        ...NOTHING_ESCAPED,
        [failure.escapesAs]: [error],
      });

      consoleWarn.mockRestore();
      wrapper.unmount();
    },
  );
});

// What the pipeline throws back for a `useRouteEnter` handler — with no
// errorHandler, or with one that rethrows — lands outside the flush that ran
// the handler, so the flush renders the navigation and the next one runs.
describe("useRouteEnter: what the pipeline throws back leaves the app rendering (#3138)", () => {
  let router: Router;

  beforeEach(async () => {
    router = createTestRouterWithADefaultRouter();
    await router.start("/");
  });

  afterEach(() => {
    router.stop();
  });

  const RouteName = defineComponent({
    setup() {
      const { route } = useRoute();

      return () => h("output", route.value.name);
    },
  });

  const ENTER_CELLS = PLACES.filter((place) =>
    place.name.startsWith("useRouteEnter"),
  ).flatMap((place) => FAILURES.map((failure) => ({ place, failure })));

  /** Fails on the first call only: the second navigation fires the handler of a component that stays mounted again. */
  async function failThenNavigate(
    place: Place,
    fail: Handler,
    errorHandler?: ErrorHandler,
  ) {
    let calls = 0;
    const handler: Handler = (...args) => {
      calls += 1;

      return calls === 1 ? fail(...args) : undefined;
    };
    const wrapper = mountPlace(
      router,
      () => [place.content(handler), h(RouteName)],
      errorHandler ? { errorHandler } : {},
    );
    const rendered: string[] = [];

    const platform = await watchPlatform(async () => {
      await place.act(router, wrapper);
      await flushPromises();
      rendered.push(wrapper.find("output").text());
      await router.navigate("home");
      await flushPromises();
      rendered.push(wrapper.find("output").text());
    });

    wrapper.unmount();

    return { platform, rendered };
  }

  it("covers both places of useRouteEnter", () => {
    expect(
      ENTER_CELLS.map(({ place, failure }) => `${place.name}/${failure.name}`),
    ).toHaveLength(6);
  });

  it.each(ENTER_CELLS)(
    "$place.name — with no errorHandler, $failure.name escapes once and the app keeps rendering",
    async ({ place, failure }) => {
      const error = new Error(`${place.name}: ${failure.name}`);
      const consoleWarn = vi
        .spyOn(console, "warn")
        .mockImplementation(() => undefined);

      const { platform, rendered } = await failThenNavigate(
        place,
        failure.handler(error),
      );

      expect(rendered).toStrictEqual(["about", "home"]);
      expect(platform).toStrictEqual({
        ...NOTHING_ESCAPED,
        unhandled: [error],
      });

      consoleWarn.mockRestore();
    },
  );

  it.each(ENTER_CELLS)(
    "$place.name — with an errorHandler that rethrows, $failure.name is reported once, escapes once, and the app keeps rendering",
    async ({ place, failure }) => {
      const error = new Error(`${place.name}: ${failure.name}`);
      const errorHandler = vi.fn<ErrorHandler>((reported) => {
        throw reported;
      });
      const consoleWarn = vi
        .spyOn(console, "warn")
        .mockImplementation(() => undefined);

      const { platform, rendered } = await failThenNavigate(
        place,
        failure.handler(error),
        errorHandler,
      );

      expect(errorHandler).toHaveBeenCalledTimes(1);
      expect(errorHandler.mock.calls[0][2]).toBe(place.info);
      expect(rendered).toStrictEqual(["about", "home"]);
      expect(platform).toStrictEqual({
        ...NOTHING_ESCAPED,
        unhandled: [error],
      });

      consoleWarn.mockRestore();
    },
  );
});

// Typed lint reads a slot's declared return type:
// `@typescript-eslint/no-misused-promises` reports an `async` function written
// into a slot that returns `void`, and the places above adopt what it returns.
// Each cell reads both the declaration a handler is written into and the
// exported type, so a hand-written copy of one cannot drift from the other.
describe("a slot whose value vue adopts declares it unknown (#3147)", () => {
  // eslint-disable-next-line vitest/expect-expect -- `expectTypeOf<>()` asserts at compile time; the declared return type is a fact about the type, not about a call
  it("useRouteEnter's handler returns unknown", () => {
    expectTypeOf(useRouteEnter).parameter(0).returns.toBeUnknown();
    expectTypeOf<RouteEnterHandler>().returns.toBeUnknown();
  });

  // eslint-disable-next-line vitest/expect-expect -- `expectTypeOf<>()` asserts at compile time; the declared return type is a fact about the type, not about a call
  it("RouterErrorBoundary's onError returns unknown", () => {
    expectTypeOf<
      NonNullable<InstanceType<typeof RouterErrorBoundary>["$props"]["onError"]>
    >().returns.toBeUnknown();
    expectTypeOf<
      NonNullable<RouterErrorBoundaryProps["onError"]>
    >().returns.toBeUnknown();
  });
});
