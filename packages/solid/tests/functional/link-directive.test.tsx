import { getLifecycleApi } from "@real-router/core/api";
import { createActiveRouteSource } from "@real-router/sources";
import { render, screen } from "@solidjs/testing-library";
import { fireEvent } from "@testing-library/dom";
import { userEvent } from "@testing-library/user-event";
import { createEffect, createSignal, Show } from "solid-js";
import { Dynamic, Portal } from "solid-js/web";
import {
  describe,
  beforeEach,
  afterEach,
  it,
  expect,
  onTestFinished,
  vi,
} from "vitest";

import { Link, RouterProvider, link } from "@real-router/solid";

import { createTestRouterWithADefaultRouter } from "../helpers";

import type { Router } from "@real-router/core";
import type { LinkDirectiveOptions } from "@real-router/solid";
import type { JSX } from "solid-js";
import type { Mock } from "vitest";

describe("link directive", () => {
  let router: Router;
  const user = userEvent.setup();

  const wrapper = (props: { children: JSX.Element }) => (
    <RouterProvider router={router}>{props.children}</RouterProvider>
  );

  beforeEach(async () => {
    router = createTestRouterWithADefaultRouter();
    await router.start("/");
  });

  afterEach(() => {
    router.stop();
  });

  describe("href attribute", () => {
    it("should set href on <a> elements", () => {
      render(
        () => (
          <a use:link={{ routeName: "one-more-test" }} data-testid="link">
            Test
          </a>
        ),
        { wrapper },
      );

      expect(screen.getByTestId("link")).toHaveAttribute("href", "/test");
    });

    it("should set href with route params", () => {
      render(
        () => (
          <a
            use:link={{
              routeName: "items.item",
              routeParams: { id: "123" },
            }}
            data-testid="link"
          >
            Test
          </a>
        ),
        { wrapper },
      );

      expect(screen.getByTestId("link")).toHaveAttribute("href", "/items/123");
    });

    it("should not set href and log error for invalid routeName", () => {
      const consoleError = vi
        .spyOn(console, "error")
        .mockImplementation(() => {});

      render(
        () => (
          <a use:link={{ routeName: "@@nonexistent-route" }} data-testid="link">
            Test
          </a>
        ),
        { wrapper },
      );

      expect(screen.getByTestId("link")).not.toHaveAttribute("href");
      // audit-2026-05-17 §1 MEDIUM #11 — pin exact "is not defined" wording
      // and lock single emission; a regression that double-logs or changes
      // the message shape (e.g. "invalid route" vs "not defined") would slip
      // past the previous loose `containing` matcher.
      expect(consoleError).toHaveBeenCalledTimes(1);
      expect(consoleError).toHaveBeenCalledWith(
        expect.stringMatching(
          /^\[real-router\] Route "@@nonexistent-route" is not defined\./,
        ),
      );

      consoleError.mockRestore();
    });
  });

  describe("a11y attributes", () => {
    it("should add role and tabindex to non-focusable elements", () => {
      render(
        () => (
          <div use:link={{ routeName: "one-more-test" }} data-testid="link">
            Test
          </div>
        ),
        { wrapper },
      );

      const element = screen.getByTestId("link");

      expect(element).toHaveAttribute("role", "link");
      expect(element).toHaveAttribute("tabindex", "0");
    });

    it("should not override existing role attribute", () => {
      render(
        () => (
          <div
            use:link={{ routeName: "one-more-test" }}
            role="button"
            data-testid="link"
          >
            Test
          </div>
        ),
        { wrapper },
      );

      expect(screen.getByTestId("link")).toHaveAttribute("role", "button");
    });

    it("should not override existing tabindex attribute", () => {
      render(
        () => (
          <div
            use:link={{ routeName: "one-more-test" }}
            tabindex={-1}
            data-testid="link"
          >
            Test
          </div>
        ),
        { wrapper },
      );

      expect(screen.getByTestId("link")).toHaveAttribute("tabindex", "-1");
    });

    it("should not add a11y attributes to <a> elements", () => {
      render(
        () => (
          <a use:link={{ routeName: "one-more-test" }} data-testid="link">
            Test
          </a>
        ),
        { wrapper },
      );

      const element = screen.getByTestId("link");

      expect(element).not.toHaveAttribute("role");
    });

    it("should not add a11y attributes to <button> elements", () => {
      render(
        () => (
          <button use:link={{ routeName: "one-more-test" }} data-testid="link">
            Test
          </button>
        ),
        { wrapper },
      );

      const element = screen.getByTestId("link");

      expect(element).not.toHaveAttribute("role");
    });

    // §5.5 anti-pattern lock: `applyLinkA11y` only short-circuits on
    // `HTMLAnchorElement` and `HTMLButtonElement`. Anything else — including
    // `<input>`, `<select>`, `<textarea>`, `<label>` — gets `role="link"` and
    // `tabindex="0"` slapped on, which is semantically WRONG for form
    // controls but a documented consequence of the helper's narrow skip-list.
    //
    // These tests lock the current behavior so an accidental "fix" that
    // adds role/tabindex skipping for form controls (or, worse, removes
    // them from the skip list) doesn't slip through silently. The fix path,
    // if anyone needs it, is to widen `applyLinkA11y`'s short-circuit to
    // cover form controls — but no realistic use case has surfaced yet.
    it("§5.5 anti-pattern — <input> gets role=link + tabindex (documented gotcha)", () => {
      render(
        () => (
          <input use:link={{ routeName: "one-more-test" }} data-testid="link" />
        ),
        { wrapper },
      );

      const element = screen.getByTestId("link");

      // The helper does NOT short-circuit on <input>: role/tabindex are set.
      expect(element).toHaveAttribute("role", "link");
      expect(element).toHaveAttribute("tabindex", "0");
    });

    it("§5.5 anti-pattern — <textarea> gets role=link + tabindex (documented gotcha)", () => {
      render(
        () => (
          <textarea
            use:link={{ routeName: "one-more-test" }}
            data-testid="link"
          />
        ),
        { wrapper },
      );

      const element = screen.getByTestId("link");

      expect(element).toHaveAttribute("role", "link");
      expect(element).toHaveAttribute("tabindex", "0");
    });
  });

  describe("click handler", () => {
    it("swallows a navigation the router rejects", async () => {
      // The guard, not a spy on navigate, shows the navigation was tried: a spy
      // subscribes to the promise navigate returns and would handle its
      // rejection itself.
      const guard = vi.fn(() => false);

      getLifecycleApi(router).addActivateGuard("one-more-test", () => guard);
      const unhandled = vi.fn();

      process.on("unhandledRejection", unhandled);

      try {
        render(
          () => (
            <a use:link={{ routeName: "one-more-test" }} data-testid="link">
              Test
            </a>
          ),
          { wrapper },
        );

        await user.click(screen.getByTestId("link"));
        await new Promise((resolve) => setTimeout(resolve, 0));

        expect(guard).toHaveBeenCalledTimes(1);
        expect(router.getState()?.name).toBe("test");
        expect(unhandled).not.toHaveBeenCalled();
      } finally {
        process.off("unhandledRejection", unhandled);
      }
    });

    it("should navigate on left click", async () => {
      render(
        () => (
          <a use:link={{ routeName: "one-more-test" }} data-testid="link">
            Test
          </a>
        ),
        { wrapper },
      );

      expect(router.getState()?.name).not.toBe("one-more-test");

      await user.click(screen.getByTestId("link"));

      expect(router.getState()?.name).toBe("one-more-test");
    });

    it("should navigate with route params", async () => {
      render(
        () => (
          <a
            use:link={{
              routeName: "items.item",
              routeParams: { id: "456" },
            }}
            data-testid="link"
          >
            Test
          </a>
        ),
        { wrapper },
      );

      await user.click(screen.getByTestId("link"));

      expect(router.getState()?.name).toStrictEqual("items.item");
      expect(router.getState()?.params).toStrictEqual({ id: "456" });
    });

    it("should not navigate on right click", () => {
      vi.spyOn(router, "navigate");

      render(
        () => (
          <a use:link={{ routeName: "one-more-test" }} data-testid="link">
            Test
          </a>
        ),
        { wrapper },
      );

      fireEvent.click(screen.getByTestId("link"), { button: 1 });

      expect(router.navigate).not.toHaveBeenCalled();
    });

    it("should not navigate with modifier keys", () => {
      vi.spyOn(router, "navigate");

      render(
        () => (
          <a use:link={{ routeName: "one-more-test" }} data-testid="link">
            Test
          </a>
        ),
        { wrapper },
      );

      fireEvent.click(screen.getByTestId("link"), { ctrlKey: true });

      expect(router.navigate).not.toHaveBeenCalled();
    });

    it("should prevent default on <a> elements", async () => {
      const preventDefaultSpy = vi.spyOn(Event.prototype, "preventDefault");

      render(
        () => (
          <a use:link={{ routeName: "one-more-test" }} data-testid="link">
            Test
          </a>
        ),
        { wrapper },
      );

      await user.click(screen.getByTestId("link"));

      // audit-2026-05-17 §1 MEDIUM #12 — strict call count. A single click
      // on `<a>` should fire preventDefault exactly once; a regression
      // that double-attaches the click handler would inflate this past 1
      // without changing observable nav behaviour.
      expect(preventDefaultSpy).toHaveBeenCalledTimes(1);

      preventDefaultSpy.mockRestore();
    });

    it("should not prevent default on non-<a> elements", async () => {
      const preventDefaultSpy = vi.spyOn(Event.prototype, "preventDefault");

      render(
        () => (
          <div use:link={{ routeName: "one-more-test" }} data-testid="link">
            Test
          </div>
        ),
        { wrapper },
      );

      await user.click(screen.getByTestId("link"));

      expect(preventDefaultSpy).not.toHaveBeenCalled();

      preventDefaultSpy.mockRestore();
    });

    it('should not intercept clicks on <a target="_blank"> (browser handles new tab natively) — #P0.6 audit', async () => {
      const preventDefaultSpy = vi.spyOn(Event.prototype, "preventDefault");
      const navigateSpy = vi.spyOn(router, "navigate");

      render(
        () => (
          <a
            use:link={{ routeName: "one-more-test" }}
            target="_blank"
            data-testid="link"
          >
            Test
          </a>
        ),
        { wrapper },
      );

      await user.click(screen.getByTestId("link"));

      // Browser must be allowed to open the new tab natively. The
      // directive must neither swallow the click via preventDefault nor
      // perform a programmatic router navigation (which would silently
      // keep the user on the current page in the current tab).
      expect(preventDefaultSpy).not.toHaveBeenCalled();
      expect(navigateSpy).not.toHaveBeenCalled();

      preventDefaultSpy.mockRestore();
    });

    it.each(["_BLANK", "_top", "_parent", "_unfencedTop", "myframe"])(
      "leaves the click to the browser when the anchor targets %s (#1834)",
      (target) => {
        const navigateSpy = vi.spyOn(router, "navigate");

        render(
          () => (
            <a
              use:link={{ routeName: "one-more-test" }}
              target={target}
              data-testid="link"
            >
              Test
            </a>
          ),
          { wrapper },
        );

        const evt = new MouseEvent("click", {
          bubbles: true,
          cancelable: true,
          button: 0,
        });

        fireEvent(screen.getByTestId("link"), evt);

        expect(evt.defaultPrevented).toBe(false);
        expect(navigateSpy).not.toHaveBeenCalled();
      },
    );

    // Control — a NON-anchor carrying the same attribute keeps navigating:
    // `target` is anchor-specific HTML the browser will not act on elsewhere,
    // so deferring there would leave the click unhandled by anyone.
    it('navigates in-app on a <div use:link target="_blank"> (#1834)', () => {
      const navigateSpy = vi.spyOn(router, "navigate");

      render(
        () => (
          <div use:link={{ routeName: "one-more-test" }} data-testid="link">
            Test
          </div>
        ),
        { wrapper },
      );

      const element = screen.getByTestId("link");

      // `target` is not a valid JSX attribute on a <div>; the runtime check
      // reads the DOM, so set it there.
      element.setAttribute("target", "_blank");

      const evt = new MouseEvent("click", {
        bubbles: true,
        cancelable: true,
        button: 0,
      });

      fireEvent(element, evt);

      expect(navigateSpy).toHaveBeenCalledTimes(1);
    });

    // Same cell for the other non-anchor the sibling suites pin. Written out
    // rather than driven from a table because Solid compiles `use:` only on
    // native elements, so the tag cannot come from a variable.
    it("writes href onto an anchor from ANOTHER realm (#1834)", () => {
      // `instanceof HTMLAnchorElement` resolves the constructor in the realm
      // this module loaded in, so an anchor built by an iframe's document fails
      // it — and the href write is gated on that answer. Measured before the
      // fix: `getAttribute("href")` was `null` here and `/test` on a same-realm
      // anchor.
      const frame = document.createElement("iframe");

      document.body.append(frame);

      const foreign = frame.contentDocument!.createElement("a");

      document.body.append(foreign);

      const applyTo = link;

      render(
        () => {
          applyTo(foreign, () => ({
            routeName: "one-more-test",
          }));

          return null;
        },
        { wrapper },
      );

      // The control: the realm really is foreign, so the cell is not measuring
      // a same-realm anchor by accident.
      expect(foreign).not.toBeInstanceOf(HTMLAnchorElement);
      expect(foreign.getAttribute("href")).toBe("/test");

      frame.remove();
    });

    it('navigates in-app on a <button use:link target="_blank"> (#1834)', () => {
      const navigateSpy = vi.spyOn(router, "navigate");

      render(
        () => (
          <button use:link={{ routeName: "one-more-test" }} data-testid="link">
            Test
          </button>
        ),
        { wrapper },
      );

      const element = screen.getByTestId("link");

      element.setAttribute("target", "_blank");

      const evt = new MouseEvent("click", {
        bubbles: true,
        cancelable: true,
        button: 0,
      });

      fireEvent(element, evt);

      expect(navigateSpy).toHaveBeenCalledTimes(1);
    });

    // Control — an anchor naming the CURRENT browsing context still navigates
    // in-app, so the cells above measure the target and not a directive that
    // stopped navigating altogether.
    it.each([undefined, "", "_self"])(
      "navigates in-app when the anchor targets %s (#1834)",
      (target) => {
        const navigateSpy = vi.spyOn(router, "navigate");

        render(
          () => (
            <a
              use:link={{ routeName: "one-more-test" }}
              target={target}
              data-testid="link"
            >
              Test
            </a>
          ),
          { wrapper },
        );

        const evt = new MouseEvent("click", {
          bubbles: true,
          cancelable: true,
          button: 0,
        });

        fireEvent(screen.getByTestId("link"), evt);

        expect(evt.defaultPrevented).toBe(true);
        expect(navigateSpy).toHaveBeenCalledTimes(1);
      },
    );

    it("should respect upstream preventDefault — does NOT navigate when an earlier listener cancelled the event (Mini-sprint E.2)", async () => {
      // The directive attaches its click listener via addEventListener,
      // so consumer-registered listeners on the SAME element fire in
      // registration order. If the consumer's listener calls
      // preventDefault to opt out of navigation, the directive must
      // honour that — symmetric with <Link>'s onClick + defaultPrevented
      // check.
      const navigateSpy = vi.spyOn(router, "navigate");

      let element: HTMLAnchorElement | null = null;

      render(
        () => (
          <a
            ref={(element_) => {
              element = element_;
            }}
            use:link={{ routeName: "one-more-test" }}
            data-testid="link"
          >
            Test
          </a>
        ),
        { wrapper },
      );

      // Register a listener BEFORE the directive's listener would
      // process the event. In Solid, the directive's addEventListener
      // fires after the JSX render commit; calling addEventListener
      // here registers AFTER it in DOM order... so we use the JSX
      // `onClick` prop, which uses addEventListener internally and is
      // registered before the directive's call.
      // BUT — actually the directive runs use:link during render,
      // attaching the listener immediately. Solid JSX onClick props
      // are attached via addEventListener too, in JSX-attribute
      // evaluation order. To deterministically register a listener
      // BEFORE the directive's, we add it manually to the captured
      // ref via `useCapture: true` (capture phase fires first).
      const earlyListener = vi.fn((event: Event) => {
        event.preventDefault();
      });

      element!.addEventListener("click", earlyListener, { capture: true });

      await user.click(screen.getByTestId("link"));

      expect(earlyListener).toHaveBeenCalledTimes(1);
      // Navigation suppressed — directive saw defaultPrevented=true
      // and returned early.
      expect(navigateSpy).not.toHaveBeenCalled();
    });
  });

  // Solid calls the `onClick` handlers of a page at `document`: a handler of an
  // element inside the link, of the link itself and of one around it.
  describe("a click that the link shares with the page (#3328)", () => {
    const about = { routeName: "about" };
    const home = { routeName: "home" };

    /** The names of the routes that a click on the element with this id opens. */
    function clickOn(id: string): { opened: string[]; event: MouseEvent } {
      const navigate = vi.spyOn(router, "navigate");
      const event = new MouseEvent("click", {
        bubbles: true,
        cancelable: true,
      });

      screen.getByTestId(id).dispatchEvent(event);

      return { opened: navigate.mock.calls.map(([name]) => name), event };
    }

    const callOff = (event: Event): void => {
      event.preventDefault();
    };
    const stop = (event: Event): void => {
      event.stopPropagation();
    };
    const callOffAndStop = (event: Event): void => {
      callOff(event);
      stop(event);
    };
    const pass = (): void => {};

    /**
     * Tells the browser of a listener's throw that the page has dealt with it.
     * Returns what hears the throws.
     */
    function expectThrow(): Mock<(event: Event) => void> {
      const settle = vi.fn((event: Event): void => {
        event.preventDefault();
      });

      globalThis.addEventListener("error", settle);
      onTestFinished(() => {
        globalThis.removeEventListener("error", settle);
      });

      return settle;
    }

    it.each([
      { where: "inside", how: "calls off", onClick: callOff, to: [] },
      { where: "own", how: "calls off", onClick: callOff, to: [] },
      { where: "around", how: "calls off", onClick: callOff, to: ["about"] },
      { where: "inside", how: "stops", onClick: stop, to: [] },
      { where: "own", how: "stops", onClick: stop, to: ["about"] },
      { where: "around", how: "stops", onClick: stop, to: ["about"] },
    ])(
      "a click that a handler ($where) $how opens $to",
      ({ where, onClick, to }) => {
        const on = (element: string) => (element === where ? onClick : pass);

        render(
          () => (
            <div onClick={on("around")}>
              <div use:link={about} onClick={on("own")}>
                <button data-testid="inside" onClick={on("inside")} />
              </div>
            </div>
          ),
          { wrapper },
        );

        expect(clickOn("inside").opened).toStrictEqual(to);
      },
    );

    // `on:click` listens at the element itself.
    it.each([
      { where: "inside", how: "calls off", onClick: callOff, to: [] },
      { where: "own", how: "calls off", onClick: callOff, to: [] },
      { where: "around", how: "calls off", onClick: callOff, to: ["about"] },
      { where: "inside", how: "stops", onClick: stop, to: [] },
      { where: "own", how: "stops", onClick: stop, to: ["about"] },
      { where: "around", how: "stops", onClick: stop, to: ["about"] },
    ])(
      "a click that an on:click ($where) $how opens $to",
      ({ where, onClick, to }) => {
        const on = (element: string) =>
          element === where ? onClick : undefined;

        render(
          () => (
            <div on:click={on("around")} onClick={pass}>
              <div use:link={about} on:click={on("own")}>
                <button data-testid="inside" on:click={on("inside")} />
              </div>
            </div>
          ),
          { wrapper },
        );

        expect(clickOn("inside").opened).toStrictEqual(to);
      },
    );

    // The order of the two attributes is the order of their listeners.
    it.each([
      { id: "text", how: "calls off", onClick: callOff, to: [] },
      { id: "button", how: "stops", onClick: stop, to: ["about"] },
    ])(
      "a click on a $id that an on:click before use:link $how opens $to",
      ({ id, onClick, to }) => {
        render(
          () => (
            <div on:click={onClick} use:link={about}>
              <b data-testid="text" />
              <button data-testid="button" onClick={pass} />
            </div>
          ),
          { wrapper },
        );

        expect(clickOn(id).opened).toStrictEqual(to);
      },
    );

    // The click does not get to `document`, where Solid would call the `onClick`.
    it.each([
      { how: "calls off", onClick: callOff, to: [] },
      { how: "stops", onClick: stop, to: ["about"] },
      { how: "calls off and stops", onClick: callOffAndStop, to: [] },
    ])(
      "a click that an on:click around a link with an onClick $how opens $to",
      ({ onClick, to }) => {
        render(
          () => (
            <div on:click={onClick}>
              <div>
                <div use:link={about} onClick={pass} data-testid="inside" />
              </div>
            </div>
          ),
          { wrapper },
        );

        expect(clickOn("inside").opened).toStrictEqual(to);
      },
    );

    it("a click that an on:click around stops, past an onClick between them, opens the route", () => {
      render(
        () => (
          <div on:click={stop}>
            <div onClick={pass}>
              <div use:link={about} data-testid="inside" />
            </div>
          </div>
        ),
        { wrapper },
      );

      expect(clickOn("inside").opened).toStrictEqual(["about"]);
    });

    // A menu closes itself so.
    it("a click that an on:click around stops opens the route after a click on something else on its way", () => {
      const other = document.createElement("button");

      render(
        () => (
          <div
            ref={(element) => {
              element.append(other);
            }}
            on:click={stop}
          >
            <div
              on:click={() => {
                other.click();
              }}
            >
              <div use:link={about} onClick={pass} data-testid="inside" />
            </div>
          </div>
        ),
        { wrapper },
      );

      expect(clickOn("inside").opened).toStrictEqual(["about"]);
    });

    // The browser follows the `<a href>` all the same.
    it("a click that an onClick inside an <a> stops opens the route", () => {
      render(
        () => (
          <a use:link={about}>
            <button data-testid="inside" onClick={stop} />
          </a>
        ),
        { wrapper },
      );

      const { opened, event } = clickOn("inside");

      expect(opened).toStrictEqual(["about"]);
      expect(event.defaultPrevented).toBe(true);
    });

    // `onClick={enabled() && handler}`: Solid passes over what is not a handler.
    it.each([false, null])(
      "a click on a link whose onClick is %s opens the route and goes on",
      (handler) => {
        const around = vi.fn();

        render(
          () => (
            <div onClick={around}>
              <div
                use:link={about}
                onClick={handler as unknown as undefined}
                data-testid="inside"
              />
            </div>
          ),
          { wrapper },
        );

        expect(clickOn("inside").opened).toStrictEqual(["about"]);
        expect(around).toHaveBeenCalledTimes(1);
      },
    );

    // Solid renders as the handler runs. An `on:click` inside the link does it before
    // the click comes to the link, an `onClick` after.
    it.each([
      { handler: "own onClick", to: ["about"] },
      { handler: "own on:click", to: ["about"] },
      { handler: "onClick inside", to: ["about"] },
      { handler: "on:click inside", to: [] },
    ])(
      "a click whose handler ($handler) takes the link off the page opens $to",
      ({ handler, to }) => {
        const [open, setOpen] = createSignal(true);
        const close = (name: string) => () => {
          if (name === handler) {
            setOpen(false);
          }
        };

        render(
          () => (
            <Show when={open()}>
              <div
                data-testid="link"
                onClick={close("own onClick")}
                on:click={close("own on:click")}
                use:link={about}
              >
                <button
                  data-testid="inside"
                  onClick={close("onClick inside")}
                  on:click={close("on:click inside")}
                />
              </div>
            </Show>
          ),
          { wrapper },
        );

        const { opened } = clickOn("inside");

        expect(screen.queryByTestId("link")).toBeNull();
        expect(opened).toStrictEqual(to);
      },
    );

    // The browser follows an `<a href>` off the page too: a handler has closed the
    // menu that it stands in, or a transition plays the page out.
    it("a click on an <a> opens its route whatever took it off the page before", () => {
      const [open, setOpen] = createSignal(true);

      render(
        () => (
          <Show when={open()}>
            <a use:link={about} data-testid="link">
              <button data-testid="inside" on:click={() => setOpen(false)} />
            </a>
          </Show>
        ),
        { wrapper },
      );

      const anchor = screen.getByTestId("link");
      const { opened, event } = clickOn("inside");

      expect(screen.queryByTestId("link")).toBeNull();
      expect(opened).toStrictEqual(["about"]);
      expect(event.defaultPrevented).toBe(true);

      const late = new MouseEvent("click", { cancelable: true });

      anchor.dispatchEvent(late);

      expect(router.navigate).toHaveBeenCalledTimes(2);
      expect(late.defaultPrevented).toBe(true);
    });

    it("a click whose on:click takes the link off the page opens the route where the path is of the moment", () => {
      const [open, setOpen] = createSignal(true);
      const { composedPath } = Event.prototype;

      // As in happy-dom.
      vi.spyOn(Event.prototype, "composedPath").mockImplementation(function (
        this: Event,
      ) {
        const target = this.target as Node;

        return composedPath
          .call(this)
          .filter((passed) =>
            passed instanceof Node
              ? passed.contains(target)
              : target.isConnected,
          );
      });
      render(
        () => (
          <Show when={open()}>
            <nav>
              <a
                use:link={about}
                on:click={() => setOpen(false)}
                onClick={pass}
                data-testid="inside"
              />
            </nav>
          </Show>
        ),
        { wrapper },
      );

      expect(clickOn("inside").opened).toStrictEqual(["about"]);
    });

    it("a click that an on:click of the link stops as it takes the link off the page opens the route", () => {
      const [open, setOpen] = createSignal(true);

      render(
        () => (
          <Show when={open()}>
            <div
              on:click={(event) => {
                stop(event);
                setOpen(false);
              }}
              use:link={about}
              data-testid="inside"
            />
          </Show>
        ),
        { wrapper },
      );

      const { opened } = clickOn("inside");

      expect(screen.queryByTestId("inside")).toBeNull();
      expect(opened).toStrictEqual(["about"]);
    });

    // The route of a link is read once. An application that needs another one calls
    // the directive again from an effect.
    it.each(["button", "a"])(
      "a click on a <%s> that the directive was called on again opens the last route",
      (tag) => {
        const [routeName, setRouteName] = createSignal("about");
        const navLink = (element: HTMLElement): void => {
          createEffect(() => {
            link(element, () => ({ routeName: routeName() }));
          });
        };

        render(
          () => <Dynamic component={tag} ref={navLink} data-testid="inside" />,
          { wrapper },
        );

        const listen = vi.spyOn(EventTarget.prototype, "addEventListener");

        setRouteName("home");

        expect(listen).not.toHaveBeenCalled();
        expect(clickOn("inside").opened).toStrictEqual(["home"]);
      },
    );

    // A throw ends the round that Solid makes of the handlers of a page.
    it.each([
      { where: "own", stops: false, to: ["about"] },
      { where: "own", stops: true, to: ["about"] },
      { where: "inside", stops: false, to: ["about"] },
      { where: "inside", stops: true, to: [] },
    ])(
      "a click whose handler ($where, stops it: $stops) throws opens $to",
      ({ where, stops, to }) => {
        const boom = (element: string) => (event: MouseEvent) => {
          if (element === where) {
            if (stops) {
              event.stopPropagation();
            }

            throw new Error("boom");
          }
        };

        const thrown = expectThrow();

        render(
          () => (
            <div use:link={about} onClick={boom("own")}>
              <button data-testid="inside" onClick={boom("inside")} />
            </div>
          ),
          { wrapper },
        );

        expect(clickOn("inside").opened).toStrictEqual(to);
        expect(thrown).toHaveBeenCalledTimes(1);
      },
    );

    // Before 1.9.16 Solid leaves a `currentTarget` of its own on the event: the element
    // where its round has ended.
    it("a click whose handler inside throws opens the route after an earlier Solid too", () => {
      const thrown = expectThrow();
      const endRound = (event: Event): void => {
        Object.defineProperty(event, "currentTarget", {
          value: document.documentElement,
        });
      };

      render(
        () => (
          <button use:link={about}>
            <b
              data-testid="inside"
              onClick={() => {
                throw new Error("boom");
              }}
            />
          </button>
        ),
        { wrapper },
      );
      document.addEventListener("click", endRound);
      onTestFinished(() => {
        document.removeEventListener("click", endRound);
      });

      expect(clickOn("inside").opened).toStrictEqual(["about"]);
      expect(thrown).toHaveBeenCalledTimes(1);
    });

    // In the tests of an application it can be Node's, and jsdom throws on its signal.
    it("a click opens the route under an AbortController that the DOM does not know", () => {
      const thrown = expectThrow();

      vi.stubGlobal(
        "AbortController",
        class {
          public signal = {};

          public abort = vi.fn();
        },
      );
      onTestFinished(() => {
        vi.unstubAllGlobals();
      });
      render(() => <a use:link={about} onClick={pass} data-testid="inside" />, {
        wrapper,
      });

      expect(clickOn("inside").opened).toStrictEqual(["about"]);
      expect(thrown).not.toHaveBeenCalled();
    });

    // Core throws at once for a query key among the path params.
    it("a click whose route the router refuses at once is prevented, and asks for it once", () => {
      const thrown = expectThrow();

      render(() => <a use:link={about} onClick={pass} data-testid="inside" />, {
        wrapper,
      });
      vi.spyOn(router, "navigate").mockImplementation(() => {
        throw new TypeError("refused");
      });

      const { opened, event } = clickOn("inside");

      expect(opened).toStrictEqual(["about"]);
      expect(event.defaultPrevented).toBe(true);
      expect(thrown).toHaveBeenCalledTimes(1);
    });

    it("a click on a use:link inside the link opens the inner route alone", () => {
      render(
        () => (
          <div use:link={about}>
            <button use:link={home} data-testid="inside" />
          </div>
        ),
        { wrapper },
      );

      expect(clickOn("inside").opened).toStrictEqual(["home"]);
    });

    // Where the click stops the outer link hears it first.
    it("a click on an <a use:link> with an onClick, in a link that stops it, opens the inner route alone", () => {
      render(
        () => (
          <div on:click={stop} use:link={about}>
            <a use:link={home} onClick={pass} data-testid="inside" />
          </div>
        ),
        { wrapper },
      );

      const { opened, event } = clickOn("inside");

      expect(opened).toStrictEqual(["home"]);
      expect(event.defaultPrevented).toBe(true);
    });

    // It submits the form that the button stands in.
    it("a click on a <button> opens the route and keeps its default", () => {
      render(() => <button use:link={about} data-testid="inside" />, {
        wrapper,
      });

      const { opened, event } = clickOn("inside");

      expect(opened).toStrictEqual(["about"]);
      expect(event.defaultPrevented).toBe(false);
    });

    it("a click on a <Link> inside the link opens the inner route alone", () => {
      render(
        () => (
          <div use:link={about}>
            <Link routeName="home" data-testid="inside" />
          </div>
        ),
        { wrapper },
      );

      expect(clickOn("inside").opened).toStrictEqual(["home"]);
    });

    it.each([
      { target: "_self", closes: false },
      { target: "_blank", closes: false },
      { target: "_self", closes: true },
    ])(
      "a click on a use:link inside a <Link target=$target> (its handler closes it: $closes) opens the inner route alone",
      ({ target, closes }) => {
        const [open, setOpen] = createSignal(true);

        render(
          () => (
            <Link routeName="about" target={target}>
              <Show when={open()}>
                <button
                  use:link={home}
                  onClick={() => setOpen(!closes)}
                  data-testid="inside"
                />
              </Show>
            </Link>
          ),
          { wrapper },
        );

        const { opened, event } = clickOn("inside");

        expect(opened).toStrictEqual(["home"]);
        // The browser would follow the `<a href>` around it.
        expect(event.defaultPrevented).toBe(true);
      },
    );

    it.each<{ what: string; Inside: () => JSX.Element }>([
      {
        what: "an <a href>",
        Inside: () => <a href="/home" data-testid="inside" />,
      },
      {
        what: "an <a> to a new tab that has no href",
        Inside: () => <a target="_blank" data-testid="inside" />,
      },
    ])(
      "a click on $what inside the link opens the route and keeps its default",
      ({ Inside }) => {
        render(
          () => (
            <div use:link={about}>
              <Inside />
            </div>
          ),
          { wrapper },
        );

        const { opened, event } = clickOn("inside");

        expect(opened).toStrictEqual(["about"]);
        expect(event.defaultPrevented).toBe(false);
      },
    );

    it.each<{ what: string; Inside: () => JSX.Element }>([
      {
        what: "an <a href> to a new tab",
        Inside: () => (
          <a href="/home" target="_blank">
            <b data-testid="inside" />
          </a>
        ),
      },
      {
        what: "a use:link to a new tab",
        Inside: () => (
          <a use:link={home} target="_blank">
            <b data-testid="inside" />
          </a>
        ),
      },
      {
        what: "a <Link> to a new tab",
        Inside: () => (
          <Link routeName="home" target="_blank">
            <b data-testid="inside" />
          </Link>
        ),
      },
      {
        what: "an <a href> of a drawing to a new tab",
        Inside: () => (
          <svg>
            <a href="/home" target="_blank">
              <text data-testid="inside" />
            </a>
          </svg>
        ),
      },
    ])(
      "a click on $what inside the link is left to the browser",
      ({ Inside }) => {
        render(
          () => (
            <div use:link={about}>
              <Inside />
            </div>
          ),
          { wrapper },
        );

        const { opened, event } = clickOn("inside");

        expect(opened).toStrictEqual([]);
        expect(event.defaultPrevented).toBe(false);
      },
    );

    // Solid hands an event of a portal to the elements around the `<Portal>` in
    // the component tree, which the DOM event never passes.
    it("a click in a portal that the link holds is not a click on the link", () => {
      const inPortal = vi.fn();

      render(
        () => (
          <div use:link={about}>
            <Portal>
              <button data-testid="inside" onClick={inPortal} />
            </Portal>
          </div>
        ),
        { wrapper },
      );

      expect(clickOn("inside").opened).toStrictEqual([]);
      expect(inPortal).toHaveBeenCalledTimes(1);
    });

    it("a click whose own handler takes data opens the route before a handler around calls it off", () => {
      render(
        () => (
          <div onClick={callOff}>
            <div
              use:link={about}
              onClick={[pass, "data"]}
              data-testid="inside"
            />
          </div>
        ),
        { wrapper },
      );

      expect(clickOn("inside").opened).toStrictEqual(["about"]);
    });

    it("the handler of the link is called on its element", () => {
      const onClick = vi.fn(function (this: HTMLElement) {
        return this.dataset.testid;
      });

      render(
        () => <div use:link={about} onClick={onClick} data-testid="inside" />,
        { wrapper },
      );
      clickOn("inside");

      expect(onClick).toHaveReturnedWith("inside");
    });

    it("the link calls a handler that a spread gives it, and the one that replaces it", () => {
      const first = vi.fn();
      const second = vi.fn();
      const [handler, setHandler] = createSignal<unknown>([first, "data"]);

      render(
        () => (
          <div
            use:link={about}
            data-testid="link"
            {...{
              get onClick() {
                return handler() as JSX.EventHandler<
                  HTMLDivElement,
                  MouseEvent
                >;
              },
            }}
          />
        ),
        { wrapper },
      );

      const { event } = clickOn("link");

      expect(first.mock.calls).toStrictEqual([["data", event]]);

      setHandler(() => second);

      const { opened, event: next } = clickOn("link");

      expect(first).toHaveBeenCalledTimes(1);
      expect(second.mock.calls.at(-1)?.at(-1)).toBe(next);
      expect(opened).toHaveLength(2);
    });
  });

  // The link directive attaches only a click handler — it has no keydown listener.
  // These tests document that keyboard events are not intercepted.
  describe("click-only — no keyboard handler", () => {
    it("does not intercept keyboard events (Space and Enter do not navigate)", () => {
      vi.spyOn(router, "navigate");

      render(
        () => (
          <div use:link={{ routeName: "one-more-test" }} data-testid="link">
            Test
          </div>
        ),
        { wrapper },
      );

      const element = screen.getByTestId("link");

      fireEvent.keyDown(element, { key: "Space" });
      fireEvent.keyDown(element, { key: "Enter" });

      expect(router.navigate).not.toHaveBeenCalled();
    });
  });

  describe("active class", () => {
    it("should add active class when route matches", async () => {
      render(
        () => (
          <a
            use:link={{
              routeName: "one-more-test",
              activeClassName: "active",
            }}
            data-testid="link"
          >
            Test
          </a>
        ),
        { wrapper },
      );

      expect(screen.getByTestId("link")).not.toHaveClass("active");

      await user.click(screen.getByTestId("link"));

      expect(screen.getByTestId("link")).toHaveClass("active");
    });

    it("should remove active class when route changes", async () => {
      await router.navigate("one-more-test");

      render(
        () => (
          <a
            use:link={{
              routeName: "one-more-test",
              activeClassName: "active",
            }}
            data-testid="link"
          >
            Test
          </a>
        ),
        { wrapper },
      );

      expect(screen.getByTestId("link")).toHaveClass("active");

      await router.navigate("home");

      expect(screen.getByTestId("link")).not.toHaveClass("active");
    });

    it("should respect activeStrict option", async () => {
      await router.navigate("items.item", { id: "123" });

      render(
        () => (
          <a
            use:link={{
              routeName: "items",
              activeClassName: "active",
              activeStrict: false,
            }}
            data-testid="link"
          >
            Test
          </a>
        ),
        { wrapper },
      );

      expect(screen.getByTestId("link")).toHaveClass("active");
    });

    it("should not add active class with activeStrict when child route is active", async () => {
      await router.navigate("items.item", { id: "123" });

      render(
        () => (
          <a
            use:link={{
              routeName: "items",
              activeClassName: "active",
              activeStrict: true,
            }}
            data-testid="link"
          >
            Test
          </a>
        ),
        { wrapper },
      );

      expect(screen.getByTestId("link")).not.toHaveClass("active");
    });

    it("should respect ignoreQueryParams option", async () => {
      render(
        () => (
          <a
            use:link={{
              routeName: "items.item",
              routeParams: { id: "123" },
              activeClassName: "active",
              ignoreQueryParams: true,
            }}
            data-testid="link"
          >
            Test
          </a>
        ),
        { wrapper },
      );

      await router.navigate("items.item", { id: "123", page: "2" });

      expect(screen.getByTestId("link")).toHaveClass("active");
    });

    it("should not add active class when ignoreQueryParams is false and query differs", async () => {
      render(
        () => (
          <a
            use:link={{
              routeName: "items.item",
              routeParams: { id: "123" },
              activeClassName: "active",
              ignoreQueryParams: false,
            }}
            data-testid="link"
          >
            Test
          </a>
        ),
        { wrapper },
      );

      // The query channel, at slot 3 — `page` in the PARAMS bag would not be a
      // query at all: `items.item` declares none, so it stays in `state.params`
      // and `state.path` keeps no `?page`. Under `queryParamsMode: "loose"` the
      // search channel admits it, so the state really is `/items/123?page=2`.
      await router.navigate("items.item", { id: "123" }, { page: "2" });

      expect(screen.getByTestId("link")).not.toHaveClass("active");
    });

    // #1978 — the mirror of the cell above. A key declared in NEITHER channel
    // rides in `state.params` and never reaches `state.path`, so it is not part
    // of the location and must not darken a link pointing at it.
    it("keeps the active class when a key declared in neither channel is present", async () => {
      render(
        () => (
          <a
            use:link={{
              routeName: "items.item",
              routeParams: { id: "123" },
              activeClassName: "active",
              ignoreQueryParams: false,
            }}
            data-testid="link"
          >
            Test
          </a>
        ),
        { wrapper },
      );

      await router.navigate("items.item", { id: "123", page: "2" });

      expect(router.getState()?.path).toBe("/items/123");
      expect(screen.getByTestId("link")).toHaveClass("active");
    });

    it("should not add active class when activeClassName is not provided", async () => {
      render(
        () => (
          <a use:link={{ routeName: "one-more-test" }} data-testid="link">
            Test
          </a>
        ),
        { wrapper },
      );

      await user.click(screen.getByTestId("link"));

      const linkElement = screen.getByTestId("link");

      expect(linkElement).not.toHaveClass("active");
      // Stronger: directive must not set ANY class attribute when
      // activeClassName is omitted (catches accidental `class="other"`).
      expect(linkElement.getAttribute("class")).toBeNull();
    });
  });

  describe("active source sharing (#776 / #1438)", () => {
    it("no-params use:link shares ONE active source with a canonical undefined-key source (no split subscription)", () => {
      const subscribeSpy = vi.spyOn(router, "subscribe");

      render(
        () => (
          <a
            use:link={{ routeName: "home", activeClassName: "active" }}
            data-testid="link"
          >
            Home
          </a>
        ),
        { wrapper },
      );

      // The directive's active source has subscribed to the router by now.
      const before = subscribeSpy.mock.calls.length;

      // A sibling asking the SAME logical question via the canonical raw-undefined
      // key (#776: no-params → key "", never "{}"). When the directive keys its
      // source under the raw undefined params too, this reuses that already-
      // subscribed cached source — NO new router.subscribe. If the directive feeds
      // the EMPTY_PARAMS ({}) default instead, it keys "{}" ≠ "" → a SECOND cached
      // source + a second router.subscribe (the #1438 regression).
      const sibling = createActiveRouteSource(
        router,
        "home",
        undefined,
        undefined,
        {
          strict: false,
          ignoreQueryParams: true,
        },
      );
      const unsubscribe = sibling.subscribe(() => {});
      const delta = subscribeSpy.mock.calls.length - before;

      unsubscribe();

      expect(delta).toBe(0);
    });
  });

  describe("route options", () => {
    it("should pass route options to navigate", async () => {
      const navigateSpy = vi.spyOn(router, "navigate");

      render(
        () => (
          <a
            use:link={{
              routeName: "one-more-test",
              routeOptions: { replace: true },
            }}
            data-testid="link"
          >
            Test
          </a>
        ),
        { wrapper },
      );

      await user.click(screen.getByTestId("link"));

      expect(navigateSpy).toHaveBeenCalledWith("one-more-test", {}, undefined, {
        replace: true,
      });
    });
  });

  describe("known limitation: accessor called once at init", () => {
    it("should navigate to initial route even after accessor value changes", async () => {
      vi.spyOn(router, "navigate");

      // The directive calls accessor() once at init. Even if the outer variable
      // changes, the captured options object retains the initial routeName.
      let currentRouteName = "one-more-test";

      render(
        () => (
          <a use:link={{ routeName: currentRouteName }} data-testid="link">
            Test
          </a>
        ),
        { wrapper },
      );

      // Mutate the outer variable after the directive has already captured its value
      currentRouteName = "about";

      await user.click(screen.getByTestId("link"));

      // The directive still navigates to the INITIAL value ("one-more-test"),
      // not the updated value ("about"), because accessor() is called once
      expect(router.navigate).toHaveBeenCalledWith(
        "one-more-test",
        {},
        undefined,
        {},
      );
      expect(router.navigate).not.toHaveBeenCalledWith("about", {}, {});
    });

    it("should keep initial href after accessor value changes", () => {
      let currentRouteName = "one-more-test";

      render(
        () => (
          <a use:link={{ routeName: currentRouteName }} data-testid="link">
            Test
          </a>
        ),
        { wrapper },
      );

      expect(screen.getByTestId("link")).toHaveAttribute("href", "/test");

      // Change the variable — href should NOT update
      currentRouteName = "about";

      // href still reflects the initial value
      expect(screen.getByTestId("link")).toHaveAttribute("href", "/test");
    });

    it("should NOT track Solid signal changes (options captured once, real signal)", async () => {
      vi.spyOn(router, "navigate");

      const [routeName, setRouteName] = createSignal("one-more-test");

      render(
        () => (
          <a use:link={{ routeName: routeName() }} data-testid="link">
            Test
          </a>
        ),
        { wrapper },
      );

      // href reflects the signal's INITIAL value
      expect(screen.getByTestId("link")).toHaveAttribute("href", "/test");

      // Update the signal — babel-preset-solid wraps the object literal into an
      // accessor that the directive calls ONCE at init, so the signal read is
      // captured at mount and the later change is NOT tracked (the gotcha).
      setRouteName("about");

      expect(screen.getByTestId("link")).toHaveAttribute("href", "/test");

      // Click still targets the initial route, not the updated signal value.
      await user.click(screen.getByTestId("link"));

      expect(router.navigate).toHaveBeenCalledWith(
        "one-more-test",
        {},
        undefined,
        {},
      );
      expect(router.navigate).not.toHaveBeenCalledWith("about", {}, {});
    });

    // Gotcha #19 — the realistic signal case is pinned IN-PROCESS by the
    // "should NOT track Solid signal changes" test above: `<a use:link={{
    // routeName: signal() }}>` is compiled for real by vite-plugin-solid
    // (configured in vitest.config.mts — the same babel-preset-solid pipeline
    // as production), the signal is flipped, and href is asserted unchanged.
    // babel-preset-solid wraps the object literal into an accessor the
    // directive calls once at init, so the signal read is captured at mount.
    //
    // (An earlier note claimed this scenario "cannot be unit-tested without a
    // JSX compile pipeline that vitest does not provide" — that was wrong: the
    // pipeline IS in vitest.config.mts, as this test proves. This test uses the
    // object-literal form `{ routeName: signal() }`; the example app uses the
    // accessor form `() => ({...})` — both are valid Solid directive forms.)
    //
    // `examples/web/solid/use-link-directive` adds an end-to-end pin (full Vite
    // build + browser) on top of this unit test.
  });

  describe("cleanup", () => {
    // The cells of #3328 have the `<a>`, which the browser follows after an unmount.
    it("a click on a button navigates nowhere after an unmount", () => {
      const navigateSpy = vi.spyOn(router, "navigate");
      const { unmount } = render(
        () => (
          <button use:link={{ routeName: "one-more-test" }} data-testid="link">
            Test
          </button>
        ),
        { wrapper },
      );
      const linkElement = screen.getByTestId("link");

      unmount();
      linkElement.click();

      expect(navigateSpy).not.toHaveBeenCalled();
    });
  });

  // §5.12 audit edge case — directive idempotency / coexistence with a
  // pre-existing consumer click listener on the same element.
  //
  // Solid keeps a JSX `onClick` in a property of the element. The directive puts a
  // handler of its own there, which calls the consumer's. So both must run on a
  // click, and after an unmount the consumer's must still do.
  describe("idempotency — coexistence with pre-existing click listener (§5.12)", () => {
    it("directive click + JSX onClick on same <a> — both fire, directive navigates", async () => {
      const consumerSpy = vi.fn();
      const navigateSpy = vi.spyOn(router, "navigate");

      render(
        () => (
          <a
            use:link={{ routeName: "one-more-test" }}
            onClick={consumerSpy}
            data-testid="link"
          >
            Test
          </a>
        ),
        { wrapper },
      );

      await user.click(screen.getByTestId("link"));

      // Both the JSX-provided onClick AND the directive's click handler run on a
      // single click.
      // Sprint C.1 — strict args: directive uses EMPTY_PARAMS / EMPTY_OPTIONS
      // sentinels (frozen module singletons), so params/options are exactly
      // `{}` references. expect.any(Object) accepted any shape including a
      // regression where the directive forwarded foreign objects.
      expect(consumerSpy).toHaveBeenCalledTimes(1);
      expect(consumerSpy).toHaveBeenCalledWith(expect.any(MouseEvent));
      expect(navigateSpy).toHaveBeenCalledTimes(1);
      expect(navigateSpy).toHaveBeenCalledWith(
        "one-more-test",
        {},
        undefined,
        {},
      );
    });

    it("after unmount, JSX onClick remains on element while the directive navigates nowhere", async () => {
      const consumerSpy = vi.fn();
      const navigateSpy = vi.spyOn(router, "navigate");

      const { unmount } = render(
        () => (
          <button
            use:link={{ routeName: "one-more-test" }}
            onClick={consumerSpy}
            data-testid="link"
          >
            Test
          </button>
        ),
        { wrapper },
      );

      const linkElement = screen.getByTestId("link");

      // Sanity: directive's handler is currently bound — click triggers nav.
      await user.click(linkElement);

      expect(navigateSpy).toHaveBeenCalledTimes(1);
      expect(consumerSpy).toHaveBeenCalledTimes(1);

      navigateSpy.mockClear();
      consumerSpy.mockClear();

      // A leave transition keeps the element on the page after the unmount.
      unmount();
      document.body.append(linkElement);
      await user.click(linkElement);
      linkElement.remove();

      expect(consumerSpy).toHaveBeenCalledTimes(1);
      expect(navigateSpy).not.toHaveBeenCalled();
    });

    it("directive on <div> + consumer onClick — both fire, no preventDefault on consumer event", async () => {
      // For non-<a> targets the directive does NOT call evt.preventDefault.
      // A consumer's onClick that inspects evt.defaultPrevented must see
      // false — the directive's handler must coexist cleanly without
      // mutating the event for the consumer's view.
      const consumerSpy = vi.fn((evt: MouseEvent) => evt.defaultPrevented);
      const navigateSpy = vi.spyOn(router, "navigate");

      render(
        () => (
          <div
            use:link={{ routeName: "one-more-test" }}
            onClick={consumerSpy}
            data-testid="link"
          >
            Test
          </div>
        ),
        { wrapper },
      );

      await user.click(screen.getByTestId("link"));

      expect(consumerSpy).toHaveBeenCalledTimes(1);
      // Consumer's snapshot of defaultPrevented at observation time === false.
      // (The consumer's handler runs before the directive's, which does not
      // preventDefault on <div> anyway.)
      expect(consumerSpy.mock.results[0]?.value).toBe(false);
      expect(navigateSpy).toHaveBeenCalledTimes(1);
    });
  });

  // #976 — type contract: the OBJECT form is the only valid `use:link` value.
  // Solid's compiler wraps the value into an accessor (`use:link={X}` →
  // `link(el, () => X)`), so the value IS the options object. The ACCESSOR form
  // `use:link={() => ({...})}` double-wraps into `() => (() => opts)`, so the
  // directive receives a function — broken at runtime (no href, no nav) AND
  // correctly rejected by the type. Widening JSX.Directives["link"] to also
  // accept a function (#976 open question #2) would re-introduce that runtime
  // bug; these compile-time assertions fail the package type-check if it ever
  // happens (they sit in `tests/` which `tsc --noEmit` checks).
  describe("use:link value type contract (#976)", () => {
    it("accepts the object form, rejects the accessor form", () => {
      type LinkValue = JSX.Directives["link"];
      type ObjectFormAssignable = LinkDirectiveOptions extends LinkValue
        ? true
        : false;
      type AccessorFormAssignable =
        (() => LinkDirectiveOptions) extends LinkValue ? true : false;

      // Object form IS assignable; accessor form is NOT. If the type is
      // widened to accept the accessor form, AccessorFormAssignable becomes
      // `true` and the `false` annotation below stops type-checking.
      const objectFormAssignable: ObjectFormAssignable = true;
      const accessorFormAssignable: AccessorFormAssignable = false;

      expect(objectFormAssignable).toBe(true);
      expect(accessorFormAssignable).toBe(false);
    });
  });

  // Documents gotcha #14 "use:link Requires useRouter Context" from
  // packages/solid/CLAUDE.md:
  //   The link directive calls useRouter() internally, so it must be used
  //   inside a component that has access to the router context.
  describe("RouterProvider requirement", () => {
    it("throws when rendered without RouterProvider", () => {
      const consoleError = vi
        .spyOn(console, "error")
        .mockImplementation(() => {});

      expect(() =>
        render(() => (
          <a use:link={{ routeName: "home" }} data-testid="link">
            Home
          </a>
        )),
      ).toThrow("useRouter must be used within a RouterProvider");

      consoleError.mockRestore();
    });
  });
});
