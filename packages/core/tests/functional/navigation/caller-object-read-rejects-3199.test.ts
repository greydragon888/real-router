import { afterEach, describe, expect, it, vi } from "vitest";

import { createRouter } from "@real-router/core";
import { getPluginApi } from "@real-router/core/api";

import { captureUnhandledRejections } from "../../helpers";

import type { Params, Router, State } from "@real-router/core";

/**
 * An application object that throws as core reads it, at a door that answers
 * with a promise (#3199, class D′ requirement 3).
 *
 * `navigate()` and `PluginApi.navigateToState()` answer with a promise, and a
 * throw out of the caller's object belongs in that promise — in the caller's
 * `.catch()` — not past it. A synchronous throw stays reserved for core's own
 * refusal of a programmer error (#1572); the CONTROL cells below pin that it
 * still is one.
 *
 * Each cell reads the CHANNEL of the failure apart from its value: the call is
 * made without `await`, a synchronous throw is caught on its own, and only a
 * returned promise is awaited. Awaiting inside one `try` would print both
 * channels the same way.
 */

type Outcome =
  | { channel: "sync"; error: unknown }
  | { channel: "rejection"; error: unknown }
  | { channel: "resolved"; state: unknown };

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

/** A getter fixture built with `defineProperty`: a spread would call it here. */
function withThrowingField<T extends object>(
  base: T,
  field: string,
  error: Error,
): T {
  return Object.defineProperty(base, field, {
    enumerable: true,
    configurable: true,
    get(): never {
      throw error;
    },
  });
}

/** A bag whose own-key test — `Object.hasOwn`, a descriptor lookup — throws. */
function descriptorTrapBag(target: Params, error: Error): Params {
  return new Proxy(target, {
    getOwnPropertyDescriptor(): never {
      throw error;
    },
  });
}

function revokedBag(): Params {
  const { proxy, revoke } = Proxy.revocable<Params>({ id: "7" }, {});

  revoke();

  return proxy;
}

const routes = [
  { name: "home", path: "/" },
  // A route that declares a query param, so the channel guard runs its loop.
  { name: "user", path: "/users/:id?tab" },
  // The same declaration with no required path slot.
  { name: "search", path: "/search?tab" },
  // Two query declarations, so the guard has a key after the one it cannot read.
  { name: "pair", path: "/pair?first&second" },
];

/** Every field `NavigationTarget` declares — what the descriptor form reads. */
const DESCRIPTOR_FIELDS = ["name", "params", "search"];

/**
 * Every field of the handed State that `navigateToState` reads: the name, the
 * channel guard's `params`, and the copies'.
 */
const STATE_FIELDS = ["name", "params", "search", "path", "context"];

let router: Router;

async function startedRouter(): Promise<Router> {
  router = createRouter(routes);
  await router.start("/");

  return router;
}

function userState(): State {
  return {
    name: "user",
    params: { id: "7" },
    search: {},
    path: "/users/7",
  } as unknown as State;
}

describe("the field tables (#3199)", () => {
  it("CONTROL — each table holds every field its door reads", () => {
    expect(DESCRIPTOR_FIELDS).toHaveLength(3);
    expect(STATE_FIELDS).toHaveLength(5);
  });
});

