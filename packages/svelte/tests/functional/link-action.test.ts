import { render } from "@testing-library/svelte";
import { userEvent } from "@testing-library/user-event";
import { flushSync } from "svelte";
import {
  describe,
  beforeEach,
  afterEach,
  it,
  expect,
  onTestFinished,
  vi,
} from "vitest";

import {
  createTestRouterWithADefaultRouter,
  renderWithRouter,
} from "../helpers";
import CreateLinkActionInEffect from "../helpers/CreateLinkActionInEffect.svelte";
import CreateLinkActionInTimeout from "../helpers/CreateLinkActionInTimeout.svelte";
import LinkActionAnchorTest from "../helpers/LinkActionAnchorTest.svelte";
import LinkActionDoubleTest from "../helpers/LinkActionDoubleTest.svelte";
import LinkActionNestedChild from "../helpers/LinkActionNestedChild.svelte";
import LinkActionPage from "../helpers/LinkActionPage.svelte";
import LinkActionTest from "../helpers/LinkActionTest.svelte";
import LinkActionTestNoProvider from "../helpers/LinkActionTestNoProvider.svelte";
import LinkActionTwoRouters from "../helpers/LinkActionTwoRouters.svelte";
import LinkActionUpdateTest from "../helpers/LinkActionUpdateTest.svelte";
import LinkActionWhileRoute from "../helpers/LinkActionWhileRoute.svelte";
import LinkActionWithPresetAttributes from "../helpers/LinkActionWithPresetAttrs.svelte";
import LinkWithLinkAction from "../helpers/LinkWithLinkAction.svelte";
import ManyLinkActionsFn from "../helpers/ManyLinkActionsFn.svelte";
import { runMicrotasksAfterEachListener } from "./helpers";

import type { Router } from "@real-router/core";
import type { Mock } from "vitest";

/**
 * Tells the browser of a listener's throw that the page has dealt with it. Returns
 * what hears the throws.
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

const callOff = (event: Event): void => {
  event.preventDefault();
};
const stop = (event: Event): void => {
  event.stopPropagation();
};
const stopAtOnce = (event: Event): void => {
  event.stopImmediatePropagation();
};
const callOffAndStop = (event: Event): void => {
  callOff(event);
  stop(event);
};
const stopAndCallOff = (event: Event): void => {
  stopAtOnce(event);
  callOff(event);
};
const stopByCancelBubble = (event: Event): void => {
  // eslint-disable-next-line @typescript-eslint/no-deprecated -- old code of a page writes it
  event.cancelBubble = true;
};

/** The names of the routes that the router was told to open. */
const openedBy = (router: Router): string[] =>
  vi.mocked(router.navigate).mock.calls.map(([name]) => name);

