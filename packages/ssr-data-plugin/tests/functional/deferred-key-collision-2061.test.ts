// @vitest-environment jsdom
import { browserPluginFactory } from "@real-router/browser-plugin";
import { createRouter } from "@real-router/core";
import { hydrateRouter } from "@real-router/ssr-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ssrDataPluginFactory } from "@real-router/ssr-data-plugin";

import { resetDeferPage } from "../helpers";

import type { Router } from "@real-router/core";

/**
 * A deferred key claimed by two routers on one page says so (#2061).
 *
 * ⚑ **The key namespace belongs to the APPLICATION, not to the plugin.**
 * `defer({ deferred: { reviews } })` puts `"reviews"` on `globalThis` for the
 * whole document, so two independently-authored mounts that both pick a generic
 * name share one registry entry — and therefore one promise OBJECT. Whichever
 * payload the server streams first resolves it for both, and the second
 * router's `useDeferred()` reads the first one's data with nothing to show for
 * it.
 *
 * ⚠ **What ships here is a DIAGNOSTIC, not isolation, and that is the decision
 * rather than a shortcut.** Handing the second claimant its own promise would be
 * worse than the collision: the settle script carries the bare key and resolves
 * exactly one entry, so the second promise would never settle at all. Real
 * isolation needs a per-router prefix in the WIRE format, which needs an
 * identity surviving SSR → client that `SerializedRouterState` does not carry.
 *
 * ⚠ **Idempotency is the property this must not break.** One router asking for
 * the same key twice — its hydration, then the step `completeHydration()` makes
 * — is the documented case `useDeferred` depends on: React `use()` tracks
 * resolution by promise reference, and it must stay silent.
 */

const routes = [{ name: "products", path: "/products" }];

/** The state a server that deferred `keys` on `/products` serialises. */
const payload = (keys: readonly string[]): string =>
  JSON.stringify({
    name: "products",
    params: {},
    search: {},
    path: "/products",
    context: { data: { page: 1 }, ssrDataDeferredKeys: keys },
  });

const mounted: Router[] = [];

/** A router of its own mount on this page, hydrated from `payload(keys)`. */
async function mount(keys: readonly string[]): Promise<Router> {
  const router = createRouter(routes);

  mounted.push(router);
  router.usePlugin(ssrDataPluginFactory({ products: () => () => ({}) }));
  await hydrateRouter(router, payload(keys));

  return router;
}

const deferredOf = (router: Router): Record<string, Promise<unknown>> =>
  router.getState()!.context.ssrDataDeferred!;

describe("a deferred key claimed twice on one page (#2061)", () => {
  let warn: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    resetDeferPage();
    warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
  });

  afterEach(() => {
    warn.mockRestore();

    for (const router of mounted.splice(0)) {
      router.dispose();
    }

    resetDeferPage();
    history.replaceState(null, "", "/");
  });

  it("stays silent when ONE router claims a key again, and returns one promise", async () => {
    // The address carries a key the route does not declare, so
    // `completeHydration()` moves the router there and answers the step from
    // the payload: the plugin claims "reviews" a second time.
    history.replaceState(null, "", "/products?utm_source=mail");

    const router = createRouter(routes);

    mounted.push(router);
    router.usePlugin(
      browserPluginFactory(),
      ssrDataPluginFactory({ products: () => () => ({}) }),
    );
    await hydrateRouter(router, payload(["reviews"]));

    const first = deferredOf(router).reviews;

    await router.completeHydration?.();

    expect({
      path: router.getState()?.path,
      same: deferredOf(router).reviews === first,
      warnings: warn.mock.calls.length,
    }).toStrictEqual({
      path: "/products?utm_source=mail",
      same: true,
      warnings: 0,
    });
  });

  it("warns when a SECOND router claims the same key", async () => {
    await mount(["reviews"]);
    await mount(["reviews"]);

    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0]?.[0]).toContain('Deferred key "reviews"');
  });

  it("still hands the second router the SAME promise — a diagnostic, not a split", async () => {
    // The load-bearing half of the decision: a separate promise for the second
    // claimant would never settle, because the settle script carries the bare
    // key and resolves one entry.
    const a = await mount(["reviews"]);
    const b = await mount(["reviews"]);

    expect(deferredOf(b).reviews).toBe(deferredOf(a).reviews);
  });

  it("reports once per KEY, not once per claim", async () => {
    await mount(["reviews"]);
    await mount(["reviews"]);
    await mount(["reviews"]);

    expect(warn).toHaveBeenCalledTimes(1);
  });

  it("reports each colliding key separately", async () => {
    await mount(["reviews", "related"]);
    await mount(["reviews", "related"]);

    expect(warn).toHaveBeenCalledTimes(2);
  });

  it("says nothing for keys the routers do not share", async () => {
    await mount(["reviews"]);
    await mount(["related"]);

    expect(warn).not.toHaveBeenCalled();
  });

  it("the de-dup flag dies with the registry, not with the process", async () => {
    // ⚠ A module-level `Set` here would be the #1583 shape: process-global
    // de-dup goes silent after the first router under SSR/SSG, which for a
    // diagnostic is exactly backwards. The flag lives on the entry, so a fresh
    // page reports again.
    await mount(["reviews"]);
    await mount(["reviews"]);
    resetDeferPage();
    await mount(["reviews"]);
    await mount(["reviews"]);

    expect(warn).toHaveBeenCalledTimes(2);
  });
});
