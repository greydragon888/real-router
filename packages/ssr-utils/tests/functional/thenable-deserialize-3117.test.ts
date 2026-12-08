import { getPluginApi } from "@real-router/core/api";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
  getHydrationState,
  hydrateRouter,
  serializeRouterState,
} from "@real-router/ssr-utils";

import { createTestRouter } from "../helpers";

import type { Router } from "@real-router/core";

const wait = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

/**
 * Runs `action` and lets it settle with Node's process-level fault listeners
 * — vitest's among them — swapped for a recorder.
 */
async function watchProcess(
  action: () => Promise<void>,
): Promise<{ unhandled: unknown[]; uncaught: unknown[] }> {
  const seen = { unhandled: [] as unknown[], uncaught: [] as unknown[] };
  const previousUnhandled = process.listeners("unhandledRejection");
  const previousUncaught = process.listeners("uncaughtException");
  const onUnhandled = (reason: unknown): void => {
    seen.unhandled.push(reason);
  };
  const onUncaught = (error: unknown): void => {
    seen.uncaught.push(error);
  };

  process.removeAllListeners("unhandledRejection");
  process.removeAllListeners("uncaughtException");
  process.on("unhandledRejection", onUnhandled);
  process.on("uncaughtException", onUncaught);

  try {
    await action();
  } finally {
    // Waited for even when `action` throws, so no rejection outlives the cell.
    await wait(20);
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

const describeError = (value: unknown): unknown =>
  value instanceof Error ? `${value.name}: ${value.message}` : value;

const PAYLOAD = { data: { rows: 1 } };

const JSON_STATE = serializeRouterState({
  name: "users.list",
  params: {},
  search: {},
  path: "/users/list",
  context: PAYLOAD,
  transition: {
    phase: "activating",
    reason: "success",
    segments: { deactivated: [], activated: [], intersection: "" },
  },
});

describe("an async deserializer is awaited, and its rejection rejects hydrateRouter (#3117)", () => {
  let router: Router;
  let payload: unknown;

  beforeEach(() => {
    router = createTestRouter();
    payload = "not read";
    // What a loader plugin reads at the start `hydrateRouter` triggers.
    getPluginApi(router).addInterceptor("start", (next, path) => {
      payload = getHydrationState(router)?.context;

      return next(path);
    });
  });

  afterEach(() => {
    router.stop();
  });

  /** What `hydrateRouter` settles with, and what reached the process. */
  async function hydrate(deserialize: (json: string) => unknown): Promise<{
    outcome: unknown;
    started: boolean;
    payload: unknown;
    unhandled: unknown[];
    uncaught: unknown[];
  }> {
    let outcome: unknown = "resolved";

    const faults = await watchProcess(async () => {
      try {
        await hydrateRouter(router, JSON_STATE, { deserialize });
      } catch (error) {
        outcome = describeError(error);
      }
    });

    return {
      outcome,
      started: router.getState() !== undefined,
      payload,
      unhandled: faults.unhandled.map((reason) => describeError(reason)),
      uncaught: faults.uncaught.map((error) => describeError(error)),
    };
  }

  it.each([
    [
      "an async function",
      async (json: string): Promise<unknown> => JSON.parse(json) as unknown,
    ],
    [
      "a thenable that is not a native promise",
      (json: string): unknown => ({
        // eslint-disable-next-line unicorn/no-thenable -- a thenable that is not a Promise is the answer under test
        then(resolve: (value: unknown) => void): void {
          resolve(JSON.parse(json) as unknown);
        },
      }),
    ],
  ])(
    "%s that resolves: the router hydrates with the payload it parsed",
    async (_, deserialize) => {
      await expect(hydrate(deserialize)).resolves.toStrictEqual({
        outcome: "resolved",
        started: true,
        payload: PAYLOAD,
        unhandled: [],
        uncaught: [],
      });
    },
  );

  it("an async deserializer's rejection rejects hydrateRouter with its reason, nothing unhandled", async () => {
    await expect(
      hydrate(async (): Promise<unknown> => {
        throw new Error("parse failed");
      }),
    ).resolves.toStrictEqual({
      outcome: "Error: parse failed",
      started: false,
      payload: "not read",
      unhandled: [],
      uncaught: [],
    });
  });

  it("a thenable that rejects rejects hydrateRouter with its reason, nothing unhandled", async () => {
    await expect(
      hydrate((): unknown => ({
        // eslint-disable-next-line unicorn/no-thenable -- a thenable that is not a Promise is the answer under test
        then(_resolve: unknown, reject: (reason: unknown) => void): void {
          reject(new Error("parse failed"));
        },
      })),
    ).resolves.toStrictEqual({
      outcome: "Error: parse failed",
      started: false,
      payload: "not read",
      unhandled: [],
      uncaught: [],
    });
  });

  it("a synchronous throw still rejects with the deserializer's own error", async () => {
    await expect(
      hydrate(() => {
        throw new Error("parse failed");
      }),
    ).resolves.toStrictEqual({
      outcome: "Error: parse failed",
      started: false,
      payload: "not read",
      unhandled: [],
      uncaught: [],
    });
  });

  it("a synchronous answer still hydrates, and the router starts within the call", async () => {
    const hydrating = hydrate((json) => JSON.parse(json) as unknown);
    const readWithinTheCall = payload;

    await expect(hydrating).resolves.toStrictEqual({
      outcome: "resolved",
      started: true,
      payload: PAYLOAD,
      unhandled: [],
      uncaught: [],
    });
    expect(readWithinTheCall).toStrictEqual(PAYLOAD);
  });
});
