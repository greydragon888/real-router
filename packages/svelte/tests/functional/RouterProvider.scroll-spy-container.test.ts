/**
 * `RouterProvider`'s `scrollSpy` when `scrollContainer` names another box: the
 * next page brings one of its own, and the state of the app picks one (#3346).
 * What the spy makes of the boxes of a page that scrolls, the tests of the React
 * adapter hold.
 */
import { browserPluginFactory } from "@real-router/browser-plugin";
import { createRouter, events } from "@real-router/core";
import { getPluginApi } from "@real-router/core/api";
import { render, screen } from "@testing-library/svelte";
import { SvelteMap } from "svelte/reactivity";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createTestRouterWithADefaultRouter } from "../helpers";
import RouterProviderBoxes from "../helpers/RouterProviderBoxes.svelte";
import RouterProviderPanes from "../helpers/RouterProviderPanes.svelte";
import {
  boxAt,
  hideBetweenHeadings,
  lastBoxAt,
  openPage,
  read,
  rest,
  showBetweenHeadings,
  url,
} from "../helpers/scroll-boxes";

import type { Router } from "@real-router/core";

describe("RouterProvider — scrollSpy goes over to the box that the app names now", () => {
  let router: Router;

  beforeEach(async () => {
    globalThis.history.replaceState(null, "", "/home");
    router = createTestRouterWithADefaultRouter();
    await router.start();
    openPage();
  });

  afterEach(() => {
    router.stop();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    globalThis.history.replaceState(null, "", "/");
  });

  async function navigate(name: string): Promise<void> {
    await router.navigate(name);
    await rest();
  }

  it("the next page has a box of its own", async () => {
    render(RouterProviderBoxes, {
      props: { router, scrollContainer: boxAt("main") },
    });
    await rest();

    await expect(read()).resolves.toStrictEqual([
      "/home#home-1",
      "/home#home-2",
    ]);

    await navigate("about");

    await expect(read()).resolves.toStrictEqual([
      "/about#about-1",
      "/about#about-2",
    ]);
  });

  it("the box has left with its page, and the next page has none", async () => {
    render(RouterProviderBoxes, {
      props: { router, scrollContainer: lastBoxAt("main") },
    });
    await rest();
    await navigate("test");

    await expect(read()).resolves.toStrictEqual(["/#test-1", "/#test-2"]);
  });

  it("a tab hides with none of its headings in the zone, and comes back", async () => {
    const getBox = boxAt("main:not([hidden])");

    render(RouterProviderPanes, {
      props: { router, scrollContainer: () => getBox },
    });
    await rest();
    await hideBetweenHeadings("#list");

    expect(url()).toBe("/home#text-1");

    await showBetweenHeadings("#list");

    expect(url()).toBe("/home#list-1");
  });

  it("a tab comes back with its list sorted anew, at an address that had a slash at the end", async () => {
    const getBox = boxAt("main:not([hidden])");

    router.stop();
    globalThis.history.replaceState(null, "", "/home/");
    router = createRouter([{ name: "home", path: "/home?sort" }]);
    router.usePlugin(browserPluginFactory());
    await router.start();
    render(RouterProviderPanes, {
      props: { router, scrollContainer: () => getBox },
    });
    await rest();
    await hideBetweenHeadings("#list");

    expect(url()).toBe("/home#text-1");

    // The links of the app have no slash at the end (#3349).
    await router.navigate("home", {}, { sort: "price" });
    await showBetweenHeadings("#list");

    expect(url()).toBe("/home#list-1");
  });

  it("nothing but the reader's scroll tells of the box on top", async () => {
    let top = "#list";

    const getBox = (): HTMLElement | null => boxAt(top)();

    render(RouterProviderPanes, {
      props: { router, scrollContainer: () => getBox },
    });
    await rest();
    top = "#text";
    boxAt(top)()!.dispatchEvent(new Event("scroll"));
    await rest();

    expect(url()).toBe("/home#text-1");
  });

  it.each<[string, (picked: () => string) => () => HTMLElement | null]>([
    ["the app gives another function", (picked) => boxAt(`#${picked()}`)],
    ["the function reads the state", (picked) => () => boxAt(`#${picked()}`)()],
  ])("the reader picks another pane: %s", async (_how, scrollContainer) => {
    render(RouterProviderPanes, { props: { router, scrollContainer } });
    await rest();

    expect(url()).toBe("/home#list-1");

    screen.getByRole("button", { name: "text" }).click();
    await rest();

    expect(url()).toBe("/home#text-1");
  });

  it("an effect of the app that navigates does not hear of what the function reads", async () => {
    const boxes = new SvelteMap([["now", "#list"]]);
    const getBox = (): HTMLElement | null => boxAt(boxes.get("now")!)();
    const onPicked = vi.fn((picked: string) => {
      if (picked === "text") {
        void router.navigate("about");
      }
    });

    render(RouterProviderPanes, {
      props: { router, scrollContainer: () => getBox, onPicked },
    });
    await rest();
    screen.getByRole("button", { name: "text" }).click();
    await rest();

    expect(url()).toBe("/about#list-1");

    boxes.set("now", "#text");
    await rest();

    expect(url()).toBe("/about#text-1");
    expect(onPicked).toHaveBeenCalledTimes(2);
  });

  it("the app gives another router", async () => {
    const other = createTestRouterWithADefaultRouter();
    const getBox = boxAt("#list");

    await other.start();

    const { rerender } = render(RouterProviderPanes, {
      props: { router, scrollContainer: () => getBox },
    });

    await rerender({ router: other });
    await rest();

    expect(other.getState()?.context.url?.hash).toBe("list-1");

    other.stop();
  });

  it("an error of the function stops nothing of the app", async () => {
    render(RouterProviderPanes, {
      props: {
        router,
        scrollContainer: (picked) => () => {
          if (picked() === "text") {
            throw new Error("the page has no box");
          }

          return boxAt("#list")();
        },
      },
    });
    await rest();
    screen.getByRole("button", { name: "text" }).click();

    await expect(rest()).rejects.toThrow("the page has no box");

    expect(document.title).toBe("text");

    screen.getByRole("button", { name: "list" }).click();
    await rest();

    await expect(read()).resolves.toStrictEqual([
      "/home#list-1",
      "/home#list-2",
    ]);
  });

  it("with an empty selector nothing asks the function", async () => {
    const getBox = vi.fn(boxAt("#list"));

    render(RouterProviderPanes, {
      props: { router, selector: "", scrollContainer: () => getBox },
    });
    await rest();
    screen.getByRole("button", { name: "text" }).click();
    await rest();

    expect(getBox).not.toHaveBeenCalled();
  });

  it("a page that no route matches has no address to write to", async () => {
    const onError = vi.fn();

    getPluginApi(router).addEventListener(events.TRANSITION_ERROR, onError);
    router.navigateToNotFound("/nowhere");
    render(RouterProviderBoxes, {
      props: { router, scrollContainer: boxAt("main") },
    });
    await rest();

    expect(onError).not.toHaveBeenCalled();
  });
});
