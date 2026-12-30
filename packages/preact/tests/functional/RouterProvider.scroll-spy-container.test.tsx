/**
 * `RouterProvider`'s `scrollSpy` when `scrollContainer` names another box: the
 * next page brings one of its own, and the state of the app picks one (#3346).
 * What the spy makes of the boxes of a page that scrolls, the tests of the React
 * adapter hold.
 */
import { browserPluginFactory } from "@real-router/browser-plugin";
import { createRouter, events } from "@real-router/core";
import { getPluginApi } from "@real-router/core/api";
import { act, fireEvent, render, screen } from "@testing-library/preact";
import { Fragment } from "preact";
import { useState } from "preact/hooks";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { RouterProvider, useRoute } from "@real-router/preact";

import { createTestRouterWithADefaultRouter } from "../helpers";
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
import type { Ref } from "preact";

function Box({
  name,
  give = null,
}: Readonly<{ name: string; give?: Ref<HTMLElement> }>) {
  return (
    <main id={name} ref={give}>
      <h2 id={`${name}-1`} />
      <h2 id={`${name}-2`} />
    </main>
  );
}

/** The page of the router, with a box of its own. The one at `/` has none. */
function Page({ give = null }: Readonly<{ give?: Ref<HTMLElement> }>) {
  const { name } = useRoute().route;

  return name === "test" ? (
    <section>
      <h2 id="test-1" />
      <h2 id="test-2" />
    </section>
  ) : (
    <Box key={name} name={name} give={give} />
  );
}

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
    await act(async () => {
      await router.navigate(name);
    });
    await rest();
  }

  it("the next page has a box of its own", async () => {
    render(
      <RouterProvider
        router={router}
        scrollSpy={{ selector: "h2", scrollContainer: boxAt("main") }}
      >
        <Page />
      </RouterProvider>,
    );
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
    render(
      <RouterProvider
        router={router}
        scrollSpy={{ selector: "h2", scrollContainer: lastBoxAt("main") }}
      >
        <Page />
      </RouterProvider>,
    );
    await rest();
    await navigate("test");

    await expect(read()).resolves.toStrictEqual(["/#test-1", "/#test-2"]);
  });

  it("a component keeps the box in its state", async () => {
    function App() {
      const [box, setBox] = useState<HTMLElement | null>(null);

      return (
        <RouterProvider
          router={router}
          scrollSpy={{ selector: "h2", scrollContainer: () => box }}
        >
          <Page give={setBox} />
        </RouterProvider>
      );
    }

    render(<App />);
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

  it("a tab hides with none of its headings in the zone, and comes back", async () => {
    render(
      <RouterProvider
        router={router}
        scrollSpy={{
          selector: "h2",
          scrollContainer: boxAt("main:not([hidden])"),
        }}
      >
        <Box name="list" />
        <Box name="text" />
      </RouterProvider>,
    );
    await rest();
    await hideBetweenHeadings("#list");

    expect(url()).toBe("/home#text-1");

    await showBetweenHeadings("#list");

    expect(url()).toBe("/home#list-1");
  });

  it("a tab comes back with its list sorted anew, at an address that had a slash at the end", async () => {
    function Tabs() {
      const { path } = useRoute().route;

      return (
        <>
          <main id="list">
            <Fragment key={path}>
              <h2 id="list-1" />
              <h2 id="list-2" />
            </Fragment>
          </main>
          <Box name="text" />
        </>
      );
    }

    router.stop();
    globalThis.history.replaceState(null, "", "/home/");
    router = createRouter([{ name: "home", path: "/home?sort" }]);
    router.usePlugin(browserPluginFactory());
    await router.start();
    render(
      <RouterProvider
        router={router}
        scrollSpy={{
          selector: "h2",
          scrollContainer: boxAt("main:not([hidden])"),
        }}
      >
        <Tabs />
      </RouterProvider>,
    );
    await rest();
    await hideBetweenHeadings("#list");

    expect(url()).toBe("/home#text-1");

    // The links of the app have no slash at the end (#3349).
    await act(async () => {
      await router.navigate("home", {}, { sort: "price" });
    });
    await showBetweenHeadings("#list");

    expect(url()).toBe("/home#list-1");
  });

  it("nothing but the reader's scroll tells of the box on top", async () => {
    let top = "#list";

    render(
      <RouterProvider
        router={router}
        scrollSpy={{ selector: "h2", scrollContainer: () => boxAt(top)() }}
      >
        <Box name="list" />
        <Box name="text" />
      </RouterProvider>,
    );
    await rest();
    top = "#text";
    boxAt(top)()!.dispatchEvent(new Event("scroll"));
    await rest();

    expect(url()).toBe("/home#text-1");
  });

  it("the app renders, and its function names another box now", async () => {
    let top = "#list";

    const getBox = (): HTMLElement | null => boxAt(top)();
    const draw = () => (
      <RouterProvider
        router={router}
        scrollSpy={{ selector: "h2", scrollContainer: getBox }}
      >
        <Box name="list" />
        <Box name="text" />
      </RouterProvider>
    );
    const { rerender } = render(draw());

    await rest();
    top = "#text";
    rerender(draw());
    await rest();

    expect(url()).toBe("/home#text-1");
  });

  it("the reader picks another pane of the page", async () => {
    function App() {
      const [pane, setPane] = useState("#list");

      return (
        <RouterProvider
          router={router}
          scrollSpy={{ selector: "h2", scrollContainer: boxAt(pane) }}
        >
          <button
            onClick={() => {
              setPane("#text");
            }}
          />
          <Box name="list" />
          <Box name="text" />
        </RouterProvider>
      );
    }

    render(<App />);
    await rest();

    expect(url()).toBe("/home#list-1");

    fireEvent.click(screen.getByRole("button"));
    await rest();

    expect(url()).toBe("/home#text-1");
  });

  it("an error of the function stops nothing of the app", async () => {
    function getBox(): HTMLElement | null {
      if (router.getState()?.name === "about") {
        throw new Error("the page has no box");
      }

      return boxAt("main")();
    }

    // Each click gives the provider another function.
    function App() {
      const [count, setCount] = useState(0);

      return (
        <RouterProvider
          router={router}
          scrollSpy={{ selector: "h2", scrollContainer: () => getBox() }}
        >
          <button
            onClick={() => {
              setCount(count + 1);
            }}
          >
            {count}
          </button>
          <Page />
        </RouterProvider>
      );
    }

    render(<App />);
    await rest();

    await expect(navigate("about")).rejects.toThrow("the page has no box");

    fireEvent.click(screen.getByRole("button"));

    await expect(rest()).rejects.toThrow("the page has no box");

    fireEvent.click(screen.getByRole("button"));

    expect(screen.getByRole("button").textContent).toBe("2");

    await navigate("test");

    await expect(read()).resolves.toStrictEqual(["/#test-1", "/#test-2"]);
  });

  it("a page that no route matches has no address to write to", async () => {
    const onError = vi.fn();

    getPluginApi(router).addEventListener(events.TRANSITION_ERROR, onError);
    router.navigateToNotFound("/nowhere");
    render(
      <RouterProvider
        router={router}
        scrollSpy={{ selector: "h2", scrollContainer: boxAt("main") }}
      >
        <Box name="nowhere" />
      </RouterProvider>,
    );
    await rest();

    expect(onError).not.toHaveBeenCalled();
  });
});
