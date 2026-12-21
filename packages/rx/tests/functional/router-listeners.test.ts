import { createRouter } from "@real-router/core";
import { describe, it, expect } from "vitest";

import { events$, state$ } from "@real-router/rx";

import type { Router } from "@real-router/core";
import type { RxObservable } from "@real-router/rx";

/**
 * The router's cap counts the listeners a stream registers: with
 * `maxListeners: SLOTS` an event admits SLOTS listeners and refuses the next
 * registration, and the refusal reaches the subscriber's `error` handler. The
 * closed gate hides a listener left behind from every delivery check; the cap
 * does not.
 */
const SLOTS = 2;

const streams: [string, (router: Router) => RxObservable<unknown>][] = [
  ["state$", (router) => state$(router)],
  ["events$", (router) => events$(router)],
];

describe("router listeners", () => {
  it.each(streams)(
    "%s returns its listener slots on unsubscribe",
    async (_name, open) => {
      const router = createRouter([{ name: "home", path: "/" }], {
        limits: { maxListeners: SLOTS, warnListeners: 0 },
      });
      const errors: unknown[] = [];
      const subscribe = () =>
        open(router).subscribe({
          error: (error) => {
            errors.push(error);
          },
        });

      await router.start("/");

      // Control: SLOTS live subscriptions fill the cap, and the next is refused.
      const first = Array.from({ length: SLOTS }, subscribe);

      subscribe();

      expect(errors).toMatchObject([
        { message: expect.stringMatching(/Listener limit \(2\) reached/) },
      ]);

      for (const sub of first) {
        sub.unsubscribe();
      }

      // The slots come back with unsubscribe(): SLOTS are admitted again, and
      // the next is refused again.
      const second = Array.from({ length: SLOTS }, subscribe);

      expect(errors).toHaveLength(1);

      subscribe();

      expect(errors).toHaveLength(2);

      for (const sub of second) {
        sub.unsubscribe();
      }

      router.stop();
    },
  );
});
