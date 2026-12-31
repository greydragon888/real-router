import { createRouter } from "@real-router/core";
import { describe, expect, it } from "vitest";

import { createRouteExitGate } from "@real-router/sources";

import { countAlive } from "./helpers";

import type { State } from "@real-router/core";

// The signal of an exit holds what listens to it, and with that the page that has gone.
describe("S14: the gate of a component around the views", () => {
  it("S14.1: holds no signal of an exit that it has heard", async () => {
    const router = createRouter([
      { name: "a", path: "/a" },
      { name: "b", path: "/b" },
    ]);

    await router.start("/a");

    let shown: State | undefined = router.getState();
    let held: AbortSignal | undefined;
    const { onLeave } = createRouteExitGate(() => {}, {
      shown: () => shown,
      keeps: () => true,
    });

    router.subscribeLeave(onLeave);

    // The element is created here, so the frame of the test never holds it.
    const leavePage = async (): Promise<WeakRef<object>> => {
      const element = { isLeaving: true };
      const off = router.subscribeLeave(({ signal }) => {
        held = signal;
        signal.addEventListener("abort", () => {
          element.isLeaving = false;
        });
      });

      await router.navigate("b");
      off();

      return new WeakRef(element);
    };
    const elements = [await leavePage()];

    shown = router.getState();

    // Control: the signal holds the element.
    await expect(countAlive(elements)).resolves.toBe(1);

    held = undefined;

    await expect(countAlive(elements)).resolves.toBe(0);
    expect(held).toBeUndefined();

    router.dispose();
  });
});
