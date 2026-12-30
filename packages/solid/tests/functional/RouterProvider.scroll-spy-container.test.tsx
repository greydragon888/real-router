/**
 * `RouterProvider`'s `scrollSpy` when `scrollContainer` names another box: the
 * next page brings one of its own, or has none (#3346). What the spy makes of the
 * boxes of a page that scrolls, the tests of the React adapter hold.
 */
import { browserPluginFactory } from "@real-router/browser-plugin";
import { createRouter, events } from "@real-router/core";
import { getPluginApi } from "@real-router/core/api";
import { render } from "@solidjs/testing-library";
import {
  createEffect,
  createMemo,
  createSignal,
  flush,
  For,
  Loading,
} from "solid-js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { RouterProvider, RouteView, useRoute } from "@real-router/solid";

import { createTestRouterWithADefaultRouter } from "../helpers";
import {
  boxAt,
  hideBetweenHeadings,
  openPage,
  read,
  rest,
  showBetweenHeadings,
  url,
} from "../helpers/scroll-boxes";

import type { Router } from "@real-router/core";

const Sections = (props: { of: string }) => (
  <>
    <h2 id={`${props.of}-1`} />
    <h2 id={`${props.of}-2`} />
  </>
);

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

  it("the page before stays for a while, as an exit animation keeps it", async () => {
    const Pages = () => {
      const route = useRoute();
      const [shown, setShown] = createSignal(["home"]);

      createEffect(
        () => route().route.name,
        (name) => {
          setShown((before) => [
            ...before.filter((page) => page !== name),
            name,
          ]);

          const leaving = setTimeout(setShown, 400, [name]);

          return () => {
            clearTimeout(leaving);
          };
        },
      );

      return (
        <For each={shown()}>
          {(name) => (
            <main>
              <Sections of={name} />
            </main>
          )}
        </For>
      );
    };

    render(() => (
      <RouterProvider
        router={router}
        scrollSpy={{ selector: "h2", scrollContainer: boxAt("main") }}
      >
        <Pages />
      </RouterProvider>
    ));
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

  it("the box of a `ref` has left with its page, and the next page has none", async () => {
    let box: HTMLElement | undefined;

    render(() => (
      <RouterProvider
        router={router}
        scrollSpy={{ selector: "h2", scrollContainer: () => box ?? null }}
      >
        <RouteView nodeName="">
          <RouteView.Match segment="home">
            <main ref={box}>
              <Sections of="home" />
            </main>
          </RouteView.Match>
          <RouteView.Match segment="about">
            <section>
              <Sections of="about" />
            </section>
          </RouteView.Match>
        </RouteView>
      </RouterProvider>
    ));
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

  it("the box of a `ref` waits for its data, and the reader goes on to a page without one", async () => {
    let box: HTMLElement | undefined;

    const Content = () => {
      const name = createMemo(() => new Promise<string>(() => {}));

      return <Sections of={name()} />;
    };

    render(() => (
      <RouterProvider
        router={router}
        scrollSpy={{ selector: "h2", scrollContainer: () => box ?? null }}
      >
        <RouteView nodeName="">
          <RouteView.Match segment="test">
            <Loading fallback="…">
              <main ref={box}>
                <Content />
              </main>
            </Loading>
          </RouteView.Match>
          <RouteView.Match segment="about">
            <section>
              <Sections of="about" />
            </section>
          </RouteView.Match>
        </RouteView>
      </RouterProvider>
    ));
    await rest();
    await navigate("test");

    expect(box?.isConnected).toBe(false);

    await navigate("about");

    await expect(read()).resolves.toStrictEqual([
      "/about#about-1",
      "/about#about-2",
    ]);
  });

  // Solid creates the box, and gives it to the `ref`, while its content waits.
  it.each<[string, string, (app: Router) => Promise<unknown>]>([
    [
      "the address names a section in it",
      "/home#home-2",
      () => Promise.resolve(),
    ],
    [
      "the app changes the query of an address that had a slash at the end",
      "/home/#home-2",
      (app) => app.navigate("home", {}, { sort: "price" }),
    ],
  ])(
    "the box of a `ref` waits for its data, and %s",
    async (_, address, change) => {
      let box: HTMLElement | undefined;
      let finish: (name: string) => void = () => {};
      const data = new Promise<string>((resolve) => {
        finish = resolve;
      });

      const Content = () => {
        const name = createMemo(() => data);

        return <Sections of={name()} />;
      };

      router.stop();
      globalThis.history.replaceState(null, "", address);
      router = createRouter([{ name: "home", path: "/home?sort" }]);
      router.usePlugin(browserPluginFactory());
      await router.start();
      render(() => (
        <RouterProvider
          router={router}
          scrollSpy={{ selector: "h2", scrollContainer: () => box ?? null }}
        >
          <aside>
            <h2 id="menu" />
          </aside>
          <Loading fallback="…">
            <main ref={box}>
              <Content />
            </main>
          </Loading>
        </RouterProvider>
      ));
      await rest();
      await change(router);
      await rest();

      expect(box?.isConnected).toBe(false);
      expect(url()).toBe("/home#home-2");

      finish("home");
      await rest();

      expect(box?.isConnected).toBe(true);
      expect(url()).toBe("/home#home-2");
    },
  );

  it("a tab hides with none of its headings in the zone, and comes back", async () => {
    render(() => (
      <RouterProvider
        router={router}
        scrollSpy={{
          selector: "h2",
          scrollContainer: boxAt("main:not([hidden])"),
        }}
      >
        <main id="list">
          <Sections of="list" />
        </main>
        <main>
          <Sections of="text" />
        </main>
      </RouterProvider>
    ));
    await rest();
    await hideBetweenHeadings("#list");

    expect(url()).toBe("/home#text-1");

    await showBetweenHeadings("#list");

    expect(url()).toBe("/home#list-1");
  });

  it("a tab comes back with its list sorted anew, at an address that had a slash at the end", async () => {
    const Tabs = () => {
      const route = useRoute();

      return (
        <>
          <main id="list">
            <For each={[route().route.search.sort]}>
              {() => <Sections of="list" />}
            </For>
          </main>
          <main>
            <Sections of="text" />
          </main>
        </>
      );
    };

    router.stop();
    globalThis.history.replaceState(null, "", "/home/");
    router = createRouter([{ name: "home", path: "/home?sort" }]);
    router.usePlugin(browserPluginFactory());
    await router.start();
    render(() => (
      <RouterProvider
        router={router}
        scrollSpy={{
          selector: "h2",
          scrollContainer: boxAt("main:not([hidden])"),
        }}
      >
        <Tabs />
      </RouterProvider>
    ));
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

    render(() => (
      <RouterProvider
        router={router}
        scrollSpy={{ selector: "h2", scrollContainer: () => boxAt(top)() }}
      >
        <main id="list">
          <Sections of="list" />
        </main>
        <main id="text">
          <Sections of="text" />
        </main>
      </RouterProvider>
    ));
    await rest();
    top = "#text";
    boxAt(top)()!.dispatchEvent(new Event("scroll"));
    await rest();

    expect(url()).toBe("/home#text-1");
  });

  it("an effect of the app that navigates does not hear of what the function reads", async () => {
    const [isSignedIn, setSignedIn] = createSignal(true);
    const [box, setBox] = createSignal("main");
    const run = vi.fn(() => {
      if (!isSignedIn()) {
        void router.navigate("about");
      }
    });

    const Page = () => {
      createEffect(run, () => {});

      return (
        <main>
          <Sections of="page" />
        </main>
      );
    };

    render(() => (
      <RouterProvider
        router={router}
        scrollSpy={{
          selector: "h2",
          scrollContainer: () => boxAt(box())(),
        }}
      >
        <Page />
      </RouterProvider>
    ));
    await rest();
    setSignedIn(false);
    await rest();

    expect(url()).toBe("/about#page-1");

    setBox("body main");
    await rest();

    expect(run).toHaveBeenCalledTimes(2);
  });

  it("the options stay the ones of the mount", async () => {
    const [pane, setPane] = createSignal("#list");

    class Options {
      readonly selector = "h2";

      get scrollContainer(): () => HTMLElement | null {
        return boxAt(pane());
      }
    }

    render(() => (
      <RouterProvider router={router} scrollSpy={new Options()}>
        <main id="list">
          <Sections of="list" />
        </main>
        <main id="text">
          <Sections of="text" />
        </main>
      </RouterProvider>
    ));
    await rest();
    setPane("#text");
    flush();
    // The spy asks for its box when another one scrolls.
    boxAt("#text")()!.dispatchEvent(new Event("scroll"));

    await expect(read()).resolves.toStrictEqual([
      "/home#list-1",
      "/home#list-2",
    ]);
  });

  it("a page that no route matches has no address to write to", async () => {
    const onError = vi.fn();

    getPluginApi(router).addEventListener(events.TRANSITION_ERROR, onError);
    router.navigateToNotFound("/nowhere");
    render(() => (
      <RouterProvider
        router={router}
        scrollSpy={{ selector: "h2", scrollContainer: boxAt("main") }}
      >
        <main>
          <Sections of="nowhere" />
        </main>
      </RouterProvider>
    ));
    await rest();

    expect(onError).not.toHaveBeenCalled();
  });
});
