import { createRouter, errorCodes } from "@real-router/core";
import { mount } from "@vue/test-utils";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import {
  defineComponent,
  h,
  nextTick,
  ref,
  shallowRef,
  withDirectives,
} from "vue";

import { createRouterPlugin, RouterProvider, vLink } from "@real-router/vue";

import { createTestRouterWithADefaultRouter } from "../helpers";

import type { Router } from "@real-router/core";
import type { LinkDirectiveValue } from "@real-router/vue";
import type { VueWrapper } from "@vue/test-utils";

// The directive's value as a template can hand it: a valid target, or the
// shapes it refuses.
type BindingValue = LinkDirectiveValue | Record<string, unknown> | null;

const NO_PROVIDER =
  "v-link directive requires a RouterProvider ancestor. Make sure RouterProvider is mounted.";

// Every RouterProvider pushes its router on the directive's stack and
// releases it on unmount: `mountVLink` records what it mounts, and the
// suite unmounts it after each test.
const mounted: VueWrapper[] = [];

/**
 * One element carrying `v-link` inside a `RouterProvider`. `setValue` hands
 * the directive a new value (Vue runs `updated` with the old one beside it);
 * `rerender` re-renders the element with the value it already has.
 */
function mountVLink(
  router: Router,
  value: BindingValue,
  {
    tag = "div",
    attrs: attributes = {},
  }: { tag?: string; attrs?: Record<string, string> } = {},
) {
  const binding = shallowRef<BindingValue>(value);
  const renders = ref(0);
  const wrapper = mount(
    defineComponent({
      setup: () => () =>
        h(
          RouterProvider,
          { router },
          {
            default: () =>
              withDirectives(
                h(
                  tag,
                  {
                    "data-testid": "link",
                    "data-renders": renders.value,
                    ...attributes,
                  },
                  "Go",
                ),
                [[vLink, binding.value]],
              ),
          },
        ),
    }),
  );

  mounted.push(wrapper);

  return {
    wrapper,
    element: wrapper.get("[data-testid='link']").element as HTMLElement,
    async setValue(next: BindingValue) {
      binding.value = next;
      await nextTick();
    },
    async rerender() {
      renders.value++;
      await nextTick();
    },
  };
}

function click(element: HTMLElement, init: MouseEventInit = {}): MouseEvent {
  const event = new MouseEvent("click", {
    bubbles: true,
    cancelable: true,
    button: 0,
    ...init,
  });

  element.dispatchEvent(event);

  return event;
}

function pressKey(element: HTMLElement, key: string): void {
  element.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
}

