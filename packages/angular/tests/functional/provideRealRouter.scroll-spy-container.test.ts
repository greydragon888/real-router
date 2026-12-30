/**
 * `scrollSpy` of `provideRealRouter` when `scrollContainer` names another box: the
 * next page brings one of its own (#3346). What the spy makes of the boxes of a
 * page that scrolls, the tests of the React adapter hold.
 */
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  signal,
} from "@angular/core";
import { TestBed } from "@angular/core/testing";
import { browserPluginFactory } from "@real-router/browser-plugin";
import { createRouter, events } from "@real-router/core";
import { getPluginApi } from "@real-router/core/api";
import { afterEach, describe, expect, it, vi } from "vitest";

import { injectRoute, provideRealRouter } from "@real-router/angular";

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

/**
 * Each page has a box of its own. `/panes` has two, and `/plain` has none. Another
 * `sort` draws the headings anew.
 */
@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @for (box of boxes(); track box) {
      <main [id]="box">
        @for (sort of sorts(); track sort) {
          <h2 [id]="box + '-1'"></h2>
          <h2 [id]="box + '-2'"></h2>
        }
      </main>
    } @empty {
      <section>
        <h2 id="plain-1"></h2>
        <h2 id="plain-2"></h2>
      </section>
    }
  `,
})
class Pages {
  protected readonly boxes = computed(() => {
    const { name } = this.#route.routeState().route;

    if (name === "plain") {
      return [];
    }

    return name === "panes" ? ["list", "text"] : [name];
  });

  protected readonly sorts = computed(() => [
    this.#route.routeState().route.search.sort,
  ]);

  readonly #route = injectRoute();
}

describe("provideRealRouter — scrollSpy goes over to the box that the app names now", () => {
  let router: Router;

  async function open(
    page: string,
    scrollSpy: { selector: string; scrollContainer: () => HTMLElement | null },
  ): Promise<void> {
    globalThis.history.replaceState(null, "", page);
    router = createRouter([
      { name: "home", path: "/home" },
      { name: "about", path: "/about" },
      { name: "panes", path: "/panes?sort" },
      { name: "plain", path: "/plain" },
    ]);
    router.usePlugin(browserPluginFactory());
    await router.start();
    openPage();
    TestBed.configureTestingModule({
      providers: [provideRealRouter(router, { scrollSpy })],
    });
    TestBed.createComponent(Pages);
    await rest();
  }

  afterEach(() => {
    TestBed.resetTestingModule();
    router.stop();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    globalThis.history.replaceState(null, "", "/");
  });

  it("the next page has a box of its own", async () => {
    await open("/home", { selector: "h2", scrollContainer: boxAt("main") });

    await expect(read()).resolves.toStrictEqual([
      "/home#home-1",
      "/home#home-2",
    ]);

    await router.navigate("about");
    await rest();

    await expect(read()).resolves.toStrictEqual([
      "/about#about-1",
      "/about#about-2",
    ]);
  });

  it("the box has left with its page, and the next page has none", async () => {
    await open("/home", { selector: "h2", scrollContainer: lastBoxAt("main") });
    await router.navigate("plain");
    await rest();

    await expect(read()).resolves.toStrictEqual([
      "/plain#plain-1",
      "/plain#plain-2",
    ]);
  });

  it("an effect of the app that navigates does not hear of what the function reads", async () => {
    const isSignedIn = signal(true);
    const box = signal("main");
    const run = vi.fn(() => {
      if (!isSignedIn()) {
        void router.navigate("about");
      }
    });

    await open("/home", {
      selector: "h2",
      scrollContainer: () => boxAt(box())(),
    });
    TestBed.runInInjectionContext(() => effect(run));
    await rest();
    isSignedIn.set(false);
    await rest();

    expect(url()).toBe("/about#about-1");

    box.set("body main");
    await rest();

    expect(run).toHaveBeenCalledTimes(2);
  });

  it("an error of the function stops nothing of the app", async () => {
    const getBox = (): HTMLElement | null => {
      if (router.getState()?.name === "about") {
        throw new Error("the page has no box");
      }

      return boxAt("main")();
    };

    await open("/home", { selector: "h2", scrollContainer: getBox });
    await router.navigate("about");

    await expect(rest()).rejects.toThrow("the page has no box");

    await router.navigate("plain");
    await rest();

    await expect(read()).resolves.toStrictEqual([
      "/plain#plain-1",
      "/plain#plain-2",
    ]);
  });

  it("a page that no route matches has no address to write to", async () => {
    const onError = vi.fn();

    await open("/nowhere", { selector: "h2", scrollContainer: boxAt("main") });
    getPluginApi(router).addEventListener(events.TRANSITION_ERROR, onError);
    await read();

    expect(onError).not.toHaveBeenCalled();
  });

  it("a tab hides with none of its headings in the zone, and comes back", async () => {
    await open("/panes", {
      selector: "h2",
      scrollContainer: boxAt("main:not([hidden])"),
    });
    await hideBetweenHeadings("#list");

    expect(url()).toBe("/panes#text-1");

    await showBetweenHeadings("#list");

    expect(url()).toBe("/panes#list-1");
  });

  it("a tab comes back with its list sorted anew, at an address that had a slash at the end", async () => {
    await open("/panes/", {
      selector: "h2",
      scrollContainer: boxAt("main:not([hidden])"),
    });
    await hideBetweenHeadings("#list");

    expect(url()).toBe("/panes#text-1");

    // The links of the app have no slash at the end (#3349).
    await router.navigate("panes", {}, { sort: "price" });
    await showBetweenHeadings("#list");

    expect(url()).toBe("/panes#list-1");
  });

  it("nothing but the reader's scroll tells of the box on top", async () => {
    let top = "#list";

    await open("/panes", {
      selector: "h2",
      scrollContainer: () => boxAt(top)(),
    });
    top = "#text";
    boxAt(top)()!.dispatchEvent(new Event("scroll"));
    await rest();

    expect(url()).toBe("/panes#text-1");
  });

  it("the options stay the ones of the bootstrap", async () => {
    let pane = "#list";

    class Options {
      readonly selector = "h2";

      get scrollContainer(): () => HTMLElement | null {
        return boxAt(pane);
      }
    }

    await open("/panes", new Options());
    pane = "#text";
    // The spy asks for its box when another one scrolls.
    boxAt("#text")()!.dispatchEvent(new Event("scroll"));

    await expect(read()).resolves.toStrictEqual([
      "/panes#list-1",
      "/panes#list-2",
    ]);
  });
});