describe("createLinkAction", () => {
  let router: Router;

  beforeEach(async () => {
    router = createTestRouterWithADefaultRouter();
    await router.start("/");
  });

  afterEach(() => {
    router.stop();
  });

  it("N use:link nodes register ZERO per-node click/keydown listeners — event delegation (#1253)", () => {
    // #1253 — the action delegates its click/keydown to listeners at `document` for
    // the page instead of attaching 2 per node. Mounting N nodes must register ZERO
    // per-node click/keydown listeners; the delegated ones live on `document` (not an
    // HTMLElement, so the prototype spy misses them).
    // Svelte adds listeners of its own to the element that a page is mounted in.
    const addSpy = vi.spyOn(HTMLElement.prototype, "addEventListener");
    const { container } = renderWithRouter(router, ManyLinkActionsFn, {
      count: 4,
    });
    const perNode = addSpy.mock.calls.filter(
      ([type], call) =>
        (type === "click" || type === "keydown") &&
        addSpy.mock.contexts[call] !== container,
    );

    expect(perNode).toHaveLength(0);

    addSpy.mockRestore();
  });

  it("the delegated pair finds the registered link that a click on a descendant passes (#1253)", async () => {
    vi.spyOn(router, "navigate");

    renderWithRouter(router, LinkActionNestedChild, { name: "home" });

    // Click the inner <span> — the pair at `document` finds the nearest registered
    // node that the event passes (the <a>).
    const child = document.querySelector("[data-testid='child']")!;

    child.dispatchEvent(
      new MouseEvent("click", { bubbles: true, cancelable: true }),
    );

    expect(router.navigate).toHaveBeenCalledWith("home", {}, undefined, {});
  });

  it("delegated click with no registered link ancestor is ignored (#1253)", () => {
    vi.spyOn(router, "navigate");

    // Mount a link so the delegated pair is attached at `document`.
    renderWithRouter(router, LinkActionTest, {
      params: { name: "home" },
      element: "button",
    });

    // A click on an element with no registered ancestor.
    const stray = document.createElement("div");

    document.body.append(stray);

    stray.dispatchEvent(
      new MouseEvent("click", { bubbles: true, cancelable: true }),
    );

    // And a click whose target is `document` itself.
    document.dispatchEvent(
      new MouseEvent("click", { bubbles: true, cancelable: true }),
    );

    expect(router.navigate).not.toHaveBeenCalled();

    stray.remove();
  });

  it("delegated Enter with no registered link ancestor is ignored (#1253)", () => {
    vi.spyOn(router, "navigate");

    renderWithRouter(router, LinkActionTest, {
      params: { name: "home" },
      element: "div",
    });

    const stray = document.createElement("div");

    document.body.append(stray);

    stray.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Enter",
        bubbles: true,
        cancelable: true,
      }),
    );

    expect(router.navigate).not.toHaveBeenCalled();

    stray.remove();
  });

  it("should navigate on click", async () => {
    vi.spyOn(router, "navigate");

    renderWithRouter(router, LinkActionTest, {
      params: { name: "one-more-test" },
      element: "button",
    });

    const button = document.querySelector("button")!;

    await userEvent.click(button);

    expect(router.navigate).toHaveBeenCalledWith(
      "one-more-test",
      {},
      undefined,
      {},
    );
  });

  it.each([
    { label: "ctrl", modifiers: { ctrlKey: true } },
    { label: "meta", modifiers: { metaKey: true } },
    { label: "alt", modifiers: { altKey: true } },
    { label: "shift", modifiers: { shiftKey: true } },
  ] as const)(
    "should not navigate when $label modifier is pressed",
    ({ modifiers }) => {
      vi.spyOn(router, "navigate");

      renderWithRouter(router, LinkActionTest, {
        params: { name: "one-more-test" },
        element: "button",
      });

      const button = document.querySelector("button")!;
      const event = new MouseEvent("click", {
        bubbles: true,
        cancelable: true,
        ...modifiers,
      });

      button.dispatchEvent(event);

      expect(router.navigate).not.toHaveBeenCalled();
    },
  );

  it("should set a11y attributes on non-interactive elements", () => {
    const { container } = renderWithRouter(router, LinkActionTest, {
      params: { name: "one-more-test" },
      element: "div",
    });

    const div = container.querySelector("div")!;

    expect(div.getAttribute("role")).toBe("link");
    expect(div.getAttribute("tabindex")).toBe("0");
  });

  it("should preserve role attribute that was already on the element before mount", () => {
    const { container } = renderWithRouter(
      router,
      LinkActionWithPresetAttributes,
      {
        params: { name: "one-more-test" },
      },
    );

    const div = container.querySelector("div")!;

    // The element had role="button" before the action ran — action must not overwrite it.
    expect(div.getAttribute("role")).toBe("button");
  });

  it("should preserve tabindex attribute that was already on the element before mount", () => {
    const { container } = renderWithRouter(
      router,
      LinkActionWithPresetAttributes,
      {
        params: { name: "one-more-test" },
      },
    );

    const div = container.querySelector("div")!;

    // The element had tabindex="2" before the action ran — action must not overwrite it.
    expect(div.getAttribute("tabindex")).toBe("2");
  });

  it("should not set a11y attributes on anchor elements but still navigate on click", async () => {
    vi.spyOn(router, "navigate");

    renderWithRouter(router, LinkActionTest, {
      params: { name: "one-more-test" },
      element: "a",
    });

    const anchor = document.querySelector("a")!;

    expect(anchor.getAttribute("role")).toBeNull();
    expect(anchor.getAttribute("tabindex")).toBeNull();

    await userEvent.click(anchor);

    expect(router.navigate).toHaveBeenCalledWith(
      "one-more-test",
      {},
      undefined,
      {},
    );
  });

  it("should not set a11y attributes on button elements", () => {
    renderWithRouter(router, LinkActionTest, {
      params: { name: "one-more-test" },
      element: "button",
    });

    const button = document.querySelector("button")!;

    expect(button.getAttribute("role")).toBeNull();
    expect(button.getAttribute("tabindex")).toBeNull();
  });

  it("should navigate on Enter key for non-button elements", () => {
    vi.spyOn(router, "navigate");

    const { container } = renderWithRouter(router, LinkActionTest, {
      params: { name: "one-more-test" },
      element: "div",
    });

    const div = container.querySelector("div")!;

    div.focus();

    const event = new KeyboardEvent("keydown", {
      key: "Enter",
      bubbles: true,
      cancelable: true,
    });

    div.dispatchEvent(event);

    expect(router.navigate).toHaveBeenCalledWith(
      "one-more-test",
      {},
      undefined,
      {},
    );
  });

  it("should not navigate on Enter key for button elements", () => {
    vi.spyOn(router, "navigate");

    const { container } = renderWithRouter(router, LinkActionTest, {
      params: { name: "one-more-test" },
      element: "button",
    });

    const button = container.querySelector("button")!;

    button.focus();

    const event = new KeyboardEvent("keydown", {
      key: "Enter",
      bubbles: true,
      cancelable: true,
    });

    button.dispatchEvent(event);

    expect(router.navigate).not.toHaveBeenCalled();
  });

  it("should navigate on Enter key for div elements", () => {
    vi.spyOn(router, "navigate");

    const { container } = renderWithRouter(router, LinkActionTest, {
      params: { name: "one-more-test" },
      element: "div",
    });

    const div = container.querySelector("div")!;

    div.focus();

    const event = new KeyboardEvent("keydown", {
      key: "Enter",
      bubbles: true,
      cancelable: true,
    });

    div.dispatchEvent(event);

    expect(router.navigate).toHaveBeenCalledWith(
      "one-more-test",
      {},
      undefined,
      {},
    );
  });

  // Documents WAI-ARIA semantics: role="link" activates on Enter only,
  // unlike role="button" which also accepts Space. applyLinkA11y sets role="link",
  // so Space MUST NOT trigger navigation. If this behavior changes to accept Space,
  // that is a breaking a11y change and this test should be updated intentionally.
  it("should NOT navigate on Space key (WAI-ARIA role=link accepts Enter only)", () => {
    vi.spyOn(router, "navigate");

    const { container } = renderWithRouter(router, LinkActionTest, {
      params: { name: "one-more-test" },
      element: "div",
    });

    const div = container.querySelector("div")!;

    div.focus();

    const event = new KeyboardEvent("keydown", {
      key: " ",
      bubbles: true,
      cancelable: true,
    });

    div.dispatchEvent(event);

    expect(router.navigate).not.toHaveBeenCalled();
  });

  it("should remove event listeners on destroy", async () => {
    vi.spyOn(router, "navigate");

    const { unmount } = renderWithRouter(router, LinkActionTest, {
      params: { name: "one-more-test" },
      element: "button",
    });

    const button = document.querySelector("button")!;

    unmount();

    await userEvent.click(button);

    expect(router.navigate).not.toHaveBeenCalled();
  });

  it("an element that stays on the page is a link until its action is destroyed", () => {
    const { component } = renderWithRouter(router, LinkActionWhileRoute, {
      initialParams: { name: "home" },
    });
    const page = component as unknown as {
      updateParams: (params?: { name: string }) => void;
    };
    const button = document.querySelector("button")!;

    // The listeners of the page stay with a link that it still has.
    renderWithRouter(router, LinkActionTest, {
      params: { name: "one-more-test" },
      element: "div",
    });
    vi.spyOn(router, "navigate");
    button.click();

    expect(openedBy(router)).toStrictEqual(["home"]);

    page.updateParams();
    flushSync();
    button.click();

    expect(openedBy(router)).toStrictEqual(["home"]);
  });

  it("the links of a page share four listeners at document, which go with the last link (#1253)", async () => {
    const other = createTestRouterWithADefaultRouter();

    await other.start("/");
    onTestFinished(() => {
      other.stop();
    });

    // Listeners on `document` that are added and not yet removed, by identity and
    // phase, as the DOM removes them.
    const live = new Set<string>();
    const ids = new Map<unknown, number>();
    const key = (
      type: string,
      listener: unknown,
      options?: boolean | AddEventListenerOptions,
    ): string => {
      if (!ids.has(listener)) {
        ids.set(listener, ids.size);
      }

      const capture = typeof options === "object" ? options.capture : options;

      return `${type}#${ids.get(listener)}#${Boolean(capture)}`;
    };
    const add = vi
      .spyOn(document, "addEventListener")
      .mockImplementation(function (this: Document, type, listener, options) {
        live.add(key(type, listener, options));
        EventTarget.prototype.addEventListener.call(
          this,
          type,
          listener,
          options,
        );
      });
    const remove = vi
      .spyOn(document, "removeEventListener")
      .mockImplementation(function (this: Document, type, listener, options) {
        live.delete(key(type, listener, options));
        EventTarget.prototype.removeEventListener.call(
          this,
          type,
          listener,
          options,
        );
      });
    const atDocument = (): string[] =>
      [...live].filter((k) => /^(?:click|keydown)#/.test(k));

    const first = renderWithRouter(router, LinkActionTest, {
      params: { name: "home" },
      element: "div",
    });
    const second = renderWithRouter(other, LinkActionTest, {
      params: { name: "one-more-test" },
      element: "div",
    });

    const whileMounted = atDocument();

    // Two for each event: one before the handlers of the page and one after them.
    expect(whileMounted).toHaveLength(4);

    first.unmount();

    expect(atDocument()).toStrictEqual(whileMounted);

    second.unmount();

    // The last link may go during its own event, which has yet to get to `document`.
    for (const type of ["click", "keydown"]) {
      document.dispatchEvent(new Event(type));
    }

    expect(atDocument()).toStrictEqual([]);

    add.mockRestore();
    remove.mockRestore();
  });

  it("should pass route params to navigate", async () => {
    vi.spyOn(router, "navigate");

    renderWithRouter(router, LinkActionTest, {
      params: { name: "items.item", params: { id: "456" } },
      element: "button",
    });

    const button = document.querySelector("button")!;

    await userEvent.click(button);

    expect(router.navigate).toHaveBeenCalledWith(
      "items.item",
      { id: "456" },
      undefined,
      {},
    );
  });

  it("should pass navigation options to navigate", async () => {
    vi.spyOn(router, "navigate");

    renderWithRouter(router, LinkActionTest, {
      params: {
        name: "one-more-test",
        options: { replace: true },
      },
      element: "button",
    });

    const button = document.querySelector("button")!;

    await userEvent.click(button);

    expect(router.navigate).toHaveBeenCalledWith(
      "one-more-test",
      {},
      undefined,
      { replace: true },
    );
  });

  it("should call update method when action params change", async () => {
    vi.spyOn(router, "navigate");

    const { container, component } = renderWithRouter(
      router,
      LinkActionUpdateTest,
      {
        initialParams: { name: "one-more-test" },
      },
    );

    const button = container.querySelector("button")!;

    await userEvent.click(button);

    expect(router.navigate).toHaveBeenCalledWith(
      "one-more-test",
      {},
      undefined,
      {},
    );

    vi.clearAllMocks();

    component.updateParams({ name: "items", params: { id: "123" } });

    await userEvent.click(button);

    expect(router.navigate).toHaveBeenCalledWith(
      "items",
      { id: "123" },
      undefined,
      {},
    );
  });

  it("should throw error when used outside RouterProvider", () => {
    expect(() => {
      render(LinkActionTestNoProvider, {
        props: { params: { name: "one-more-test" } },
      });
    }).toThrow("createLinkAction must be used within a RouterProvider");
  });

  // Locks Svelte 5 context-inheritance for `$effect`: `createLinkAction` is a
  // factory that captures router context via `getContext()`, and `$effect`
  // callbacks run within the same context that was active at init. The
  // factory therefore RESOLVES successfully inside `$effect` when provider
  // is mounted. Closes CLAUDE.md gotcha #20 audit gap.
  it("should resolve when called inside $effect (Svelte 5 context inheritance)", async () => {
    let capturedAction: unknown = "not-called";
    let capturedError: unknown = "not-called";

    renderWithRouter(router, CreateLinkActionInEffect, {
      onCapture: (action: unknown, err: unknown) => {
        capturedAction = action;
        capturedError = err;
      },
    });

    await Promise.resolve();

    expect(capturedError).toBeNull();
    expect(typeof capturedAction).toBe("function");
  });

  // Locks the actual misuse contract: calling `createLinkAction` from an
  // async callback (setTimeout, fetch) runs OUTSIDE `current_component_context`
  // and Svelte 5 raises `lifecycle_outside_component`. This is the
  // user-visible signal that the factory must be called during init —
  // CLAUDE.md gotcha #20 ("createLinkAction Is a Factory — Call During Init").
  it("should throw 'lifecycle_outside_component' when called from setTimeout (outside component context)", async () => {
    let capturedError: unknown = "not-called";

    renderWithRouter(router, CreateLinkActionInTimeout, {
      onCapture: (_action: unknown, err: unknown) => {
        capturedError = err;
      },
    });

    // Waits for the component's timer itself: a fixed 16 ms wait shares
    // Node's timer list with jsdom's rendering interval and can end first.
    await vi.waitFor(() => {
      expect(capturedError).toBeInstanceOf(Error);
    });

    expect((capturedError as Error).message).toMatch(
      /lifecycle_outside_component|getContext/,
    );
  });

  it("should support multiple link actions in one component", async () => {
    vi.spyOn(router, "navigate");

    renderWithRouter(router, LinkActionDoubleTest, {
      params1: { name: "home" },
      params2: { name: "about" },
    });

    const button1 = document.querySelector("[data-testid='btn1']")!;
    const button2 = document.querySelector("[data-testid='btn2']")!;

    await userEvent.click(button1);

    expect(router.navigate).toHaveBeenCalledWith("home", {}, undefined, {});

    vi.clearAllMocks();

    await userEvent.click(button2);

    expect(router.navigate).toHaveBeenCalledWith("about", {}, undefined, {});
  });

  it("should not navigate when anchor has target=_blank", async () => {
    vi.spyOn(router, "navigate");

    renderWithRouter(router, LinkActionAnchorTest, {
      params: { name: "one-more-test" },
      target: "_blank",
    });

    const anchor = document.querySelector("a")!;

    // Use a real click event to trigger the click handler — userEvent on _blank
    // anchors triggers JSDOM "Not implemented: navigation" warnings.
    const event = new MouseEvent("click", {
      bubbles: true,
      cancelable: true,
    });

    anchor.dispatchEvent(event);

    // Default not prevented — browser handles it (opens new tab).
    expect(event.defaultPrevented).toBe(false);
    expect(router.navigate).not.toHaveBeenCalled();
  });

  // Closes review §5.11 row 4: the `target="_blank"` skip ONLY applies to
  // `<a>` elements.
  // On `<button>` and `<div>`, the target attribute is meaningless to the
  // browser (target is anchor-specific HTML), so the action still navigates.
  // Locks this asymmetry so a future refactor that generalizes the check
  // wouldn't silently break button/div use cases.
  it("non-anchor element with target='_blank' attribute → still navigates (anchor-specific skip)", async () => {
    vi.spyOn(router, "navigate");

    renderWithRouter(router, LinkActionTest, {
      params: { name: "home" },
      element: "button",
    });

    const button = document.querySelector("button")!;

    // Manually set target attribute (Svelte doesn't pass arbitrary attrs to
    // the test helper, but the runtime check inspects `getAttribute("target")`).
    button.setAttribute("target", "_blank");

    await userEvent.click(button);

    expect(router.navigate).toHaveBeenCalledWith("home", {}, undefined, {});
  });

  it.each(["_BLANK", "_top", "_parent", "_unfencedTop", "myframe"])(
    "leaves the click to the browser when the anchor targets %s (#1834)",
    (target) => {
      vi.spyOn(router, "navigate");

      renderWithRouter(router, LinkActionAnchorTest, {
        params: { name: "one-more-test" },
        target,
      });

      const evt = new MouseEvent("click", {
        bubbles: true,
        cancelable: true,
        button: 0,
      });

      document.querySelector("a")!.dispatchEvent(evt);

      expect(evt.defaultPrevented).toBe(false);
      expect(router.navigate).not.toHaveBeenCalled();
    },
  );

  // Control — an anchor naming the CURRENT browsing context still navigates
  // in-app, so the cells above measure the target and not an action that
  // stopped navigating altogether.
  it.each([undefined, "", "_self"])(
    "navigates in-app when the anchor targets %s (#1834)",
    (target) => {
      vi.spyOn(router, "navigate");

      renderWithRouter(router, LinkActionAnchorTest, {
        params: { name: "one-more-test" },
        target,
      });

      const evt = new MouseEvent("click", {
        bubbles: true,
        cancelable: true,
        button: 0,
      });

      document.querySelector("a")!.dispatchEvent(evt);

      expect(evt.defaultPrevented).toBe(true);
      expect(router.navigate).toHaveBeenCalledTimes(1);
    },
  );

  it("Enter on an anchor targeting another context leaves the activation to the browser (#1834)", () => {
    vi.spyOn(router, "navigate");

    renderWithRouter(router, LinkActionAnchorTest, {
      params: { name: "one-more-test" },
      target: "_blank",
    });

    document
      .querySelector("a")!
      .dispatchEvent(
        new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
      );

    expect(router.navigate).not.toHaveBeenCalled();
  });

  // Control — the same key on a non-anchor carrying the attribute navigates.
  it("Enter still navigates on a non-anchor (#1834)", () => {
    vi.spyOn(router, "navigate");

    renderWithRouter(router, LinkActionTest, {
      params: { name: "home" },
      element: "div",
    });

    const element = document.querySelector("div[role='link']")!;

    element.setAttribute("target", "_blank");
    element.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
    );

    expect(router.navigate).toHaveBeenCalledTimes(1);
  });

  it("div with target='_blank' attribute → still navigates", async () => {
    vi.spyOn(router, "navigate");

    renderWithRouter(router, LinkActionTest, {
      params: { name: "home" },
      element: "div",
    });

    const element = document.querySelector("div[role='link']")!;

    element.setAttribute("target", "_blank");

    // Use a real click event to avoid jsdom navigation warnings.
    const event = new MouseEvent("click", { bubbles: true, cancelable: true });

    element.dispatchEvent(event);

    expect(event.defaultPrevented).toBe(true);
    expect(router.navigate).toHaveBeenCalledWith("home", {}, undefined, {});
  });

  // Closes review §5.11 row 12: mount → destroy → mount again must work.
  // The factory captures router at init, but each `use:` invocation creates
  // a fresh closure (with its own listeners + currentParams). Remounting
  // gives a clean state.
  it("re-mount after destroy: each mount is an independent action lifecycle", async () => {
    vi.spyOn(router, "navigate");

    const { unmount } = renderWithRouter(router, LinkActionTest, {
      params: { name: "home" },
    });

    const firstButton = document.querySelector("button")!;

    await userEvent.click(firstButton);

    expect(router.navigate).toHaveBeenCalledTimes(1);

    // Tear down.
    unmount();

    expect(document.querySelector("button")).toBeNull();

    // Fresh mount in same test — router context is the same, but the action
    // creates a new closure + listeners.
    renderWithRouter(router, LinkActionTest, {
      params: { name: "about" },
    });

    const secondButton = document.querySelector("button")!;

    await userEvent.click(secondButton);

    expect(router.navigate).toHaveBeenCalledTimes(2);
    expect(router.navigate).toHaveBeenLastCalledWith(
      "about",
      {},
      undefined,
      {},
    );
  });

  // Closes review §5.11 row 15: `currentParams` is captured by closure and
  // reassigned by `update()`. A click reads `currentParams.*` at click time
  // — so an `update()` BEFORE the click switches the navigation target.
  // This complements existing "should call update method when action params
  // change" test (which validates update→click) by adding the in-flight
  // closure-snapshot semantics: a click in flight uses the params snapshot
  // at the moment `router.navigate(...)` was invoked.
  it("closure snapshot: navigate args bound at click time, in-flight nav unaffected by later update()", async () => {
    const navigateSpy = vi.spyOn(router, "navigate");

    const { component } = renderWithRouter(router, LinkActionUpdateTest, {
      initialParams: { name: "home" },
    });

    const button = document.querySelector("button")!;

    // Click → navigate("home", ...) is invoked synchronously inside
    // handleClick. The Promise from router.navigate is now pending.
    await userEvent.click(button);

    expect(navigateSpy).toHaveBeenCalledTimes(1);
    expect(navigateSpy).toHaveBeenLastCalledWith("home", {}, undefined, {});

    // Now update params. Since router.navigate was already called with the
    // OLD params, the in-flight call is unaffected. Pin: NO second call.
    component.updateParams({ name: "about" });

    expect(navigateSpy).toHaveBeenCalledTimes(1);

    // Subsequent click uses the new params.
    await userEvent.click(button);

    expect(navigateSpy).toHaveBeenCalledTimes(2);
    expect(navigateSpy).toHaveBeenLastCalledWith("about", {}, undefined, {});
  });

  // #1253 — with event delegation the listeners live on `document`, not on the
  // node. A manually-detached element (removed WITHOUT Svelte unmount, so
  // `destroy()` never ran and its WeakMap entry survives) no longer fires the
  // handler: a click on a detached node doesn't pass `document`, so the delegated
  // pair never sees it. This is a DELIBERATE behavior change from the
  // per-node-listener era (where a detached node still navigated) — it matches
  // sv-router's global delegation and is documented in CLAUDE.md.
  it("element manually removed from DOM → no navigation, no error (delegated)", () => {
    vi.spyOn(router, "navigate");

    renderWithRouter(router, LinkActionTest, {
      params: { name: "home" },
    });

    const button = document.querySelector("button")!;

    // Detach the element manually (NOT via Svelte unmount).
    button.remove();

    expect(document.body.contains(button)).toBe(false);

    // Click on a detached node doesn't pass `document`.
    const event = new MouseEvent("click", { bubbles: true, cancelable: true });

    button.dispatchEvent(event);

    expect(router.navigate).not.toHaveBeenCalled();
  });

  // Closes review §5.11 row 17: hash asymmetry pin-test. The action's
  // `LinkActionParams` shape does NOT include `hash`. If a consumer
  // attempts to pass `hash` via the params bag at runtime (TypeScript
  // would reject, but `as` casts could bypass it), the property is
  // silently ignored — the action calls `router.navigate(name, params, undefined, options)`
  // without ever consulting a `hash` field. Documented as a known asymmetry
  // with `<Link hash>` on the wiki's Svelte-Integration page; locked here
  // against accidental future "we should support hash here too" refactors
  // that would diverge from `<Link>` semantics.
  it("hash field on params bag → ignored (action does NOT call navigateWithHash)", async () => {
    vi.spyOn(router, "navigate");

    renderWithRouter(router, LinkActionTest, {
      // Smuggle a `hash` field through the runtime — TypeScript would
      // reject this; testing the runtime guard.
      params: {
        name: "home",

        hash: "section",
      },
    });

    const button = document.querySelector("button")!;

    await userEvent.click(button);

    // The hash is NOT in the call arguments — confirms action uses
    // navigate directly, not navigateWithHash, and the unknown `hash`
    // field is ignored.
    expect(router.navigate).toHaveBeenCalledWith("home", {}, undefined, {});
    expect(router.navigate).not.toHaveBeenCalledWith(
      "home",
      expect.anything(),
      undefined,
      expect.objectContaining({ hash: "section" }),
    );
  });

  it("should still navigate when anchor has no target", async () => {
    vi.spyOn(router, "navigate");

    renderWithRouter(router, LinkActionAnchorTest, {
      params: { name: "one-more-test" },
    });

    const anchor = document.querySelector("a")!;

    const event = new MouseEvent("click", {
      bubbles: true,
      cancelable: true,
    });

    anchor.dispatchEvent(event);

    expect(event.defaultPrevented).toBe(true);
    expect(router.navigate).toHaveBeenCalledWith(
      "one-more-test",
      {},
      undefined,
      {},
    );
  });

  // Svelte calls the `onclick` handlers of a page from the element it is mounted
  // in: a handler of the link, of an element inside it and of one around it.
  describe("a click or Enter that the link shares with the page (#3328)", () => {
    const byId = (id: string): HTMLElement =>
      document.querySelector<HTMLElement>(`[data-testid='${id}']`)!;

    function click(id = "inside"): MouseEvent {
      const event = new MouseEvent("click", {
        bubbles: true,
        cancelable: true,
      });

      byId(id).dispatchEvent(event);

      return event;
    }

    function pressEnter(id = "inside"): KeyboardEvent {
      const event = new KeyboardEvent("keydown", {
        key: "Enter",
        bubbles: true,
        cancelable: true,
      });

      byId(id).dispatchEvent(event);

      return event;
    }

    interface Page {
      /** Takes the link off the page. */
      close: () => void;
      /** Puts another element in the place of the one inside the link. */
      swap: () => void;
    }

    function mountPage(
      props: Record<string, unknown> = {},
      page: Parameters<typeof renderWithRouter>[1] = LinkActionPage,
    ): Page {
      runMicrotasksAfterEachListener();

      const { component } = renderWithRouter(router, page, props);

      vi.spyOn(router, "navigate");

      return component;
    }

    const boom = (): void => {
      throw new Error("boom");
    };

    /** The turn of a link whose click a handler has stopped comes in a task of its own. */
    const nextTask = (): Promise<void> =>
      new Promise((resolve) => {
        setTimeout(resolve);
      });

    it.each([
      { where: "inside", how: "calls off", onclick: callOff, to: [] },
      { where: "own", how: "calls off", onclick: callOff, to: [] },
      { where: "around", how: "calls off", onclick: callOff, to: ["about"] },
      { where: "inside", how: "stops", onclick: stop, to: [] },
      { where: "own", how: "stops", onclick: stop, to: ["about"] },
      { where: "around", how: "stops", onclick: stop, to: ["about"] },
      { where: "inside", how: "stops at once", onclick: stopAtOnce, to: [] },
      {
        where: "own",
        how: "stops at once",
        onclick: stopAtOnce,
        to: ["about"],
      },
      {
        where: "own",
        how: "calls off and stops",
        onclick: callOffAndStop,
        to: [],
      },
      {
        where: "around",
        how: "calls off and stops",
        onclick: callOffAndStop,
        to: [],
      },
    ])(
      "a click that a handler ($where) $how opens $to",
      async ({ where, onclick, to }) => {
        mountPage({ [where]: { onclick } });
        click();
        await nextTask();

        expect(openedBy(router)).toStrictEqual(to);
      },
    );

    it.each([
      { how: "calls off", listener: callOff, to: ["about"] },
      { how: "stops", listener: stop, to: ["about"] },
      { how: "calls off and stops", listener: callOffAndStop, to: [] },
      { how: "stops and calls off", listener: stopAndCallOff, to: [] },
    ])(
      "a click that a listener around $how opens $to",
      async ({ listener, to }) => {
        mountPage({ around: { "data-testid": "around" } });
        byId("around").addEventListener("click", listener);
        click();
        await nextTask();

        expect(openedBy(router)).toStrictEqual(to);
      },
    );

    it("a click that one handler around calls off and another one stops opens nothing", async () => {
      mountPage({ around: { onclick: callOff, "data-testid": "around" } });
      byId("around").closest("body")!.addEventListener("click", stop);
      onTestFinished(() => {
        document.body.removeEventListener("click", stop);
      });
      click();
      await nextTask();

      expect(openedBy(router)).toStrictEqual([]);
    });

    it.each(["around", "document"])(
      "a click that a capturing listener (%s) calls off opens nothing",
      (where) => {
        mountPage({ around: { "data-testid": "around" } });

        const target = where === "document" ? document : byId("around");

        target.addEventListener("click", callOff, { capture: true });
        onTestFinished(() => {
          target.removeEventListener("click", callOff, { capture: true });
        });
        click();

        expect(openedBy(router)).toStrictEqual([]);
      },
    );

    // At the link itself a browser gives both phases of the event the same number.
    it.each([
      { on: "link", what: "stops", own: { onclickcapture: stop }, to: [] },
      { on: "inside", what: "stops", own: { onclickcapture: stop }, to: [] },
      {
        on: "link",
        what: "leaves to its onclick, which stops it,",
        own: { onclickcapture: vi.fn(), onclick: stop },
        to: ["about"],
      },
    ])(
      "a click on the $on that the link's own capturing handler $what opens $to",
      async ({ on, own, to }) => {
        mountPage({ own });
        click(on);
        await nextTask();

        expect(openedBy(router)).toStrictEqual(to);
      },
    );

    it.each(["link", "around"])(
      "a click that one listener of an element (%s) stops and the next one calls off opens nothing",
      async (id) => {
        mountPage({ around: { "data-testid": "around" } });
        byId(id).addEventListener("click", stop);
        byId(id).addEventListener("click", callOff);
        click();
        await nextTask();

        expect(openedBy(router)).toStrictEqual([]);
      },
    );

    // A carousel so keeps the click that ends a drag from the button of a card.
    it("a click that a listener around stops does not get to the onclick handlers", async () => {
      const onclick = vi.fn();

      mountPage({
        own: { onclick },
        inside: { onclick },
        around: { "data-testid": "around" },
      });
      byId("around").addEventListener("click", stop);
      click();
      await nextTask();

      expect(onclick).not.toHaveBeenCalled();
      expect(openedBy(router)).toStrictEqual(["about"]);
    });

    // The browser follows an `<a href>` before the link has its turn.
    it("a click that the link's own handler stops is prevented at once", () => {
      mountPage({ tag: "a", own: { href: "/about", onclick: stop } });

      expect(click("link").defaultPrevented).toBe(true);
    });

    // A script of the page can ask there whether to leave it.
    it("a listener at document that was there before the links hears the click before the route opens", () => {
      const heard: string[] = [];
      const hear =
        (when: string) =>
        ({ defaultPrevented }: Event): void => {
          heard.push(
            `${when}: ${openedBy(router).length} opened, prevented ${defaultPrevented}`,
          );
        };
      const before = hear("before");
      const between = hear("between");
      const after = hear("after");
      const page = { tag: "a", own: { href: "/about" } };

      onTestFinished(() => {
        for (const listener of [before, between, after]) {
          document.removeEventListener("click", listener);
        }
      });
      vi.spyOn(router, "navigate");
      document.addEventListener("click", before);
      renderWithRouter(router, LinkActionPage, page).unmount();
      document.addEventListener("click", between);
      renderWithRouter(router, LinkActionPage, page);
      document.addEventListener("click", after);
      click();

      expect(heard).toStrictEqual([
        "before: 0 opened, prevented false",
        "between: 0 opened, prevented false",
        "after: 1 opened, prevented true",
      ]);
    });

    it("a click that a listener at document stops at once opens nothing", async () => {
      document.addEventListener("click", stopAtOnce);
      onTestFinished(() => {
        document.removeEventListener("click", stopAtOnce);
      });
      mountPage();
      click();
      await nextTask();

      expect(openedBy(router)).toStrictEqual([]);
    });

    it("a click that a handler inside stops by cancelBubble goes no further", () => {
      const around = vi.fn();

      mountPage({
        inside: {
          onclick: stopByCancelBubble,
        },
        around: { onclick: around },
      });
      click();

      expect(around).not.toHaveBeenCalled();
      expect(openedBy(router)).toStrictEqual([]);
    });

    it("a click that an onclick attribute inside refuses by return false opens nothing", () => {
      mountPage();
      byId("inside").setAttribute("onclick", "return false");
      click();

      expect(openedBy(router)).toStrictEqual([]);
    });

    // Its event for such a click has a `preventDefault` that takes no other value.
    it("a click of user-event on a file input inside opens the route", async () => {
      mountPage({ content: "input", inside: { type: "file" } });
      await userEvent.click(byId("inside"));

      expect(openedBy(router)).toStrictEqual(["about"]);
    });

    it("after the link's turn the event has the methods that it came with", () => {
      mountPage();

      const event = new MouseEvent("click", {
        bubbles: true,
        cancelable: true,
      });
      // As a test does that counts the calls.
      const prevent = vi.spyOn(event, "preventDefault");
      const { stopPropagation, stopImmediatePropagation } = event;

      byId("inside").dispatchEvent(event);

      expect(event.preventDefault).toBe(prevent);
      expect(event.stopPropagation).toBe(stopPropagation);
      expect(event.stopImmediatePropagation).toBe(stopImmediatePropagation);
      expect(prevent).toHaveBeenCalledTimes(1);
      expect(openedBy(router)).toStrictEqual(["about"]);
    });

    // As a test of the button does: `expect(event.stopPropagation).toHaveBeenCalled()`.
    it.each([
      { where: "inside", method: "preventDefault" },
      { where: "inside", method: "stopPropagation" },
      { where: "own", method: "preventDefault" },
      { where: "own", method: "stopPropagation" },
    ] as const)(
      "a click whose handler ($where) calls $method has its own one back at once",
      ({ where, method }) => {
        mountPage({
          [where]: {
            onclick: (event: Event) => {
              event[method]();
            },
          },
        });

        const event = new MouseEvent("click", {
          bubbles: true,
          cancelable: true,
        });
        const spy = vi.spyOn(event, method);

        byId("inside").dispatchEvent(event);

        expect(event[method]).toBe(spy);
        expect(spy).toHaveBeenCalledTimes(1);
      },
    );

    // A row of a table that opens a route itself, with a link in one of its cells.
    it("a click that a handler around opens a route for opens the link's route after it", () => {
      mountPage({
        around: {
          onclick: () => {
            router.navigate("home").catch(() => {});
          },
        },
      });
      click();

      expect(openedBy(router)).toStrictEqual(["home", "about"]);
    });

    // A close button in a card takes the card off the page, and the click with it.
    // An `<a href>` the browser follows off the page too, unless it leads nowhere.
    it.each([
      { content: "b", tag: "div", href: undefined, to: [] },
      { content: "button", tag: "a", href: undefined, to: [] },
      { content: "button", tag: "a", href: "/about", to: ["about"] },
      { content: "button", tag: "a", href: "#", to: [] },
      { content: "button with an icon", tag: "div", href: undefined, to: [] },
    ])(
      "a click on the $content inside that takes the link (<$tag href=$href>) off the page opens $to",
      ({ content, tag, href, to }) => {
        const page = mountPage({
          tag,
          own: { href },
          content,
          inside: {
            onclick: () => {
              page.close();
            },
          },
        });

        click();

        expect(byId("link")).toBeNull();
        expect(openedBy(router)).toStrictEqual(to);
      },
    );

    // The item of a menu does it too, and the page does not tell whose handler it was.
    it.each([
      { where: "own", href: undefined, on: "inside", to: [] },
      { where: "own", href: undefined, on: "link", to: ["about"] },
      { where: "own", href: "/about", on: "inside", to: ["about"] },
      { where: "around", href: undefined, on: "inside", to: [] },
      { where: "around", href: undefined, on: "link", to: ["about"] },
    ])(
      "a click on the $on whose handler ($where) takes the link (href=$href) off the page opens $to",
      ({ where, href, on, to }) => {
        const close = {
          onclick: () => {
            page.close();
          },
        };
        const page = mountPage({
          tag: "a",
          content: "icon",
          own: { href, ...(where === "own" && close) },
          around: where === "around" ? close : {},
        });

        click(on);

        expect(byId("link")).toBeNull();
        expect(openedBy(router)).toStrictEqual(to);
      },
    );

    // A map or a tooltip takes its popup off the page by itself, with the link in it.
    it.each(["own", "around"])(
      "a click inside the link whose handler (%s) removes a popup around it opens the route",
      (where) => {
        mountPage({
          [where]: {
            onclick: () => {
              byId("link").parentElement!.remove();
            },
          },
        });
        click();

        expect(byId("link")).toBeNull();
        expect(openedBy(router)).toStrictEqual(["about"]);
      },
    );

    // A menu in a menu: the item closes its own one and keeps the click from the other.
    it.each([
      { where: "inside", on: "inside", to: [] },
      { where: "own", on: "link", to: ["about"] },
      { where: "around", on: "link", to: ["about"] },
    ])(
      "a click whose handler ($where) takes the link off the page and stops the click opens $to",
      async ({ where, on, to }) => {
        const page = mountPage({
          [where]: {
            onclick: (event: Event) => {
              page.close();
              event.stopPropagation();
            },
          },
        });

        click(on);
        await nextTask();

        expect(byId("link")).toBeNull();
        expect(openedBy(router)).toStrictEqual(to);
      },
    );

    // A × that asks first, and gets its answer at once. The link's own handler can
    // change the page too, or stop the click.
    it.each(["nothing", "swap", "stop"])(
      "a click whose handler inside takes the link off the page after an await opens nothing, the link's own does %s",
      async (what) => {
        const page = mountPage({
          own: {
            onclick: (event: Event) => {
              if (what === "swap") {
                other.swap();
              } else if (what === "stop") {
                event.stopPropagation();
              }
            },
          },
          inside: {
            onclick: () => {
              queueMicrotask(() => {
                page.close();
              });
            },
          },
        });
        const { component } = renderWithRouter(router, LinkActionPage);
        const other = component as unknown as Page;

        click();
        await nextTask();

        expect(document.querySelectorAll("[data-testid='link']")).toHaveLength(
          1,
        );
        expect(openedBy(router)).toStrictEqual([]);
      },
    );

    // `unmount` of a toast, or a `flushSync` in the handler.
    it.each([
      { where: "own", on: "link", to: ["about"] },
      { where: "inside", on: "inside", to: [] },
    ])(
      "a click whose handler ($where) takes the link off the page at once opens $to",
      ({ where, on, to }) => {
        const page = mountPage({
          [where]: {
            onclick: () => {
              page.close();
              flushSync();
            },
          },
        });

        click(on);

        expect(byId("link")).toBeNull();
        expect(openedBy(router)).toStrictEqual(to);
      },
    );

    // A like button that turns into another one, or a label that turns into a spinner.
    it.each(["own", "inside"])(
      "a click whose handler (%s) replaces what was clicked inside the link opens nothing",
      (where) => {
        const page = mountPage({
          content: "b",
          [where]: {
            onclick: () => {
              page.swap();
            },
          },
        });
        const clicked = byId("inside");

        click();

        expect(clicked.isConnected).toBe(false);
        expect(openedBy(router)).toStrictEqual([]);
      },
    );

    // The browser opens a new tab for the first, but not for a click that is prevented.
    it.each([
      { what: "gives", also: () => {}, to: [], prevented: false },
      { what: "stops, and gives", also: stop, to: ["about"], prevented: true },
    ])(
      "a click whose handler $what the link a target opens $to",
      async ({ also, to, prevented }) => {
        mountPage({
          tag: "a",
          own: {
            href: "/about",
            onclick: (event: Event) => {
              also(event);
              byId("link").setAttribute("target", "_blank");
            },
          },
        });

        const event = click();

        await nextTask();

        expect(openedBy(router)).toStrictEqual(to);
        expect(event.defaultPrevented).toBe(prevented);
      },
    );

    it("a click whose handler inside takes another link off the page opens the route", () => {
      const { component: other } = renderWithRouter(router, LinkActionPage, {
        own: { "data-testid": "other" },
        content: "none",
      });

      mountPage({
        inside: {
          onclick: () => {
            (other as unknown as Page).close();
          },
        },
      });
      click();

      expect(byId("other")).toBeNull();
      expect(openedBy(router)).toStrictEqual(["about"]);
    });

    it("a click whose handler gives the link a new value opens that one", () => {
      const page = mountPage(
        { initialParams: { name: "about" } },
        LinkActionUpdateTest,
      ) as unknown as { updateParams: (params: { name: string }) => void };
      const button = document.querySelector("button")!;

      button.addEventListener("click", () => {
        page.updateParams({ name: "home" });
      });
      button.click();

      expect(openedBy(router)).toStrictEqual(["home"]);
    });

    it.each(["own", "inside"])(
      "a click whose handler (%s) throws opens the route",
      (where) => {
        const thrown = expectThrow();

        mountPage({ [where]: { onclick: boom } });
        click();

        expect(thrown).toHaveBeenCalledTimes(1);
        expect(openedBy(router)).toStrictEqual(["about"]);
      },
    );

    // Core throws at once for a query key among the path params.
    it("a click whose route the router refuses at once is prevented all the same", () => {
      const thrown = expectThrow();

      mountPage();
      vi.mocked(router.navigate).mockImplementation(boom as never);

      const event = click();

      expect(thrown).toHaveBeenCalledTimes(1);
      expect(event.defaultPrevented).toBe(true);
    });

    it("a click on an icon inside the link opens the route", () => {
      mountPage({ content: "icon" });
      click();

      expect(openedBy(router)).toStrictEqual(["about"]);
    });

    it("a click in an app inside a shadow root opens the route", () => {
      mountPage({ around: { "data-testid": "around" } });

      const inside = byId("inside");
      const host = document.createElement("div");

      host.attachShadow({ mode: "open" }).append(byId("around"));
      document.body.append(host);
      inside.click();
      host.remove();

      expect(openedBy(router)).toStrictEqual(["about"]);
    });

    it("a click whose handler clicks something else on the page opens the route once", () => {
      mountPage({
        own: {
          onclick: () => {
            byId("around").click();
          },
        },
        around: { "data-testid": "around" },
      });
      click();

      expect(openedBy(router)).toStrictEqual(["about"]);
    });

    it("a click whose handler clicks another link opens both, the other one first", () => {
      renderWithRouter(router, LinkActionTest, { params: { name: "home" } });

      const other = document.querySelector("button")!;

      mountPage({
        own: {
          onclick: () => {
            other.click();
          },
        },
      });
      click();

      expect(openedBy(router)).toStrictEqual(["home", "about"]);
    });

    it("a click on a link in a portal calls the handler around it once", () => {
      const onclick = vi.fn();

      mountPage({ around: { onclick, "data-testid": "around" } });
      document.body.append(byId("around"));
      click();
      byId("around").remove();

      expect(openedBy(router)).toStrictEqual(["about"]);
      expect(onclick).toHaveBeenCalledTimes(1);
    });

    it.each([
      { where: "inside", how: "stops", onclick: stop, to: [] },
      { where: "own", how: "stops", onclick: stop, to: ["about"] },
      {
        where: "around",
        how: "calls off and stops",
        onclick: callOffAndStop,
        to: [],
      },
    ])(
      "a click on a link in a portal that a handler ($where) $how opens $to",
      async ({ where, onclick, to }) => {
        mountPage({
          around: { "data-testid": "around" },
          [where]: { onclick, "data-testid": where },
        });
        document.body.append(byId("around"));
        click(where === "around" ? "inside" : where);
        await nextTask();
        byId("around").remove();

        expect(openedBy(router)).toStrictEqual(to);
      },
    );

    it.each(["use:link", "use:link of a drawing", "Link"])(
      "a click on a %s inside the link opens the inner route alone",
      (content) => {
        mountPage({ content });

        const event = click();

        expect(openedBy(router)).toStrictEqual(["home"]);
        expect(event.defaultPrevented).toBe(true);
      },
    );

    it("a click on a link of another router inside the link opens the inner route alone", async () => {
      const inner = createTestRouterWithADefaultRouter();

      await inner.start("/");
      onTestFinished(() => {
        inner.stop();
      });
      mountPage({ inner }, LinkActionTwoRouters);
      vi.spyOn(inner, "navigate");
      document.querySelector("button")!.click();

      expect(openedBy(inner)).toStrictEqual(["home"]);
      expect(openedBy(router)).toStrictEqual([]);
    });

    it.each([
      { what: "an <a href>", inside: {} },
      {
        what: "an <a> to a new tab that has no href",
        inside: { href: undefined, target: "_blank" },
      },
    ])("a click on $what inside the link opens the route", ({ inside }) => {
      mountPage({ content: "a", inside: { href: "/home", ...inside } });

      const event = click();

      expect(openedBy(router)).toStrictEqual(["about"]);
      expect(event.defaultPrevented).toBe(true);
    });

    // Firefox clicks the `<a href>` around a focused element for Enter, unless the
    // key is prevented.
    it.each([
      { how: "a click", tag: "button", send: click },
      { how: "Enter", tag: "div", send: pressEnter },
    ])(
      "$how on a use:link inside a <Link> opens the inner route alone",
      ({ tag, send }) => {
        mountPage({ tag }, LinkWithLinkAction);

        const event = send();

        expect(openedBy(router)).toStrictEqual(["home"]);
        expect(event.defaultPrevented).toBe(true);
      },
    );

    it("a click on a use:link inside a <Link> that its own handler calls off opens nothing", () => {
      mountPage(
        { tag: "button", own: { onclick: callOff } },
        LinkWithLinkAction,
      );
      click();

      expect(openedBy(router)).toStrictEqual([]);
    });

    it("a click on a use:link inside a <Link> to a new tab opens the inner route alone", () => {
      mountPage({ tag: "button" }, LinkWithLinkAction);
      document.querySelector("a")!.setAttribute("target", "_blank");

      const event = click();

      expect(openedBy(router)).toStrictEqual(["home"]);
      expect(event.defaultPrevented).toBe(true);
    });

    it.each([
      { content: "a", inside: { href: "/home", target: "_blank" } },
      { content: "use:link", inside: { target: "_blank" } },
      { content: "Link", inside: { target: "_blank" } },
      { content: "drawing", inside: { target: "_blank" } },
    ])(
      "a click in a link inside that opens a new tab ($content) is left to the browser",
      (props) => {
        mountPage(props);

        const icon = document.createElement("b");

        icon.dataset.testid = "icon";
        byId("inside").append(icon);

        const event = click("icon");

        expect(openedBy(router)).toStrictEqual([]);
        expect(event.defaultPrevented).toBe(false);
      },
    );

    it.each(["button", "input", "anchor"])(
      "Enter in a control inside the link (%s) is left to it",
      (content) => {
        mountPage({ content });

        const event = pressEnter();

        expect(openedBy(router)).toStrictEqual([]);
        expect(event.defaultPrevented).toBe(false);
      },
    );

    // The browser clicks these elements for Enter, unless the key is prevented,
    // and the click navigates: a navigation from the key would be a second one.
    it.each([
      { tag: "button", own: {} },
      { tag: "input", own: { type: "button" } },
      { tag: "a", own: { href: "/about" } },
      { tag: "area", own: { href: "/about" } },
    ])("Enter on <$tag $own> does not navigate from the key", (props) => {
      mountPage({ ...props, content: "none" });

      const event = pressEnter("link");

      expect(router.navigate).not.toHaveBeenCalled();
      expect(event.defaultPrevented).toBe(false);
    });

    it("Enter on an <input> that the browser does not click navigates", () => {
      mountPage({ tag: "input", own: { readonly: true }, content: "none" });
      pressEnter("link");

      expect(openedBy(router)).toStrictEqual(["about"]);
    });

    it.each([
      { what: "nothing prevents", own: {}, to: ["about"], prevented: false },
      {
        what: "its handler calls off",
        own: { onkeydown: callOff },
        to: [],
        prevented: true,
      },
      {
        what: "its handler stops",
        own: { onkeydown: stop },
        to: ["about"],
        prevented: false,
      },
    ])(
      "Enter on a div that $what opens $to",
      async ({ own, to, prevented }) => {
        mountPage({ own });

        const event = pressEnter("link");

        await nextTask();

        expect(openedBy(router)).toStrictEqual(to);
        expect(event.defaultPrevented).toBe(prevented);
      },
    );

    // A button of a component library is a custom element with a `<button>` inside,
    // which the browser clicks.
    it("a click in the shadow root of the link that its own handler takes off the page opens the route", () => {
      const page = mountPage({
        tag: "x-button",
        own: {
          onclick: () => {
            page.close();
          },
        },
        content: "none",
      });
      const text = document.createElement("b");

      byId("link").attachShadow({ mode: "open" }).append(text);
      text.dispatchEvent(
        new MouseEvent("click", {
          bubbles: true,
          cancelable: true,
          composed: true,
        }),
      );

      expect(byId("link")).toBeNull();
      expect(openedBy(router)).toStrictEqual(["about"]);
    });

    it("Enter in the shadow root of the link is left to it, a click navigates", () => {
      mountPage({ tag: "x-button", content: "none" });

      const button = document.createElement("button");
      const init = { bubbles: true, cancelable: true, composed: true };

      byId("link").attachShadow({ mode: "open" }).append(button);
      button.dispatchEvent(
        new KeyboardEvent("keydown", { ...init, key: "Enter" }),
      );

      expect(openedBy(router)).toStrictEqual([]);

      button.dispatchEvent(new MouseEvent("click", init));

      expect(openedBy(router)).toStrictEqual(["about"]);
    });

    it.each([
      { what: "a click", type: "click", event: MouseEvent },
      { what: "a key", type: "keydown", event: KeyboardEvent },
    ])("$what gets to the handlers of the page in their order", (sent) => {
      const heard: string[] = [];

      mountPage({
        around: { "data-testid": "around" },
        inside: {
          [`on${sent.type}`]: () => {
            heard.push("inside");
          },
        },
      });
      byId("around").addEventListener(sent.type, () => {
        heard.push("listener around");
      });

      byId("inside").dispatchEvent(
        new sent.event(sent.type, { bubbles: true, cancelable: true }),
      );

      expect(heard).toStrictEqual(["listener around", "inside"]);
    });

    it.each([
      { what: "goes to document", props: {} },
      {
        what: "does not get to the link",
        props: { around: { onclickcapture: stop } },
      },
      {
        what: "goes no further than the link",
        props: { own: { onclick: stopByCancelBubble } },
      },
    ])("a click that $what leaves no listener behind", ({ props }) => {
      mountPage(props);

      const add = vi
        .spyOn(EventTarget.prototype, "addEventListener")
        .mockClear();
      const remove = vi
        .spyOn(EventTarget.prototype, "removeEventListener")
        .mockClear();

      click();

      expect(add).toHaveBeenCalledTimes(1);
      expect(remove).toHaveBeenCalledWith(...add.mock.calls[0]);
    });
  });
});
