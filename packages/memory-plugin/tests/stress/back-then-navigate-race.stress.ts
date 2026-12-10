import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";

import { createStressRouter, noop, settle } from "./helpers";

describe("S11: back() in flight + immediate navigate() race", () => {
  beforeAll(() => {
    vi.spyOn(console, "warn").mockImplementation(noop);
    vi.spyOn(console, "error").mockImplementation(noop);
  });

  afterAll(() => {
    (console.warn as unknown as { mockRestore?: () => void }).mockRestore?.();
    (console.error as unknown as { mockRestore?: () => void }).mockRestore?.();
  });

  it("S11.1: back() cancelled by immediate navigate() — next push is recorded", async () => {
    const { router, unsubscribe } = createStressRouter();

    try {
      await router.start("/");
      await router.navigate("users");
      await router.navigate("settings");

      // History: [home, users, settings], index=2.
      router.back(); // targets "users" — fires navigate("users", ..., {replace:true})
      // Before back() settles, fire a real push:
      await router.navigate("profile").catch((error: unknown) => {
        // TRANSITION_CANCELLED may be thrown depending on timing of the
        // back() navigation — both paths are acceptable.
        if ((error as { code?: string }).code !== "TRANSITION_CANCELLED") {
          throw error;
        }
      });

      await settle();

      // The profile push must have taken effect — otherwise the plugin got
      // took the navigate for a restore and skipped the push.
      expect(router.getState()?.name).toBe("profile");
      expect(router.canGoBack()).toBe(true);

      // The push must be recorded as a fresh "navigate", NOT swallowed as a
      // history-restore. Before the #807 fix the flag was still true when
      // profile committed, so the entry was never pushed: direction stuck at
      // "back", historyIndex stuck at 1, and a phantom forward leg ("settings")
      // survived. These four assertions fail on the corrupt stack — name and
      // canGoBack alone do not discriminate it.
      expect(router.getState()?.context.memory).toStrictEqual({
        direction: "navigate",
        historyIndex: 2,
      });
      expect(router.canGoForward()).toBe(false);

      // Entry ↔ router-state consistency: forward() from the freshly pushed
      // profile must go nowhere (no phantom "settings" forward entry).
      router.forward();
      await settle();

      expect(router.getState()?.name).toBe("profile");

      // Verify follow-up navigation also records normally (flag not stuck).
      await router.navigate("users");

      expect(router.getState()?.name).toBe("users");
      expect(router.canGoBack()).toBe(true);
    } finally {
      router.stop();
      unsubscribe();
    }
  });

  it("S11.2: 20 back() + navigate() pairs in one tick record every navigate as a navigate, never as the restore", async () => {
    const { router, unsubscribe } = createStressRouter();

    try {
      await router.start("/");
      await router.navigate("users");
      await router.navigate("user", { id: "1" });
      await router.navigate("settings"); // [home, users, user 1, settings]; the router shows settings

      let index = 3;
      let length = 4;

      for (let i = 0; i < 20; i++) {
        const replace = i % 2 === 1;

        // The back() lands at once; the navigate starts in the same tick, to
        // an entry no back() can land on.
        router.back();
        index = Math.max(index - 1, 0);

        await router.navigate("user", { id: String(100 + i) }, undefined, {
          replace,
        });

        if (!replace) {
          index += 1;
          length = index + 1;
        }

        expect(router.getState()?.context.memory).toStrictEqual({
          direction: "navigate",
          historyIndex: index,
        });
        expect(router.canGoForward()).toBe(index < length - 1);
      }
    } finally {
      router.stop();
      unsubscribe();
    }
  });
});
