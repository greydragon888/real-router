import { browserPluginFactory } from "@real-router/browser-plugin";
import { createRouter } from "@real-router/core";
import { act, render, screen } from "@testing-library/react";
import { useEffect, useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { RouterProvider, useRoute } from "@real-router/react";

import type { Router } from "@real-router/core";
import type { ReactNode } from "react";

const ROUTES = [
  { name: "home", path: "/" },
  { name: "about", path: "/about" },
  { name: "contact", path: "/contact" },
];

const TITLES: Record<string, string> = {
  home: "Home",
  about: "About",
  contact: "Contact",
};

const SAFARI_READY_DELAY = 100;
const CLEAR_DELAY = 7000;

/** The page of each route, under its own heading. */
function Page(): ReactNode {
  const { route } = useRoute();

  return <h1>{TITLES[route.name]}</h1>;
}

function announcer(): HTMLElement | null {
  return document.querySelector<HTMLElement>("[data-real-router-announcer]");
}

function firstChildOfBody(): Element | null {
  return document.querySelector("body > :first-child");
}

function announced(): string | null | undefined {
  return announcer()?.textContent;
}

/** Animation frames run only when a cell asks for the next one. */
let frames: Map<number, FrameRequestCallback>;
let lastFrameId: number;

function stubFrames(): void {
  frames = new Map();
  lastFrameId = 0;
  vi.stubGlobal(
    "requestAnimationFrame",
    (callback: FrameRequestCallback): number => {
      lastFrameId += 1;
      frames.set(lastFrameId, callback);

      return lastFrameId;
    },
  );
  vi.stubGlobal("cancelAnimationFrame", (id: number): void => {
    frames.delete(id);
  });
}

/** Runs the callbacks due now; the frames they request wait for the next call. */
function nextFrame(): void {
  const due = [...frames.values()];

  frames.clear();
  act(() => {
    for (const callback of due) {
      callback(0);
    }
  });
}

function twoFrames(): void {
  nextFrame();
  nextFrame();
}

function advance(ms: number): void {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
}

/** Past the Safari-ready window. */
function ready(): void {
  advance(SAFARI_READY_DELAY);
}

async function navigate(router: Router, name: string): Promise<void> {
  await act(async () => {
    await router.navigate(name);
  });
  twoFrames();
}

function mount(router: Router, children: ReactNode = <div />) {
  return render(
    <RouterProvider router={router} announceNavigation>
      {children}
    </RouterProvider>,
  );
}

describe("RouterProvider announceNavigation", () => {
  let router: Router;

  beforeEach(async () => {
    vi.useFakeTimers();
    stubFrames();
    // The canonical order: the router starts, then the provider mounts.
    router = createRouter(ROUTES);
    await router.start("/");
  });

  afterEach(() => {
    router.stop();
    document.title = "";
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  describe("the live region", () => {
    it("is the first child of <body>", () => {
      mount(router);

      expect(firstChildOfBody()).toBe(announcer());
    });

    it("is hidden from view", () => {
      mount(router);

      const style = announcer()?.style;

      expect({
        position: style?.position,
        width: style?.width,
        height: style?.height,
        overflow: style?.overflow,
        whiteSpace: style?.whiteSpace,
      }).toStrictEqual({
        position: "absolute",
        width: "1px",
        height: "1px",
        overflow: "hidden",
        whiteSpace: "nowrap",
      });
    });
  });

  describe("the announced text", () => {
    it("reads the heading without the whitespace around its text", async () => {
      function PageWithIcon(): ReactNode {
        const { route } = useRoute();

        return (
          <h1>
            <svg aria-hidden="true" /> {TITLES[route.name]}
          </h1>
        );
      }

      mount(router, <PageWithIcon />);
      ready();

      await navigate(router, "about");

      expect(announced()).toBe("Navigated to About");
    });

    it("names the address of a page the router does not know", async () => {
      const browserRouter = createRouter(ROUTES, { allowNotFound: true });

      browserRouter.usePlugin(browserPluginFactory());
      await browserRouter.start("/");

      try {
        mount(browserRouter);
        ready();

        await act(async () => {
          browserRouter.navigateToNotFound("/no-such-page");
        });
        twoFrames();

        expect(announced()).toBe("Navigated to /no-such-page");
      } finally {
        browserRouter.stop();
        history.replaceState(null, "", "/");
      }
    });

    it("reads the heading the page shows two frames after the commit", async () => {
      // A page that fills its heading in the frame after it renders.
      function LatePage(): ReactNode {
        const { route } = useRoute();
        const [heading, setHeading] = useState("");

        useEffect(() => {
          const id = requestAnimationFrame(() => {
            setHeading(TITLES[route.name] ?? "");
          });

          return () => {
            cancelAnimationFrame(id);
          };
        }, [route.name]);

        return <h1>{heading}</h1>;
      }

      mount(router, <LatePage />);
      nextFrame();
      ready();

      await navigate(router, "about");

      expect(announced()).toBe("Navigated to About");
    });
  });

  describe("focus", () => {
    it("moves focus to the incoming heading without scrolling the page", async () => {
      const focus = vi.spyOn(HTMLElement.prototype, "focus");

      mount(router, <Page />);
      ready();

      await navigate(router, "about");

      expect(screen.getByRole("heading", { level: 1 })).toHaveFocus();
      expect(focus.mock.calls).toStrictEqual([[{ preventScroll: true }]]);
    });

    it("moves focus to the heading of a navigation announced once the Safari-ready window ends", async () => {
      mount(router, <Page />);

      await navigate(router, "about");

      const inWindow = announced();

      ready();

      expect({ inWindow, after: announced() }).toStrictEqual({
        inWindow: "",
        after: "Navigated to About",
      });
      expect(screen.getByRole("heading", { level: 1 })).toHaveFocus();
    });
  });

  describe("clearing", () => {
    it("keeps a new announcement for its full delay when it replaces one still shown", async () => {
      mount(router);
      ready();

      document.title = "About";
      await navigate(router, "about");
      advance(CLEAR_DELAY - 2000);

      document.title = "Contact";
      await navigate(router, "contact");
      advance(2000 + 1);

      const pastFirstDelay = announced();

      advance(CLEAR_DELAY);

      expect({ pastFirstDelay, pastOwnDelay: announced() }).toStrictEqual({
        pastFirstDelay: "Navigated to Contact",
        pastOwnDelay: "",
      });
    });

    it("announces a page with the same heading again once the previous announcement has cleared", async () => {
      function SameHeading(): ReactNode {
        const { route } = useRoute();

        return <h1 key={route.name}>Docs</h1>;
      }

      mount(router, <SameHeading />);
      ready();

      await navigate(router, "about");
      advance(CLEAR_DELAY);

      const cleared = announced();

      await navigate(router, "home");

      expect({ cleared, again: announced() }).toStrictEqual({
        cleared: "",
        again: "Navigated to Docs",
      });
    });
  });

  describe("unmount", () => {
    it("an unmounted provider requests no frame on later navigations", async () => {
      const view = mount(router);

      ready();

      await act(async () => {
        await router.navigate("about");
      });

      const whileMounted = frames.size;

      twoFrames();
      view.unmount();

      await act(async () => {
        await router.navigate("contact");
      });

      expect({
        whileMounted: whileMounted > 0,
        afterUnmount: frames.size,
      }).toStrictEqual({
        whileMounted: true,
        afterUnmount: 0,
      });
    });

    it("a provider that unmounts leaves a sibling provider's later announcement in place", async () => {
      // Two applications on one page, each with its own router, share the region.
      const sibling = createRouter(ROUTES);

      await sibling.start("/");

      try {
        const { unmount: unmountFirst } = mount(router);

        mount(sibling);
        ready();

        document.title = "About";
        await navigate(router, "about");
        advance(1000);
        unmountFirst();

        document.title = "Contact";
        await navigate(sibling, "contact");
        advance(CLEAR_DELAY - 1000 + 1);

        const pastFirstDelay = announced();

        advance(1000);

        expect({ pastFirstDelay, pastOwnDelay: announced() }).toStrictEqual({
          pastFirstDelay: "Navigated to Contact",
          pastOwnDelay: "",
        });
      } finally {
        sibling.stop();
      }
    });
  });
});
