import { describe, expect, it } from "vitest";

import { createRouter } from "@real-router/core";

import { forceGC } from "./helpers";

import type { ParamsSearch } from "@real-router/core";

// `getRoutesApi(router).get(name)` reports the codec the application
// registered, read back from a module-level record keyed by the wrapper the
// router calls it through (#2348). The record outlives every router, so it
// must not keep a router's codecs alive once the router is gone: an SSR server
// that builds a router per request would otherwise keep every request's codecs.
//
// DISCRIMINATING POWER: the record must hold its entries weakly. Make
// `registeredCodecs` in `routesStore.ts` a `Map` and every codec below stays
// reachable from it.
// healthy: 1 alive / leak: 60 alive / threshold: < 20 (≥3x both sides)
//
// `decoded` is the CONTROL: each router calls its codec once, so the codecs
// counted are ones the router really holds.
describe("S34: the codec record does not retain a disposed router's codecs (#2348)", () => {
  it("S34.1: codecs of disposed routers are collected", async () => {
    const N = 60;
    const refs: WeakRef<object>[] = [];
    let decoded = 0;

    for (let i = 0; i < N; i++) {
      const decodeParams = (channels: ParamsSearch): ParamsSearch => {
        decoded += 1;

        return channels;
      };
      const router = createRouter([
        { name: "home", path: "/" },
        { decodeParams, name: "u", path: "/u/:id" },
      ]);

      await router.start("/u/1");
      router.dispose();
      refs.push(new WeakRef(decodeParams));
    }

    expect(decoded).toBe(N);

    forceGC();
    await new Promise((resolve) => setTimeout(resolve, 20));
    forceGC();

    const alive = refs.filter((ref) => ref.deref() !== undefined).length;

    expect(alive).toBeLessThan(20);
  });
});
