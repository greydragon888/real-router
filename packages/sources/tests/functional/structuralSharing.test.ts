import { createRouter } from "@real-router/core";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

import { createRouteSource, createTransitionSource } from "../../src";

import type { Router } from "@real-router/core";

describe("structural sharing", () => {
  const routes = [
    { name: "home", path: "/" },
    {
      name: "users",
      path: "/users",
      children: [
        { name: "list", path: "/" },
        { name: "view", path: "/:id" },
        { name: "edit", path: "/:id/edit" },
      ],
    },
    {
      name: "admin",
      path: "/admin",
      children: [
        { name: "dashboard", path: "/" },
        { name: "settings", path: "/settings" },
      ],
    },
  ];

  let router: Router;

  beforeEach(async () => {
    router = createRouter(routes);
    await router.start("/");
  });

  afterEach(() => {
    router.stop();
  });

  // ===

  describe("createRouteSource", () => {
    it("listener called on navigation (path changes)", async () => {
      const source = createRouteSource(router);
      const listener = vi.fn();

      source.subscribe(listener);

      await router.navigate("users.view", { id: "1" });

      expect(listener).toHaveBeenCalledTimes(1);
      expect(source.getSnapshot().route?.name).toBe("users.view");
    });

    it("snapshot updates correctly across multiple navigations", async () => {
      const source = createRouteSource(router);
      const listener = vi.fn();

      source.subscribe(listener);

      await router.navigate("users.view", { id: "1" });
      await router.navigate("admin.settings");

      expect(listener).toHaveBeenCalledTimes(2);
      expect(source.getSnapshot().route?.name).toBe("admin.settings");
      expect(source.getSnapshot().previousRoute?.name).toBe("users.view");
    });
  });

  // ===

  describe("createTransitionSource", () => {
    it("TRANSITION_START listener fires on first transition, snapshot updates", async () => {
      const source = createTransitionSource(router);
      const listener = vi.fn();

      source.subscribe(listener);

      await router.navigate("admin.settings");

      // Sync nav (no async guards): START + LEAVE_APPROVE + SUCCESS = 3
      // notifications. Final state is IDLE singleton.
      expect(listener).toHaveBeenCalledTimes(3);
      expect(source.getSnapshot().isTransitioning).toBe(false);
    });
  });
});