describe("v-link directive", () => {
  let router: Router;

  beforeEach(async () => {
    router = createTestRouterWithADefaultRouter();
    await router.start("/");
  });

  afterEach(() => {
    for (const wrapper of mounted.splice(0)) {
      wrapper.unmount();
    }

    router.stop();
  });

  describe("the router it navigates", () => {
    // `mount` of @vue/test-utils rethrows what the app reported while mounting.
    it("refuses to mount a v-link outside any RouterProvider", () => {
      expect(() =>
        mount(
          defineComponent({
            setup: () => () =>
              withDirectives(h("div", "Go"), [[vLink, { name: "home" }]]),
          }),
        ),
      ).toThrow(NO_PROVIDER);
    });

    it("navigates through the router of createRouterPlugin, and leaves the stack once the app unmounts", async () => {
      vi.spyOn(router, "navigate");

      const App = defineComponent({
        setup: () => () =>
          withDirectives(h("div", { "data-testid": "link" }, "Go"), [
            [vLink, { name: "home" }],
          ]),
      });
      const wrapper = mount(App, {
        global: { plugins: [createRouterPlugin(router)] },
      });

      click(wrapper.get("[data-testid='link']").element as HTMLElement);

      expect(router.navigate).toHaveBeenCalledWith("home", {}, undefined, {});

      wrapper.unmount();

      expect(() => mount(App)).toThrow(NO_PROVIDER);
    });

    it("a v-link inside an inner RouterProvider navigates the inner router; once the inner unmounts, one mounted in the outer navigates the outer", async () => {
      const outer = createTestRouterWithADefaultRouter();
      const inner = createTestRouterWithADefaultRouter();

      await outer.start("/");
      await inner.start("/");
      vi.spyOn(outer, "navigate");
      vi.spyOn(inner, "navigate");

      const showInner = ref(true);
      const link = (id: string) =>
        withDirectives(h("div", { "data-testid": id }, "Go"), [
          [vLink, { name: "home" }],
        ]);

      const wrapper = mount(
        defineComponent({
          setup: () => () =>
            h(
              RouterProvider,
              { router: outer },
              {
                default: () =>
                  showInner.value
                    ? h(
                        RouterProvider,
                        { router: inner },
                        { default: () => link("inner") },
                      )
                    : link("outer"),
              },
            ),
        }),
      );

      click(wrapper.get("[data-testid='inner']").element as HTMLElement);

      expect(inner.navigate).toHaveBeenCalledTimes(1);
      expect(outer.navigate).not.toHaveBeenCalled();

      showInner.value = false;
      await nextTick();

      click(wrapper.get("[data-testid='outer']").element as HTMLElement);

      expect(outer.navigate).toHaveBeenCalledTimes(1);
      expect(inner.navigate).toHaveBeenCalledTimes(1);

      wrapper.unmount();
      outer.stop();
      inner.stop();
    });

    it("a provider unmounted beside one that stays leaves that one's router to a v-link mounted inside it", async () => {
      const first = createRouter([{ name: "home", path: "/" }]);
      const second = createRouter([{ name: "home", path: "/" }]);

      await first.start("/");
      await second.start("/");
      vi.spyOn(first, "navigate");
      vi.spyOn(second, "navigate");

      const showFirst = ref(true);
      const showLink = ref(false);

      const wrapper = mount(
        defineComponent({
          setup: () => () => [
            showFirst.value
              ? h(RouterProvider, { router: first }, { default: () => null })
              : null,
            h(
              RouterProvider,
              { router: second },
              {
                default: () =>
                  showLink.value
                    ? withDirectives(
                        h("div", { "data-testid": "link" }, "Go"),
                        [[vLink, { name: "home" }]],
                      )
                    : null,
              },
            ),
          ],
        }),
      );

      // `first` leaves while `second`, pushed after it, stays.
      showFirst.value = false;
      await nextTick();
      showLink.value = true;
      await nextTick();

      click(wrapper.get("[data-testid='link']").element as HTMLElement);

      expect(second.navigate).toHaveBeenCalledTimes(1);
      expect(first.navigate).not.toHaveBeenCalled();

      wrapper.unmount();
      first.stop();
      second.stop();
    });
  });

  describe("invalid binding values", () => {
    it.each([
      [null, "received null/undefined value"],
      [undefined, "received null/undefined value"],
      [{}, "value is missing a string `name` field"],
      [{ name: 42 }, "value is missing a string `name` field"],
    ])(
      "logs, still marks the element as a link, and wires no navigation for %o",
      (value, reason) => {
        const consoleError = vi
          .spyOn(console, "error")
          .mockImplementation(() => {});

        vi.spyOn(router, "navigate");

        const { element } = mountVLink(router, value as BindingValue);

        expect(consoleError).toHaveBeenCalledWith(
          `[real-router] v-link directive ${reason}. The element will not be wired for navigation.`,
        );
        expect(element.style.cursor).toBe("pointer");
        expect(element.getAttribute("role")).toBe("link");

        click(element);
        pressKey(element, "Enter");

        expect(router.navigate).not.toHaveBeenCalled();

        consoleError.mockRestore();
      },
    );

    it("a value switched to null logs and leaves the element unwired", async () => {
      const consoleError = vi
        .spyOn(console, "error")
        .mockImplementation(() => {});

      vi.spyOn(router, "navigate");

      const { element, setValue } = mountVLink(router, {
        name: "one-more-test",
      });

      await setValue(null);

      expect(consoleError).toHaveBeenCalledWith(
        "[real-router] v-link directive received null/undefined value. The element will not be wired for navigation.",
      );

      click(element);

      expect(router.navigate).not.toHaveBeenCalled();

      consoleError.mockRestore();
    });

    // Vue rethrows an error of a directive hook in development, so an unmount
    // that reached for listeners the element never got would throw here.
    it("unmounts an element left unwired", () => {
      vi.spyOn(console, "error").mockImplementation(() => {});

      const { wrapper } = mountVLink(router, null);

      expect(() => {
        wrapper.unmount();
      }).not.toThrow();
    });
  });

  describe("the element", () => {
    it("gives a div role=link, tabindex=0 and a pointer cursor", () => {
      const { element } = mountVLink(router, { name: "test" });

      expect(element.getAttribute("role")).toBe("link");
      expect(element.getAttribute("tabindex")).toBe("0");
      expect(element.style.cursor).toBe("pointer");
    });

    it.each(["a", "button"])("gives a <%s> no role", (tag) => {
      const { element } = mountVLink(router, { name: "test" }, { tag });

      expect(element.getAttribute("role")).toBeNull();
    });

    it("keeps a role and a tabindex the element already has", () => {
      const { element } = mountVLink(
        router,
        { name: "test" },
        { attrs: { role: "button", tabindex: "1" } },
      );

      expect(element.getAttribute("role")).toBe("button");
      expect(element.getAttribute("tabindex")).toBe("1");
    });
  });

  describe("activation", () => {
    it.each(["div", "a", "button"])(
      "a click on a <%s> navigates with the value's name and empty params and options",
      (tag) => {
        vi.spyOn(router, "navigate");

        const { element } = mountVLink(
          router,
          { name: "one-more-test" },
          { tag },
        );

        const event = click(element);

        expect(event.defaultPrevented).toBe(true);
        expect(router.navigate).toHaveBeenCalledWith(
          "one-more-test",
          {},
          undefined,
          {},
        );
      },
    );

    it("passes the value's params and options to the navigation", () => {
      vi.spyOn(router, "navigate");

      const { element } = mountVLink(router, {
        name: "users.view",
        params: { id: "1" },
        options: { replace: true },
      });

      click(element);

      expect(router.navigate).toHaveBeenCalledWith(
        "users.view",
        { id: "1" },
        undefined,
        { replace: true },
      );
    });

    it.each(["_blank", "_BLANK", "_top", "_parent", "_unfencedTop", "myframe"])(
      "leaves the click to the browser when the anchor targets %s (#1834)",
      (target) => {
        vi.spyOn(router, "navigate");

        const { element } = mountVLink(
          router,
          { name: "one-more-test" },
          { tag: "a", attrs: { href: "/test", target } },
        );

        const event = click(element);

        expect(event.defaultPrevented).toBe(false);
        expect(router.navigate).not.toHaveBeenCalled();
      },
    );

    // Controls: an anchor naming the CURRENT browsing context navigates in-app,
    // and so does a non-anchor carrying the attribute, because `target` has no
    // browsing-context meaning off an `<a>`.
    it.each([
      { tag: "a", attrs: { href: "/test" } },
      { tag: "a", attrs: { target: "" } },
      { tag: "a", attrs: { target: "_self" } },
      { tag: "div", attrs: { target: "_blank" } },
      { tag: "button", attrs: { target: "_blank" } },
    ])("navigates in-app on <$tag $attrs> (#1834)", ({ tag, attrs }) => {
      vi.spyOn(router, "navigate");

      const { element } = mountVLink(
        router,
        { name: "one-more-test" },
        { tag, attrs },
      );

      const event = click(element);

      expect(event.defaultPrevented).toBe(true);
      expect(router.navigate).toHaveBeenCalledTimes(1);
    });

    it.each([
      { button: 2 },
      { ctrlKey: true },
      { metaKey: true },
      { shiftKey: true },
      { altKey: true },
    ])("leaves a click with %o to the browser", (init) => {
      vi.spyOn(router, "navigate");

      const { element } = mountVLink(router, { name: "one-more-test" });

      const event = click(element, init);

      expect(event.defaultPrevented).toBe(false);
      expect(router.navigate).not.toHaveBeenCalled();
    });

    it("Enter on a div navigates with the value's params", () => {
      vi.spyOn(router, "navigate");

      const { element } = mountVLink(router, {
        name: "users.view",
        params: { id: "1" },
      });

      pressKey(element, "Enter");

      expect(router.navigate).toHaveBeenCalledWith(
        "users.view",
        { id: "1" },
        undefined,
        {},
      );
    });

    // The router refuses to navigate to the state it shows; the directive
    // settles the refusal and reports nothing of its own.
    it.each([
      ["click", (element: HTMLElement) => click(element)],
      [
        "Enter",
        (element: HTMLElement) => {
          pressKey(element, "Enter");
        },
      ],
    ])(
      "a %s on a v-link to the route shown leaves the router's refusal settled",
      async (_how, activate) => {
        vi.spyOn(router, "navigate");

        const { element } = mountVLink(router, { name: "test" });

        activate(element);

        expect(router.navigate).toHaveBeenCalledTimes(1);
        await expect(
          vi.mocked(router.navigate).mock.results[0].value,
        ).rejects.toMatchObject({ code: errorCodes.SAME_STATES });
      },
    );

    it.each([" ", "Space", "a"])("the %o key does not navigate", (key) => {
      vi.spyOn(router, "navigate");

      const { element } = mountVLink(router, { name: "one-more-test" });

      pressKey(element, key);

      expect(router.navigate).not.toHaveBeenCalled();
    });

    // A button turns Enter into a click of its own, which the click handler
    // takes: a second navigation from the key would run it twice.
    it("Enter on a button does not navigate from the key", () => {
      vi.spyOn(router, "navigate");

      const { element } = mountVLink(
        router,
        { name: "one-more-test", options: { replace: true } },
        { tag: "button" },
      );

      pressKey(element, "Enter");

      expect(router.navigate).not.toHaveBeenCalled();
    });

    it("Enter on an anchor targeting another context leaves the activation to the browser (#1834)", () => {
      vi.spyOn(router, "navigate");

      const { element } = mountVLink(
        router,
        { name: "one-more-test" },
        { tag: "a", attrs: { href: "/test", target: "_blank" } },
      );

      pressKey(element, "Enter");

      expect(router.navigate).not.toHaveBeenCalled();
    });

    it.each([
      { tag: "a", attrs: { target: "_self" } },
      { tag: "div", attrs: { target: "_blank" } },
    ])("Enter still navigates on <$tag $attrs> (#1834)", ({ tag, attrs }) => {
      vi.spyOn(router, "navigate");

      const { element } = mountVLink(
        router,
        { name: "one-more-test" },
        { tag, attrs },
      );

      pressKey(element, "Enter");

      expect(router.navigate).toHaveBeenCalledTimes(1);
    });
  });

  describe("updates and unmount", () => {
    it("a new value rebinds the click to it", async () => {
      vi.spyOn(router, "navigate");

      const { element, setValue } = mountVLink(router, { name: "home" });

      click(element);

      expect(router.navigate).toHaveBeenLastCalledWith(
        "home",
        {},
        undefined,
        {},
      );

      await setValue({ name: "users.view", params: { id: "42" } });
      click(element);

      expect(router.navigate).toHaveBeenCalledTimes(2);
      expect(router.navigate).toHaveBeenLastCalledWith(
        "users.view",
        { id: "42" },
        undefined,
        {},
      );
    });

    // Vue runs `updated` on every re-render of the element, the value the
    // same or not: with the same value the directive leaves its listeners.
    it("a re-render with the same value neither removes nor adds a listener", async () => {
      const { element, rerender } = mountVLink(router, { name: "home" });
      const removeEventListener = vi.spyOn(element, "removeEventListener");
      const addEventListener = vi.spyOn(element, "addEventListener");

      await rerender();

      expect(element.dataset.renders).toBe("1");
      expect(removeEventListener).not.toHaveBeenCalled();
      expect(addEventListener).not.toHaveBeenCalled();
    });

    it("unmount detaches the listeners: a later click or Enter on the element navigates nowhere", () => {
      vi.spyOn(router, "navigate");

      const { wrapper, element } = mountVLink(router, { name: "home" });

      wrapper.unmount();
      click(element);
      pressKey(element, "Enter");

      expect(router.navigate).not.toHaveBeenCalled();
    });
  });
});
