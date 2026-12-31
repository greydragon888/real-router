import { createRouter, errorCodes, RouterError } from "@real-router/core";
import {
  getLifecycleApi,
  getPluginApi,
  getRoutesApi,
} from "@real-router/core/api";
import { act, render, screen } from "@testing-library/react";
import { StrictMode, useEffect } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { RouterProvider } from "@real-router/react";

import type { Router, State } from "@real-router/core";
import type { ReactNode } from "react";

/**
 * The announcer leaves out the page load: the first page after it was made over
 * a router that shows none, while the start that opens it has not failed. The
 * canonical mount order is `await router.start()`, then render; the CONTROL
 * mounts the provider before `start()`. A `start()` after `stop()` changes the
 * page with no load, and is announced. So is the page that follows a failed
 * start, unless another `start()` opens it (#3364).
 */

const ROUTES = [
  { name: "home", path: "/" },
  { name: "about", path: "/about" },
  { name: "contact", path: "/contact" },
];

function announced(): string | null | undefined {
  return document.querySelector("[data-real-router-announcer]")?.textContent;
}

function mount(router: Router): ReturnType<typeof render> {
  return render(
    <RouterProvider router={router} announceNavigation>
      <div />
    </RouterProvider>,
  );
}

/** Past the Safari-ready window. */
function ready(): void {
  act(() => {
    vi.advanceTimersByTime(100);
  });
}

describe("RouterProvider announceNavigation — the initial page load is the start() commit", () => {
  let router: Router;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
      cb(0);

      return 0;
    });
    router = createRouter(ROUTES);
  });

  afterEach(() => {
    router.stop();
    document.title = "";
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("a provider mounted after start() announces the first navigation it sees", async () => {
    await router.start("/");
    mount(router);
    ready();
    document.title = "About";
    await act(async () => {
      await router.navigate("about");
    });

    expect(announced()).toBe("Navigated to About");
  });

  it("CONTROL — a provider mounted before start() leaves out the start() commit and announces the next", async () => {
    mount(router);
    ready();
    document.title = "Home";
    await act(async () => {
      await router.start("/");
    });

    const atStart = announced();

    document.title = "About";
    await act(async () => {
      await router.navigate("about");
    });

    expect({ atStart, next: announced() }).toStrictEqual({
      atStart: "",
      next: "Navigated to About",
    });
  });

  const mountLater = (): void => undefined;

  it.each([
    ["after", mountLater, mount],
    ["before", mount, mountLater],
  ] as const)(
    "a provider mounted %s start() announces the start() of a restart",
    async (_, beforeStart, afterStart) => {
      beforeStart(router);

      await act(async () => {
        await router.start("/");
      });

      afterStart(router);

      ready();
      document.title = "About";
      await act(async () => {
        await router.navigate("about");
      });
      router.stop();
      document.title = "Contact";
      await act(async () => {
        await router.start("/contact");
      });

      expect(announced()).toBe("Navigated to Contact");
    },
  );

  it("a provider mounted after start() announces the start() of a restart that follows at once", async () => {
    await router.start("/");
    mount(router);
    ready();
    router.stop();
    document.title = "Contact";
    await act(async () => {
      await router.start("/contact");
    });

    expect(announced()).toBe("Navigated to Contact");
  });

  it("CONTROL — a component that starts the router, and stops it as it goes, loads the page twice under StrictMode", () => {
    function App(): ReactNode {
      useEffect(() => {
        void router.start("/");

        return () => {
          router.stop();
        };
      }, []);

      return (
        <RouterProvider router={router} announceNavigation>
          <div />
        </RouterProvider>
      );
    }

    render(
      <StrictMode>
        <App />
      </StrictMode>,
    );
    ready();

    expect([router.getState()?.name, announced()]).toStrictEqual(["home", ""]);
  });

  it("CONTROL — an unmounted provider leaves the router no listener", () => {
    const LIMIT = 5;

    router = createRouter(ROUTES, { limits: { maxListeners: LIMIT } });

    const remount = (): void => {
      for (let round = 0; round <= LIMIT; round++) {
        mount(router).unmount();
      }
    };

    expect(remount).not.toThrow();
  });
});

