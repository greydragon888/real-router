import { createRouter } from "@real-router/core";
import { tick } from "svelte";
import { describe, it, expect, afterEach } from "vitest";

import ManyConsumers from "./components/ManyConsumers.svelte";
import ManyLinks from "./components/ManyLinks.svelte";
import StressConsumer from "./components/StressConsumer.svelte";
import {
  createStressRouter,
  expectedRenders,
  renderWithRouter,
  navigateSequentially,
  roundRobinRoutes,
} from "./helpers";

describe("combined SPA simulation (Svelte)", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("8.1: 30 Links + 10 useRouteNode consumers + 100 navigations — each consumer re-renders only for its own route, one Link is active", async () => {
    const routes = Array.from({ length: 30 }, (_, i) => ({
      name: `page${i}`,
      path: `/page${i}`,
    }));
    const router = createRouter(routes, { defaultRoute: "page0" });

    await router.start("/page0");

    const { container: linkContainer, unmount: unmountLinks } =
      renderWithRouter(router, ManyLinks, {
        count: 30,
        prefix: "page",
      });

    await tick();

    const sidebarRenders: number[] = Array.from({ length: 10 }, () => 0);
    const onRenders = sidebarRenders.map((_, i) => () => {
      sidebarRenders[i]++;
    });

    const { unmount: unmountConsumers } = renderWithRouter(
      router,
      ManyConsumers,
      {
        count: 10,
        prefix: "page",
        onRenders,
      },
    );

    await tick();

    const targets = Array.from(
      { length: 100 },
      (_, nav) => `page${(nav + 1) % 30}`,
    );

    for (const target of targets) {
      await router.navigate(target);
      await tick();
    }

    expect(sidebarRenders).toStrictEqual(
      expectedRenders(10, "page0", targets, "page"),
    );

    // The 100th navigation lands on page10, whose Link alone is active.
    const active = linkContainer.querySelectorAll<HTMLElement>(".active");

    expect(active).toHaveLength(1);
    expect(active[0].dataset.testid).toBe("link-10");

    unmountLinks();
    unmountConsumers();
    router.stop();
  });

  it("8.2: 50 Links + 100 navigations — correct final active state", async () => {
    const routes = Array.from({ length: 50 }, (_, i) => ({
      name: `item${i}`,
      path: `/item${i}`,
    }));
    const router = createRouter(routes, { defaultRoute: "item0" });

    await router.start("/item0");

    const { container, unmount } = renderWithRouter(router, ManyLinks, {
      count: 50,
      prefix: "item",
    });

    await tick();

    const routeNames = roundRobinRoutes(
      Array.from({ length: 49 }, (_, i) => `item${i + 1}`),
      100,
    );

    await navigateSequentially(
      router,
      routeNames.map((name) => ({ name })),
    );

    const finalRoute = routeNames.at(-1);

    expect(router.getState()?.name).toBe(finalRoute);

    // The final route is item2, whose Link alone is active.
    const activeLinks = container.querySelectorAll<HTMLElement>(".active");

    expect(activeLinks).toHaveLength(1);
    expect(activeLinks[0].dataset.testid).toBe(
      `link-${finalRoute?.slice("item".length)}`,
    );

    unmount();
    router.stop();
  });

  it("8.3: mount → 50 nav → unmount → remount → 50 nav — the remounted consumer follows every navigation", async () => {
    const router = createStressRouter(50);

    await router.start("/route0");

    let renderCount = 0;

    const { unmount } = renderWithRouter(router, StressConsumer, {
      nodeName: "",
      onRender: () => {
        renderCount++;
      },
    });

    await tick();

    for (let i = 0; i < 50; i++) {
      await router.navigate(`route${(i % 49) + 1}`);
      await tick();
    }

    // The root node consumer runs at mount and on each of the 50
    // navigations, which never repeat the route they leave.
    expect(renderCount).toBe(51);

    unmount();

    renderCount = 0;

    const { container, unmount: unmount2 } = renderWithRouter(
      router,
      StressConsumer,
      {
        nodeName: "",
        onRender: () => {
          renderCount++;
        },
      },
    );

    await tick();

    for (let i = 0; i < 50; i++) {
      await router.navigate(`route${((i + 1) % 49) + 1}`);
      await tick();
    }

    expect(renderCount).toBe(51);
    expect(router.getState()?.name).toBe("route2");
    expect(container.querySelector("div")?.textContent).toBe("route2");

    unmount2();
    router.stop();
  });
});
