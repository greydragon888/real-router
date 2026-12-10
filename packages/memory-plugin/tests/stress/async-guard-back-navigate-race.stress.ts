import { getLifecycleApi } from "@real-router/core/api";
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";

import { createStressRouter, noop, settle } from "./helpers";

// The async-guard window of the race S11 runs in one tick (#1234, #1235): a
// restore whose `canActivate` is still pending, and a `navigate()` that
// cancels it and commits first. That commit is the navigate's — a new entry
// after the one the restore moves to — never the restore's.
describe("S12: async-guard back()/go() in flight + concurrent navigate() race (#1234 / #1235)", () => {
  beforeAll(() => {
    vi.spyOn(console, "warn").mockImplementation(noop);
    vi.spyOn(console, "error").mockImplementation(noop);
  });

  afterAll(() => {
    (console.warn as unknown as { mockRestore?: () => void }).mockRestore?.();
    (console.error as unknown as { mockRestore?: () => void }).mockRestore?.();
  });

  it("S12.1: async canActivate on the back target — concurrent navigate is recorded, not swallowed", async () => {
    const { router, unsubscribe } = createStressRouter();

    try {
      await router.start("/");
      await router.navigate("users");
      await router.navigate("settings"); // [home, users, settings] index 2

      // Async guard on the back() target keeps the restore navigateToState in
      // flight — the window #807's sync fix does not cover.
      getLifecycleApi(router).addActivateGuard(
        "users",
        () => () =>
          new Promise((resolve) =>
            setTimeout(() => {
              resolve(true);
            }, 15),
          ),
      );

      router.back(); // → users, in flight (15ms guard)
      await router.navigate("profile").catch((error: unknown) => {
        if ((error as { code?: string }).code !== "TRANSITION_CANCELLED") {
          throw error;
        }
      });

      await settle();

      // The four-way assertion that discriminates the corrupt stack (name +
      // canGoBack alone do not): the concurrent navigate must be a fresh push,
      // NOT the cancelled back's phantom restore.
      expect(router.getState()?.name).toBe("profile");
      expect(router.getState()?.context.memory).toStrictEqual({
        direction: "navigate",
        historyIndex: 2,
      });
      expect(router.canGoForward()).toBe(false);
    } finally {
      router.stop();
      unsubscribe();
    }
  });

  it("S12.2: 40 async-guard back()/go(-2) + navigate() cycles record every committed navigate as the newest entry", async () => {
    const { router, unsubscribe } = createStressRouter();
    const ignored = new Set(["TRANSITION_CANCELLED", "SAME_STATES"]);
    const commits: {
      target: string;
      direction: string | undefined;
      canGoForward: boolean;
    }[] = [];

    try {
      await router.start("/");
      await router.navigate("users");
      await router.navigate("settings");
      await router.navigate("profile"); // depth 3

      getLifecycleApi(router).addActivateGuard(
        "users",
        () => () =>
          new Promise((resolve) =>
            setTimeout(() => {
              resolve(true);
            }, 10),
          ),
      );

      const targets = ["users", "settings", "profile", "user"];

      for (let i = 0; i < 40; i++) {
        // Varying-depth back that may land on the async-guarded "users".
        if (i % 3 === 0) {
          router.go(-2);
        } else {
          router.back();
        }

        const target = targets[i % targets.length];
        const params = target === "user" ? { id: String(i) } : {};
        const committed = await router.navigate(target, params).then(
          () => true,
          (error: unknown) => {
            const code = (error as { code?: string }).code;

            if (code === undefined || !ignored.has(code)) {
              throw error;
            }

            return false;
          },
        );

        if (committed) {
          commits.push({
            target,
            direction: router.getState()?.context.memory?.direction,
            canGoForward: router.canGoForward(),
          });
        }

        await settle();
      }

      expect(commits).toStrictEqual(
        commits.map(({ target }) => ({
          target,
          direction: "navigate",
          canGoForward: false,
        })),
      );
      // Control: each "user" navigate carries an id of its own, so all ten commit.
      expect(commits.filter(({ target }) => target === "user")).toHaveLength(
        10,
      );
    } finally {
      router.stop();
      unsubscribe();
    }
  });
});