describe("RouterProvider announceNavigation — a first page that did not open (#3364)", () => {
  type Moment = "before start()" | "right after the start() call" | "later";

  const MOMENTS: Moment[] = [
    "before start()",
    "right after the start() call",
    "later",
  ];
  const WHILE_IT_RUNS = MOMENTS.slice(0, 2);

  let router: Router;
  let answered: Promise<boolean>;
  let answer: (isAllowed: boolean) => void;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
      cb(0);

      return 0;
    });

    answered = new Promise<boolean>((resolve) => {
      answer = resolve;
    });

    router = createRouter(
      [
        ...ROUTES,
        { name: "members", path: "/members" },
        { name: "vault", path: "/vault" },
      ],
      { allowNotFound: false, defaultRoute: "about" },
    );
    getLifecycleApi(router).addActivateGuard("members", () => () => answered);
    getLifecycleApi(router).addActivateGuard("vault", () => async () => {
      await answered;

      throw new RouterError(errorCodes.TRANSITION_CANCELLED);
    });
  });

  afterEach(() => {
    router.stop();
    document.title = "";
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  /** Calls `start()`; mounts the provider ahead of the call or right after it. */
  function start(address: string, moment: Moment): Promise<State> {
    if (moment === "before start()") {
      mount(router);
    }

    const started = router.start(address);

    if (moment === "right after the start() call") {
      mount(router);
    }

    return started;
  }

  /** A `start()` that shows no page, over, and a provider mounted at `moment`. */
  async function startRefused(address: string, moment: Moment): Promise<void> {
    const started = start(address, moment);

    await act(async () => {
      answer(false);
      await started.catch(() => undefined);
    });

    if (moment === "later") {
      mount(router);
    }

    ready();
  }

  /** The page the router shows, what was said of it, and what is said of the next. */
  async function told(): Promise<unknown[]> {
    const shown = [router.getState()?.name, announced()];

    await act(async () => {
      await router.navigate("contact");
    });

    return [...shown, announced()];
  }

  describe.each([
    ["a guard refuses", "/members"],
    ["no route matches", "/nowhere"],
    ["a guard cancels quietly", "/vault"],
  ])("the first page %s", (_, address) => {
    it.each(MOMENTS)(
      "announces the page a link opens — the provider mounted %s",
      async (moment) => {
        await startRefused(address, moment);
        await act(async () => {
          await router.navigate("about");
        });

        expect(announced()).toBe("Navigated to about");
      },
    );

    it.each(MOMENTS)(
      "announces the not-found page the app shows — the provider mounted %s",
      async (moment) => {
        await startRefused(address, moment);
        document.title = "Not found";
        act(() => {
          router.navigateToNotFound(address);
        });

        expect(announced()).toBe("Navigated to Not found");
      },
    );

    it.each(WHILE_IT_RUNS)(
      "announces the page the app opens as start() rejects — the provider mounted %s",
      async (moment) => {
        const opened = start(address, moment).catch(() =>
          router.navigate("about"),
        );

        ready();
        await act(async () => {
          answer(false);
          await opened;
        });

        expect(announced()).toBe("Navigated to about");
      },
    );

    it.each(WHILE_IT_RUNS)(
      "announces the page a start interceptor opens in its place — the provider mounted %s",
      async (moment) => {
        getPluginApi(router).addInterceptor("start", (next, path) =>
          next(path).catch(() => next("/about")),
        );

        const started = start(address, moment);

        ready();
        await act(async () => {
          answer(false);
          await started;
        });

        expect([router.getState()?.name, announced()]).toStrictEqual([
          "about",
          "Navigated to about",
        ]);
      },
    );

    it.each(MOMENTS)(
      "CONTROL — says nothing of the page a second start() opens — the provider mounted %s",
      async (moment) => {
        await startRefused(address, moment);
        await act(async () => {
          await router.start("/about");
        });

        await expect(told()).resolves.toStrictEqual([
          "about",
          "",
          "Navigated to contact",
        ]);
      },
    );
  });

  it.each(WHILE_IT_RUNS)(
    "announces the default page a plugin of the app opens as the start fails — the provider mounted %s",
    async (moment) => {
      router.usePlugin(() => ({
        onTransitionError: () => {
          queueMicrotask(() => {
            void router.navigateToDefault({ replace: true });
          });
        },
      }));
      await startRefused("/nowhere", moment);

      expect([router.getState()?.name, announced()]).toStrictEqual([
        "about",
        "Navigated to about",
      ]);
    },
  );

  it("announces the page that waits for its guard as the provider is mounted over another", async () => {
    await router.start("/");

    const opened = router.navigate("members");

    mount(router);
    ready();
    await act(async () => {
      answer(true);
      await opened;
    });

    expect(announced()).toBe("Navigated to members");
  });

  it("announces the page of a second link, clicked while the guard of the first one waits", async () => {
    const lifecycle = getLifecycleApi(router);

    lifecycle.addActivateGuard("about", () => () => Promise.resolve(true));
    lifecycle.addActivateGuard(
      "contact",
      () => () => new Promise<boolean>(() => undefined),
    );
    await startRefused("/nowhere", "later");
    await act(async () => {
      const first = router.navigate("contact").catch(() => undefined);

      await router.navigate("about");
      await first;
    });

    expect(announced()).toBe("Navigated to about");
  });

  it("announces the start() of a restart after the page a link has opened", async () => {
    await startRefused("/nowhere", "before start()");
    await act(async () => {
      await router.navigate("about");
      router.stop();
      await router.start("/contact");
    });

    expect(announced()).toBe("Navigated to contact");
  });

  it("announces the page of a start() after a restart that showed none", async () => {
    mount(router);
    ready();
    await act(async () => {
      await router.start("/");
      router.stop();
      await router.start("/nowhere").catch(() => undefined);
      await router.start("/about");
    });

    expect(announced()).toBe("Navigated to about");
  });

  it("moves the focus to the heading of the page a link opens", async () => {
    await router.start("/nowhere").catch(() => undefined);
    render(
      <RouterProvider router={router} announceNavigation>
        <h1>About</h1>
      </RouterProvider>,
    );
    ready();
    await act(async () => {
      await router.navigate("about");
    });
    // The heading was there before the page: it is taken for its own half a second later.
    act(() => {
      vi.advanceTimersByTime(500);
    });

    expect(screen.getByRole("heading")).toHaveFocus();
  });

  describe.each(WHILE_IT_RUNS)(
    "CONTROL — says nothing of the page start() ends with — the provider mounted %s",
    (moment) => {
      /** What is told once the start has ended with its page. */
      async function settle(started: Promise<State>): Promise<unknown[]> {
        ready();
        await act(async () => {
          answer(true);
          await started;
        });

        return told();
      }

      it.each([
        ["at once", () => true],
        ["as its own guard answers", () => Promise.resolve(true)],
      ])(
        "a guard sends the visitor to a page that opens %s",
        async (_, guard) => {
          const lifecycle = getLifecycleApi(router);

          lifecycle.addActivateGuard("about", () => guard);
          lifecycle.addActivateGuard("members", (own) => async () => {
            await answered;
            void own.navigate("about");

            return false;
          });

          await expect(
            settle(start("/members", moment)),
          ).resolves.toStrictEqual(["about", "", "Navigated to contact"]);
        },
      );

      it("another navigation fails while its guard waits", async () => {
        const started = start("/members", moment);

        await router.navigate("nowhere").catch(() => undefined);

        await expect(settle(started)).resolves.toStrictEqual([
          "members",
          "",
          "Navigated to contact",
        ]);
      });

      it("a start interceptor loads the routes of the address first", async () => {
        getPluginApi(router).addInterceptor("start", async (next, path) => {
          await answered;
          getRoutesApi(router).add({ name: "feature", path: "/feature" });

          return next(path);
        });

        await expect(settle(start("/feature", moment))).resolves.toStrictEqual([
          "feature",
          "",
          "Navigated to contact",
        ]);
      });
    },
  );
});
