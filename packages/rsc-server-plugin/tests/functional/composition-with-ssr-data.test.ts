import { createRouter } from "@real-router/core";
import { getPluginApi } from "@real-router/core/api";
import {
  defer,
  invalidate as invalidateData,
  ssrDataPluginFactory,
} from "@real-router/ssr-data-plugin";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  invalidate as invalidateRsc,
  rscServerPluginFactory,
} from "@real-router/rsc-server-plugin";

import type { Router } from "@real-router/core";
import type { ReactNode } from "react";

/**
 * `ssr-data-plugin` and `rsc-server-plugin` side by side on one router, the
 * composition both packages' docs describe: distinct namespaces, independent
 * teardown, independent claim release, independent revalidation. It lives in
 * this package because `ssr-data-plugin` is a dev dependency here; the reverse
 * edge would be a cycle.
 */

// Plain "ReactNode-like" objects — the plumbing is under test, not React.
const node = (kind: string, props: Record<string, unknown> = {}): ReactNode =>
  ({
    type: kind,
    props,
    key: null,
    $$typeof: Symbol.for("react.element"),
  }) as unknown as ReactNode;

const routes = [
  { name: "home", path: "/" },
  {
    name: "users",
    path: "/users",
    children: [{ name: "profile", path: "/:id" }],
  },
];

describe("rsc-server-plugin composed with ssr-data-plugin", () => {
  let router: Router;

  beforeEach(() => {
    router = createRouter(routes, { defaultRoute: "home" });
  });

  afterEach(() => {
    router.stop();
  });

  it("populates state.context.data and state.context.rsc independently for the same start()", async () => {
    router.usePlugin(
      ssrDataPluginFactory({
        "users.profile":
          () =>
          async ({ params }) => ({ jsonId: params.id, source: "ssr-data" }),
      }),
      rscServerPluginFactory({
        "users.profile": () => () => node("UserProfile", { userId: "42" }),
      }),
    );

    const state = await router.start("/users/42");

    expect(state.context.data).toStrictEqual({
      jsonId: "42",
      source: "ssr-data",
    });
    expect(state.context.rsc).toStrictEqual(
      node("UserProfile", { userId: "42" }),
    );
  });

  it("teardown of ssr-data-plugin leaves the rsc claims intact", async () => {
    const unsubData = router.usePlugin(
      ssrDataPluginFactory({
        "users.profile":
          () =>
          async ({ params }) => ({ id: params.id }),
      }),
    );

    router.usePlugin(
      rscServerPluginFactory({
        "users.profile": () => () => node("UserProfile"),
      }),
    );

    unsubData();

    const state = await router.start("/users/42");

    expect(state.context.data).toBeUndefined();
    expect(state.context.rsc).toStrictEqual(node("UserProfile"));

    const api = getPluginApi(router);

    expect(() => api.claimContextNamespace("data")).not.toThrow();
    expect(() => api.claimContextNamespace("rsc")).toThrow();
  });

  it("teardown of rsc-server-plugin leaves the ssr-data claims intact", async () => {
    router.usePlugin(
      ssrDataPluginFactory({
        "users.profile":
          () =>
          async ({ params }) => ({ id: params.id }),
      }),
    );

    const unsubRsc = router.usePlugin(
      rscServerPluginFactory({
        "users.profile": () => () => node("UserProfile"),
      }),
    );

    unsubRsc();

    const state = await router.start("/users/42");

    expect(state.context.rsc).toBeUndefined();
    expect(state.context.data).toStrictEqual({ id: "42" });

    const api = getPluginApi(router);

    expect(() => api.claimContextNamespace("rsc")).not.toThrow();
    expect(() => api.claimContextNamespace("data")).toThrow();
  });

  it("plugin registration order does not affect the outcome", async () => {
    router.usePlugin(
      rscServerPluginFactory({
        "users.profile": () => () => node("UserProfile"),
      }),
      ssrDataPluginFactory({
        "users.profile":
          () =>
          async ({ params }) => ({ jsonId: params.id, source: "ssr-data" }),
      }),
    );

    const state = await router.start("/users/7");

    expect(state.context.data).toStrictEqual({
      jsonId: "7",
      source: "ssr-data",
    });
    expect(state.context.rsc).toStrictEqual(node("UserProfile"));
  });

  it("each plugin's invalidate re-runs its own loader and not the other's", async () => {
    const dataLoader = vi.fn().mockResolvedValue({ v: 1 });
    const rscLoader = vi.fn().mockResolvedValue(node("X"));
    const reload = (): Promise<unknown> =>
      router.navigate("users.profile", { id: "42" }, undefined, {
        reload: true,
      });

    router.usePlugin(
      ssrDataPluginFactory({ "users.profile": () => dataLoader }),
      rscServerPluginFactory({ "users.profile": () => rscLoader }),
    );
    await router.start("/users/42");
    dataLoader.mockClear();
    rscLoader.mockClear();

    invalidateRsc(router, "rsc");
    await reload();

    expect(rscLoader).toHaveBeenCalledTimes(1);
    expect(dataLoader).not.toHaveBeenCalled();

    invalidateData(router, "data");
    await reload();

    expect(rscLoader).toHaveBeenCalledTimes(1);
    expect(dataLoader).toHaveBeenCalledTimes(1);
  });

  describe("a defer() payload, which only ssr-data-plugin has a channel for", () => {
    it("is refused by an rsc loader that returns it, before anything is written (#1917)", async () => {
      // Written whole into `state.context.rsc`, the payload would be silent in
      // every direction: its promises are never awaited, and `defer()` gives
      // each a no-op rejection handler.
      const payload = defer({
        critical: "shell",
        deferred: { late: Promise.resolve("never-read") },
      });

      router.usePlugin(
        rscServerPluginFactory({
          "users.profile": () => () => payload as unknown as ReactNode,
        }),
      );

      await expect(router.start("/users/1")).rejects.toThrow(
        '[@real-router/rsc-server-plugin] the loader for route "users.profile" returned a defer() payload, but this plugin has no deferred channel',
      );

      const context = router.getState()?.context as
        Record<string, unknown> | undefined;

      expect(context && Object.hasOwn(context, "rsc")).toBe(false);
    });

    it("CONTROL — an ssr-data loader that returns it writes critical and deferred", async () => {
      const late = Promise.resolve("read");

      router.usePlugin(
        ssrDataPluginFactory({
          "users.profile": () => () =>
            defer({ critical: "shell", deferred: { late } }),
        }),
      );

      const state = await router.start("/users/1");

      expect(state.context.data).toBe("shell");
      expect(state.context.ssrDataDeferred).toStrictEqual({ late });
    });
  });
});
