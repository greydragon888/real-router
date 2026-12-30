import { EnvironmentInjector } from "@angular/core";
import { TestBed } from "@angular/core/testing";
import { createRouter } from "@real-router/core";
import { describe, beforeEach, afterEach, it, expect, vi } from "vitest";

import { provideRealRouter } from "@real-router/angular";

const STORAGE_KEY = "real-router:scroll";

const routes = [
  { name: "home", path: "/" },
  { name: "users", path: "/users" },
];

describe("provideRealRouter — scrollRestoration", () => {
  let router: ReturnType<typeof createRouter>;

  beforeEach(async () => {
    sessionStorage.clear();
    history.scrollRestoration = "auto";
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
      cb(0);

      return 0;
    });
    router = createRouter(routes);
    await router.start("/");
  });

  afterEach(() => {
    router.stop();
    sessionStorage.clear();
    history.scrollRestoration = "auto";
    document.body.replaceChildren();
    vi.unstubAllGlobals();
    TestBed.resetTestingModule();
  });

  it("no options — history.scrollRestoration unchanged", () => {
    TestBed.configureTestingModule({
      providers: [provideRealRouter(router)],
    });
    TestBed.inject(EnvironmentInjector);

    expect(history.scrollRestoration).toBe("auto");
  });

  it("scrollRestoration provided — flips history.scrollRestoration to 'manual'", () => {
    TestBed.configureTestingModule({
      providers: [
        provideRealRouter(router, {
          scrollRestoration: { mode: "restore" },
        }),
      ],
    });
    // Trigger environment initializer.
    TestBed.inject(EnvironmentInjector);

    expect(history.scrollRestoration).toBe("manual");
  });

  it("reset module restores history.scrollRestoration", () => {
    TestBed.configureTestingModule({
      providers: [
        provideRealRouter(router, {
          scrollRestoration: { mode: "restore" },
        }),
      ],
    });
    TestBed.inject(EnvironmentInjector);

    expect(history.scrollRestoration).toBe("manual");

    TestBed.resetTestingModule();

    expect(history.scrollRestoration).toBe("auto");
  });

  it('mode: "native" leaves the scroll to the browser', () => {
    TestBed.configureTestingModule({
      providers: [
        provideRealRouter(router, { scrollRestoration: { mode: "native" } }),
      ],
    });
    TestBed.inject(EnvironmentInjector);

    expect(history.scrollRestoration).toBe("auto");
  });

  it("scrolls and saves by the options that the app gives", async () => {
    const anchor = document.createElement("div");
    const list = document.createElement("div");
    const anchorScrollIntoView = vi.fn();
    const listScrollTo = vi.fn();

    anchor.id = "part";
    anchor.scrollIntoView = anchorScrollIntoView;
    document.body.append(anchor, list);
    list.scrollTo = listScrollTo;
    list.scrollTop = 700;
    TestBed.configureTestingModule({
      providers: [
        provideRealRouter(router, {
          scrollRestoration: {
            anchorScrolling: false,
            behavior: "smooth",
            storageKey: "app-a:scroll",
            scrollContainer: () => list,
          },
        }),
      ],
    });
    TestBed.inject(EnvironmentInjector);

    globalThis.location.hash = "#part";
    await router.navigate("users");
    globalThis.location.hash = "";

    expect({
      anchor: anchorScrollIntoView.mock.calls,
      list: listScrollTo.mock.calls,
      own: sessionStorage.getItem("app-a:scroll"),
      shared: sessionStorage.getItem(STORAGE_KEY),
    }).toStrictEqual({
      anchor: [],
      list: [[{ top: 0, left: 0, behavior: "smooth" }]],
      own: JSON.stringify({ "/": 700 }),
      shared: null,
    });
  });

  it("scrolls the window once the container has left with its page (#3346)", async () => {
    const scrollTo = vi.spyOn(globalThis, "scrollTo");
    const container = document.createElement("div");

    container.scrollTo = () => undefined;
    document.body.append(container);
    TestBed.configureTestingModule({
      providers: [
        provideRealRouter(router, {
          scrollRestoration: { scrollContainer: () => container },
        }),
      ],
    });
    TestBed.inject(EnvironmentInjector);
    // It leaves with its page, once the position there has been saved.
    router.subscribe(() => {
      container.remove();
    });
    await router.navigate("users");
    Object.defineProperty(globalThis, "scrollY", {
      value: 900,
      configurable: true,
    });
    scrollTo.mockClear();
    await router.navigate("home");

    expect({
      saved: JSON.parse(sessionStorage.getItem(STORAGE_KEY)!) as unknown,
      scrolls: scrollTo.mock.calls,
    }).toStrictEqual({
      saved: { "/": 0, "/users": 900 },
      scrolls: [[{ top: 0, left: 0, behavior: "auto" }]],
    });
  });

  it("pagehide captures position when scrollRestoration is enabled", () => {
    Object.defineProperty(globalThis, "scrollY", {
      value: 512,
      configurable: true,
    });

    TestBed.configureTestingModule({
      providers: [
        provideRealRouter(router, {
          scrollRestoration: { mode: "restore" },
        }),
      ],
    });
    TestBed.inject(EnvironmentInjector);

    globalThis.dispatchEvent(new Event("pagehide"));

    const saved = JSON.parse(
      sessionStorage.getItem(STORAGE_KEY) ?? "{}",
    ) as Record<string, number>;

    expect(Object.values(saved)).toContain(512);
  });

  it("a page unloaded in the frame after a navigation saves the position of the route on screen", async () => {
    const frames: FrameRequestCallback[] = [];
    const unloadAt = (y: number): unknown => {
      Object.defineProperty(globalThis, "scrollY", {
        value: y,
        configurable: true,
      });
      globalThis.dispatchEvent(new Event("pagehide"));

      return JSON.parse(sessionStorage.getItem(STORAGE_KEY) ?? "null");
    };

    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) =>
      frames.push(cb),
    );
    TestBed.configureTestingModule({
      providers: [
        provideRealRouter(router, { scrollRestoration: { mode: "restore" } }),
      ],
    });
    TestBed.inject(EnvironmentInjector);

    await router.navigate("users");

    expect(unloadAt(100)).toStrictEqual({ "/": 100 });

    for (const frame of frames.splice(0)) {
      frame(0);
    }

    expect(unloadAt(40)).toStrictEqual({ "/": 100, "/users": 40 });
  });

  it("keeps to the container it was given at bootstrap", () => {
    const list = document.createElement("div");
    const other = document.createElement("div");
    const scrollRestoration = { scrollContainer: () => list };

    document.body.append(list, other);
    list.scrollTop = 700;
    TestBed.configureTestingModule({
      providers: [provideRealRouter(router, { scrollRestoration })],
    });
    TestBed.inject(EnvironmentInjector);

    scrollRestoration.scrollContainer = () => other;
    globalThis.dispatchEvent(new Event("pagehide"));

    expect(
      JSON.parse(sessionStorage.getItem(STORAGE_KEY) ?? "null"),
    ).toStrictEqual({ "/": 700 });
  });

  it("takes the container that an instance of a class names", () => {
    const list = document.createElement("div");

    class ListScroll {
      get scrollContainer(): () => HTMLElement {
        return () => list;
      }
    }

    document.body.append(list);
    list.scrollTop = 700;
    TestBed.configureTestingModule({
      providers: [
        provideRealRouter(router, { scrollRestoration: new ListScroll() }),
      ],
    });
    TestBed.inject(EnvironmentInjector);

    globalThis.dispatchEvent(new Event("pagehide"));

    expect(
      JSON.parse(sessionStorage.getItem(STORAGE_KEY) ?? "null"),
    ).toStrictEqual({ "/": 700 });
  });
});