describe("an application object that throws as core reads it (#3199)", () => {
  afterEach(() => {
    router.dispose();
    vi.restoreAllMocks();
  });

  describe("navigate({ name, params, search }) — a descriptor field that throws as it is read (#3199)", () => {
    it.each(DESCRIPTOR_FIELDS)(
      "a `%s` getter that throws rejects the promise with its own error, logged once as unexpected",
      async (field) => {
        await startedRouter();

        const errorSpy = vi
          .spyOn(console, "error")
          .mockImplementation(() => {});
        const thrown = new Error(`${field} getter threw`);
        const target = withThrowingField(
          { name: "user", params: { id: "7" }, search: {} },
          field,
          thrown,
        );

        const outcome = await outcomeOf(() => router.navigate(target));

        expect({ outcome, logged: errorSpy.mock.calls }).toStrictEqual({
          outcome: { channel: "rejection", error: thrown },
          logged: [["[router] Unexpected navigation error", thrown]],
        });
      },
    );

    it("a descriptor that is a Proxy whose `get` trap throws rejects the promise", async () => {
      await startedRouter();
      vi.spyOn(console, "error").mockImplementation(() => {});

      const thrown = new Error("descriptor get trap threw");
      const target = new Proxy(
        { name: "user", params: { id: "7" } },
        {
          get(): never {
            throw thrown;
          },
        },
      );

      await expect(
        outcomeOf(() => router.navigate(target)),
      ).resolves.toStrictEqual({
        channel: "rejection",
        error: thrown,
      });
    });

    it("rejects on a router that has not started too — the read comes first", async () => {
      router = createRouter(routes);
      vi.spyOn(console, "error").mockImplementation(() => {});

      const thrown = new Error("name getter threw");
      const target = withThrowingField({}, "name", thrown) as { name: string };

      await expect(
        outcomeOf(() => router.navigate(target)),
      ).resolves.toStrictEqual({
        channel: "rejection",
        error: thrown,
      });
    });

    it("left without `await`, it leaks no unhandled rejection and is logged once as unexpected", async () => {
      await startedRouter();

      const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
      const thrown = new Error("name getter threw");
      const target = withThrowingField({}, "name", thrown) as { name: string };

      const leaked = await captureUnhandledRejections(() => {
        void router.navigate(target);
      });

      expect({
        leaked,
        logged: errorSpy.mock.calls,
      }).toStrictEqual({
        leaked: [],
        logged: [["[router] Unexpected navigation error", thrown]],
      });
    });

    it("CONTROL — a readable descriptor carrying a query key in `params` still throws synchronously (#1572)", async () => {
      await startedRouter();

      const outcome = await outcomeOf(() =>
        router.navigate({ name: "user", params: { id: "7", tab: "x" } }),
      );

      expect(outcome.channel).toBe("sync");
    });
  });

  describe("the channel guard's own-key test is a read of the caller's bag (#3199)", () => {
    it("navigate(name, params): a bag whose descriptor trap throws rejects the promise", async () => {
      await startedRouter();
      vi.spyOn(console, "error").mockImplementation(() => {});

      const thrown = new Error("descriptor trap threw");

      await expect(
        outcomeOf(() =>
          router.navigate("user", descriptorTrapBag({ id: "7" }, thrown)),
        ),
      ).resolves.toStrictEqual({ channel: "rejection", error: thrown });
    });

    it("navigate({ name, params }): the same bag rejects the promise", async () => {
      await startedRouter();
      vi.spyOn(console, "error").mockImplementation(() => {});

      const thrown = new Error("descriptor trap threw");

      await expect(
        outcomeOf(() =>
          router.navigate({
            name: "user",
            params: descriptorTrapBag({ id: "7" }, thrown),
          }),
        ),
      ).resolves.toStrictEqual({ channel: "rejection", error: thrown });
    });

    it("navigate(name, params): a revoked Proxy rejects the promise", async () => {
      await startedRouter();
      vi.spyOn(console, "error").mockImplementation(() => {});

      const outcome = await outcomeOf(() =>
        router.navigate("user", revokedBag()),
      );

      expect({
        channel: outcome.channel,
        isTypeError: "error" in outcome && outcome.error instanceof TypeError,
      }).toStrictEqual({ channel: "rejection", isTypeError: true });
    });

    it("a trap no consumer reaches decides nothing: the navigation commits as with an empty bag", async () => {
      // The trapped bag reports no own key, so the door's copy never asks the
      // trap. Only the guard did, and a guard does not report what it cannot read.
      await startedRouter();

      const outcome = await outcomeOf(() =>
        router.navigate(
          "search",
          descriptorTrapBag({}, new Error("descriptor trap threw")),
        ),
      );

      expect({
        channel: outcome.channel,
        name: outcome.channel === "resolved" && (outcome.state as State).name,
      }).toStrictEqual({ channel: "resolved", name: "search" });
    });

    it("left without `await`, the trap leaks no unhandled rejection and is logged once as unexpected", async () => {
      await startedRouter();

      const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
      const thrown = new Error("descriptor trap threw");

      const leaked = await captureUnhandledRejections(() => {
        void router.navigate("user", descriptorTrapBag({ id: "7" }, thrown));
      });

      expect({
        leaked,
        logged: errorSpy.mock.calls,
      }).toStrictEqual({
        leaked: [],
        logged: [["[router] Unexpected navigation error", thrown]],
      });
    });

    it("canNavigateTo() stays total: the trap leaves the same answer as the bag it hides", async () => {
      await startedRouter();

      const hidden = descriptorTrapBag({}, new Error("descriptor trap threw"));
      let answer: unknown;

      try {
        answer = router.canNavigateTo("search", hidden);
      } catch (error: unknown) {
        answer = error;
      }

      expect({
        answer,
        control: router.canNavigateTo("search", {}),
      }).toStrictEqual({ answer: true, control: true });
    });

    it("a bag the guard cannot read is not judged on its other keys — the copy's read fails it", async () => {
      // `first` cannot be asked about, and `second` is a declared query key in
      // the path bag. The guard reports nothing for a bag it cannot read, so the
      // navigation fails where the copy reads `first`, with that error, rather
      // than with a synchronous TypeError about `second`.
      await startedRouter();
      vi.spyOn(console, "error").mockImplementation(() => {});

      const thrown = new Error("descriptor trap threw");
      const bag = new Proxy<Params>(
        { first: "1", second: "2" },
        {
          getOwnPropertyDescriptor(target, key) {
            if (key === "first") {
              throw thrown;
            }

            return Reflect.getOwnPropertyDescriptor(target, key);
          },
        },
      );

      await expect(
        outcomeOf(() => router.navigate("pair", bag)),
      ).resolves.toStrictEqual({ channel: "rejection", error: thrown });
    });

    it("CONTROL — a readable bag carrying a query key still throws synchronously (#1572)", async () => {
      await startedRouter();

      const outcome = await outcomeOf(() =>
        router.navigate("user", { id: "7", tab: "x" }),
      );

      expect(outcome.channel).toBe("sync");
    });
  });

  describe("PluginApi.navigateToState(state) — a state field that throws as it is read (#3199)", () => {
    it.each(STATE_FIELDS)(
      "a `state.%s` getter that throws rejects the promise with its own error, logged once as unexpected",
      async (field) => {
        await startedRouter();

        const errorSpy = vi
          .spyOn(console, "error")
          .mockImplementation(() => {});
        const thrown = new Error(`state.${field} getter threw`);
        const state = withThrowingField(userState(), field, thrown);

        const outcome = await outcomeOf(() =>
          getPluginApi(router).navigateToState(state),
        );

        expect({ outcome, logged: errorSpy.mock.calls }).toStrictEqual({
          outcome: { channel: "rejection", error: thrown },
          logged: [["[router] Unexpected navigation error", thrown]],
        });
      },
    );

    it("a `state.params` whose descriptor trap throws rejects the promise", async () => {
      await startedRouter();
      vi.spyOn(console, "error").mockImplementation(() => {});

      const thrown = new Error("descriptor trap threw");
      const state = {
        ...userState(),
        params: descriptorTrapBag({ id: "7" }, thrown),
      };

      await expect(
        outcomeOf(() => getPluginApi(router).navigateToState(state)),
      ).resolves.toStrictEqual({ channel: "rejection", error: thrown });
    });

    it("a state that is a Proxy whose `get` trap throws rejects the promise", async () => {
      await startedRouter();
      vi.spyOn(console, "error").mockImplementation(() => {});

      const thrown = new Error("state get trap threw");
      const state = new Proxy(userState(), {
        get(): never {
          throw thrown;
        },
      });

      await expect(
        outcomeOf(() => getPluginApi(router).navigateToState(state)),
      ).resolves.toStrictEqual({ channel: "rejection", error: thrown });
    });

    it("a missing State rejects too — the whole body is under the checkpoint", async () => {
      // Bare core does not refuse this input (the validation plugin does, at
      // the entry check), so its read of `state.name` is what fails — inside
      // the body, and therefore into the promise.
      await startedRouter();
      vi.spyOn(console, "error").mockImplementation(() => {});

      const api = getPluginApi(router);
      const missing = await outcomeOf(() =>
        api.navigateToState(undefined as unknown as State),
      );
      const nulled = await outcomeOf(() =>
        api.navigateToState(null as unknown as State),
      );

      expect([missing.channel, nulled.channel]).toStrictEqual([
        "rejection",
        "rejection",
      ]);
    });

    it("left without `await`, it leaks no unhandled rejection and is logged once as unexpected", async () => {
      await startedRouter();

      const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
      const thrown = new Error("state.name getter threw");
      const state = withThrowingField(userState(), "name", thrown);

      const leaked = await captureUnhandledRejections(() => {
        void getPluginApi(router).navigateToState(state);
      });

      expect({
        leaked,
        logged: errorSpy.mock.calls,
      }).toStrictEqual({
        leaked: [],
        logged: [["[router] Unexpected navigation error", thrown]],
      });
    });
  });
});
