import { describe, expect, it } from "vitest";

import { getLifecycleApi } from "@real-router/core/api";

import { createTestRouter } from "../helpers";
import { forceGC } from "./helpers";

import type { Router } from "@real-router/core";

// A guard asked synchronously — `canNavigateTo`, `navigateToNotFound`, the
// revalidation of `replace()` — may answer a promise that settles late or
// never: an async guard awaiting a readiness promise its module holds, which on
// a server never settles. Core logs that promise's rejection (#3110), so it
// attaches a reaction, and the reaction lives as long as the promise does.
//
// DISCRIMINATING POWER: the reaction must not reach the router. Hand it the
// namespace instead of the logger (`warnWhenRejected` in
// `RouteLifecycleNamespace.ts`) and every router below stays reachable from the
// one promise that never settles.
// healthy: 1 alive / leak: 60 alive / threshold: < 20 (≥3x both sides)
//
// `asked` is the CONTROL: `canNavigateTo` answers `false` for a route the
// router does not have without asking any guard, and then nothing is pending.
describe("S33: a guard's pending answer does not retain its router (#3110)", () => {
  it("S33.1: routers that asked an async guard which never settles are collected after dispose", async () => {
    const N = 60;
    const neverReady = new Promise<void>(() => {});
    const refs: WeakRef<Router>[] = [];
    let asked = 0;

    for (let i = 0; i < N; i++) {
      const router = createTestRouter();

      getLifecycleApi(router).addActivateGuard("users", () => async () => {
        asked += 1;
        await neverReady;

        return true;
      });
      await router.start("/home");

      expect(router.canNavigateTo("users")).toBe(false);

      router.dispose();
      refs.push(new WeakRef(router));
    }

    expect(asked).toBe(N);

    forceGC();
    await new Promise((resolve) => setTimeout(resolve, 20));
    forceGC();

    const alive = refs.filter((ref) => ref.deref() !== undefined).length;

    expect(alive).toBeLessThan(20);
  });
});
