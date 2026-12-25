import { render } from "@testing-library/svelte";
import { flushSync } from "svelte";
import { describe, beforeEach, afterEach, it, expect, vi } from "vitest";

import { createTestRouterWithADefaultRouter } from "../helpers";
import RouterProviderAnnounceTest from "../helpers/RouterProviderAnnounceTest.svelte";
import RouterProviderReplacedOptions from "../helpers/RouterProviderReplacedOptions.svelte";

import type { Router, State } from "@real-router/core";

const ANNOUNCER_SEL = "[data-real-router-announcer]";

describe("RouterProvider — announceNavigation", () => {
  let router: Router;

  beforeEach(async () => {
    vi.useFakeTimers();
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
      cb(0);

      return 0;
    });
    router = createTestRouterWithADefaultRouter();
    await router.start("/");
  });

  afterEach(() => {
    router.stop();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    document.querySelector(ANNOUNCER_SEL)?.remove();
  });

  it("no announceNavigation prop — no announcer element in DOM but children render", () => {
    const { container } = render(RouterProviderAnnounceTest, {
      props: { router },
    });

    flushSync();

    expect(document.querySelector(ANNOUNCER_SEL)).toBeNull();
    // Sanity check: children rendered, so the absence of announcer is not because
    // RouterProvider itself failed to render.
    expect(container.querySelector("[data-testid='child']")).not.toBeNull();
  });

  it("announceNavigation=true — element appears and text changes after each navigation", async () => {
    render(RouterProviderAnnounceTest, {
      props: { router, announceNavigation: true },
    });
    flushSync();

    expect(document.querySelector(ANNOUNCER_SEL)).not.toBeNull();

    vi.advanceTimersByTime(100);

    // The router starts before the provider mounts, so this first navigation
    // after mount is announced too; the assertions read the next one.
    await router.navigate("about");
    flushSync();

    await router.navigate("home");
    flushSync();
    const textAfterHome = document.querySelector(ANNOUNCER_SEL)?.textContent;

    // The announcer must include a "Navigated to" prefix and the target route
    // name — asserting just the prefix makes the test pass on *any* non-empty
    // announcement, so we pin both pieces.
    expect(textAfterHome).toContain("Navigated to");
    expect(textAfterHome).toContain("home");

    await router.navigate("about");
    flushSync();
    const textAfterAbout = document.querySelector(ANNOUNCER_SEL)?.textContent;

    expect(textAfterAbout).toContain("Navigated to");
    expect(textAfterAbout).toContain("about");
    // Catches the case where the announcer stopped updating after the first nav.
    expect(textAfterAbout).not.toBe(textAfterHome);
  });

  it("announcer has aria-live='assertive' and aria-atomic='true'", () => {
    render(RouterProviderAnnounceTest, {
      props: { router, announceNavigation: true },
    });
    flushSync();

    const announcer = document.querySelector(ANNOUNCER_SEL);

    expect(announcer).not.toBeNull();
    expect(announcer?.getAttribute("aria-live")).toBe("assertive");
    expect(announcer?.getAttribute("aria-atomic")).toBe("true");
  });

  it("cleanup on unmount — announcer element removed from DOM", () => {
    const { unmount } = render(RouterProviderAnnounceTest, {
      props: { router, announceNavigation: true },
    });

    flushSync();

    expect(document.querySelector(ANNOUNCER_SEL)).not.toBeNull();

    unmount();

    expect(document.querySelector(ANNOUNCER_SEL)).toBeNull();
  });

  // ── announceNavigation options (getAnnouncementText / prefix) ─────────────
  // Exercise the RouterProvider `announceNavigation` prop wiring through the
  // PUBLIC contract now that the Svelte adapter forwards RouteAnnouncerOptions.
  // Each case navigates twice and asserts on the second route ("home"), the
  // one announced last.

  it("uses a custom getAnnouncementText", async () => {
    render(RouterProviderAnnounceTest, {
      props: {
        router,
        announceNavigation: {
          getAnnouncementText: (route: State) => `You are on ${route.name}`,
        },
      },
    });
    flushSync();

    vi.advanceTimersByTime(100);

    await router.navigate("about");
    flushSync();
    await router.navigate("home");
    flushSync();

    expect(document.querySelector(ANNOUNCER_SEL)?.textContent).toBe(
      "You are on home",
    );
  });

  it("announces once the option is turned on, and is gone once it is turned off", async () => {
    const { component } = render(RouterProviderReplacedOptions, {
      props: {
        router,
        options: (step: number) => ({ announceNavigation: step === 1 }),
      },
    });

    flushSync();

    expect(document.querySelector(ANNOUNCER_SEL)).toBeNull();

    component.next();
    flushSync();
    vi.advanceTimersByTime(100);
    await router.navigate("about");

    expect(document.querySelector(ANNOUNCER_SEL)?.textContent).toBe(
      "Navigated to about",
    );

    component.next();
    flushSync();

    expect(document.querySelector(ANNOUNCER_SEL)).toBeNull();
  });

  it("falls back to default resolution when getAnnouncementText returns empty", async () => {
    render(RouterProviderAnnounceTest, {
      props: { router, announceNavigation: { getAnnouncementText: () => "" } },
    });
    flushSync();

    vi.advanceTimersByTime(100);

    await router.navigate("about");
    flushSync();
    await router.navigate("home");
    flushSync();

    expect(document.querySelector(ANNOUNCER_SEL)?.textContent).toBe(
      "Navigated to home",
    );
  });

  it("uses a custom prefix", async () => {
    render(RouterProviderAnnounceTest, {
      props: { router, announceNavigation: { prefix: "Page: " } },
    });
    flushSync();

    vi.advanceTimersByTime(100);

    await router.navigate("about");
    flushSync();
    await router.navigate("home");
    flushSync();

    expect(document.querySelector(ANNOUNCER_SEL)?.textContent).toBe(
      "Page: home",
    );
  });

  it("swallows a throwing getAnnouncementText and falls back (via the prop)", async () => {
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    render(RouterProviderAnnounceTest, {
      props: {
        router,
        announceNavigation: {
          getAnnouncementText: () => {
            throw new Error("boom");
          },
        },
      },
    });
    flushSync();

    vi.advanceTimersByTime(100);

    await router.navigate("about");
    flushSync();
    await router.navigate("home");
    flushSync();

    expect(errSpy).toHaveBeenCalledWith(
      expect.stringContaining("getAnnouncementText threw"),
      expect.any(Error),
    );
    expect(document.querySelector(ANNOUNCER_SEL)?.textContent).toBe(
      "Navigated to home",
    );

    errSpy.mockRestore();
  });

  // ── announceNavigation that the app replaces (#3335) ──────────────────────

  it.each([
    [
      "another function",
      { getAnnouncementText: (route: State) => `Now on ${route.name}` },
      { getAnnouncementText: (route: State) => `Jetzt auf ${route.name}` },
    ],
    ["another prefix", { prefix: "Now on " }, { prefix: "Jetzt auf " }],
  ])(
    "announces in the language the app was switched to — %s",
    async (_, first, last) => {
      const frames: FrameRequestCallback[] = [];

      vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) =>
        frames.push(cb),
      );

      const { component } = render(RouterProviderReplacedOptions, {
        props: {
          router,
          options: (step) => ({
            announceNavigation: step === 0 ? first : last,
          }),
        },
      });

      flushSync();
      vi.advanceTimersByTime(100);

      // The announcement waits for its two frames when the language changes.
      await router.navigate("about");
      component.next();
      flushSync();

      while (frames.length > 0) {
        frames.shift()?.(0);
      }

      expect(document.querySelector(ANNOUNCER_SEL)?.textContent).toBe(
        "Jetzt auf about",
      );
    },
  );

  it("announces with the default text once an option can answer no more", async () => {
    const reported = vi.spyOn(console, "error").mockReturnValue();
    let isSignedIn = true;
    const announceNavigation = {
      get prefix(): string {
        if (!isSignedIn) {
          throw new TypeError("nobody is signed in");
        }

        return "Ann: ";
      },
    };

    render(RouterProviderReplacedOptions, {
      props: { router, options: () => ({ announceNavigation }) },
    });
    flushSync();
    vi.advanceTimersByTime(100);

    isSignedIn = false;
    await router.navigate("about");

    expect(document.querySelector(ANNOUNCER_SEL)?.textContent).toBe(
      "Navigated to about",
    );
    expect(reported).toHaveBeenCalledWith(
      expect.stringContaining("announceNavigation threw"),
      expect.any(TypeError),
    );
  });
});
