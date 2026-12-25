import { createRouter, errorCodes } from "@real-router/core";
import { getLifecycleApi } from "@real-router/core/api";
import { mount, flushPromises } from "@vue/test-utils";
import { describe, beforeEach, afterEach, it, expect, vi } from "vitest";
import { defineComponent, h, ref } from "vue";

import { Link, RouterErrorBoundary, RouterProvider } from "@real-router/vue";

import { labelOf } from "../helpers";

import type { Router, RouterError } from "@real-router/core";

function mountWithProvider(router: Router, content: () => unknown) {
  return mount(
    defineComponent({
      setup: () => () => h(RouterProvider, { router }, { default: content }),
    }),
  );
}

describe("RouterErrorBoundary", () => {
  let router: Router;

  beforeEach(async () => {
    router = createRouter([
      { name: "home", path: "/" },
      { name: "dashboard", path: "/dashboard" },
      { name: "settings", path: "/settings" },
    ]);
    await router.start("/");
  });

  afterEach(() => {
    router.stop();
  });

  it("renders children without error", () => {
    const wrapper = mountWithProvider(router, () =>
      h(
        RouterErrorBoundary,
        {
          fallback: (error: RouterError | Error) =>
            h("div", { "data-testid": "fallback" }, labelOf(error)),
        },
        {
          default: () => h("div", { "data-testid": "children" }, "App Content"),
        },
      ),
    );

    expect(wrapper.find("[data-testid='children']").exists()).toBe(true);
    expect(wrapper.find("[data-testid='fallback']").exists()).toBe(false);
  });

  it("shows fallback alongside children on error", async () => {
    const lifecycle = getLifecycleApi(router);

    lifecycle.addActivateGuard("dashboard", () => () => false);

    const wrapper = mountWithProvider(router, () =>
      h(
        RouterErrorBoundary,
        {
          fallback: (error: RouterError | Error) =>
            h("div", { "data-testid": "fallback" }, labelOf(error)),
        },
        {
          default: () => h("div", { "data-testid": "children" }, "App Content"),
        },
      ),
    );

    await expect(router.navigate("dashboard")).rejects.toMatchObject({
      code: errorCodes.CANNOT_ACTIVATE,
    });

    await flushPromises();

    expect(wrapper.find("[data-testid='children']").exists()).toBe(true);
    expect(wrapper.find("[data-testid='fallback']").exists()).toBe(true);
  });

  it("renders the fallback alone when it has no children", async () => {
    const lifecycle = getLifecycleApi(router);

    lifecycle.addActivateGuard("dashboard", () => () => false);

    const wrapper = mountWithProvider(router, () =>
      h(RouterErrorBoundary, {
        fallback: (error: RouterError | Error) =>
          h("div", { "data-testid": "fallback" }, labelOf(error)),
      }),
    );

    expect(wrapper.find("[data-testid='fallback']").exists()).toBe(false);

    await expect(router.navigate("dashboard")).rejects.toMatchObject({
      code: errorCodes.CANNOT_ACTIVATE,
    });

    await flushPromises();

    expect(wrapper.find("[data-testid='fallback']").text()).toBe(
      errorCodes.CANNOT_ACTIVATE,
    );
  });

  it("fallback receives correct RouterError", async () => {
    const lifecycle = getLifecycleApi(router);

    lifecycle.addActivateGuard("dashboard", () => () => false);

    const wrapper = mountWithProvider(router, () =>
      h(
        RouterErrorBoundary,
        {
          fallback: (error: RouterError | Error) =>
            h("div", { "data-testid": "fallback" }, labelOf(error)),
        },
        { default: () => h("div", "App") },
      ),
    );

    await expect(router.navigate("dashboard")).rejects.toMatchObject({
      code: errorCodes.CANNOT_ACTIVATE,
    });

    await flushPromises();

    expect(wrapper.find("[data-testid='fallback']").text()).toBe(
      errorCodes.CANNOT_ACTIVATE,
    );
  });

  it("auto-resets on successful navigation", async () => {
    const lifecycle = getLifecycleApi(router);

    lifecycle.addActivateGuard("dashboard", () => () => false);

    const wrapper = mountWithProvider(router, () =>
      h(
        RouterErrorBoundary,
        {
          fallback: (error: RouterError | Error) =>
            h("div", { "data-testid": "fallback" }, labelOf(error)),
        },
        {
          default: () => h("div", { "data-testid": "children" }, "App"),
        },
      ),
    );

    await expect(router.navigate("dashboard")).rejects.toMatchObject({
      code: errorCodes.CANNOT_ACTIVATE,
    });

    await flushPromises();

    expect(wrapper.find("[data-testid='fallback']").exists()).toBe(true);

    await router.navigate("settings");
    await flushPromises();

    expect(wrapper.find("[data-testid='fallback']").exists()).toBe(false);
    expect(wrapper.find("[data-testid='children']").exists()).toBe(true);
  });

  it("resetError() hides fallback manually", async () => {
    const lifecycle = getLifecycleApi(router);

    lifecycle.addActivateGuard("dashboard", () => () => false);

    const wrapper = mountWithProvider(router, () =>
      h(
        RouterErrorBoundary,
        {
          fallback: (error: RouterError | Error, resetError: () => void) =>
            h("div", { "data-testid": "fallback" }, [
              labelOf(error),
              h(
                "button",
                { "data-testid": "dismiss", onClick: resetError },
                "Dismiss",
              ),
            ]),
        },
        {
          default: () => h("div", { "data-testid": "children" }, "App"),
        },
      ),
    );

    await expect(router.navigate("dashboard")).rejects.toMatchObject({
      code: errorCodes.CANNOT_ACTIVATE,
    });

    await flushPromises();

    expect(wrapper.find("[data-testid='fallback']").exists()).toBe(true);

    await wrapper.find("[data-testid='dismiss']").trigger("click");
    await flushPromises();

    expect(wrapper.find("[data-testid='fallback']").exists()).toBe(false);
    expect(wrapper.find("[data-testid='children']").exists()).toBe(true);
  });

  it("resetError() does not hide next error", async () => {
    const lifecycle = getLifecycleApi(router);

    lifecycle.addActivateGuard("dashboard", () => () => false);
    lifecycle.addActivateGuard("settings", () => () => false);

    const wrapper = mountWithProvider(router, () =>
      h(
        RouterErrorBoundary,
        {
          fallback: (error: RouterError | Error, resetError: () => void) =>
            h("div", { "data-testid": "fallback" }, [
              labelOf(error),
              h(
                "button",
                { "data-testid": "dismiss", onClick: resetError },
                "Dismiss",
              ),
            ]),
        },
        { default: () => h("div", "App") },
      ),
    );

    await expect(router.navigate("dashboard")).rejects.toMatchObject({
      code: errorCodes.CANNOT_ACTIVATE,
    });

    await flushPromises();

    expect(wrapper.find("[data-testid='fallback']").exists()).toBe(true);

    await wrapper.find("[data-testid='dismiss']").trigger("click");
    await flushPromises();

    expect(wrapper.find("[data-testid='fallback']").exists()).toBe(false);

    await expect(router.navigate("settings")).rejects.toMatchObject({
      code: errorCodes.CANNOT_ACTIVATE,
    });

    await flushPromises();

    expect(wrapper.find("[data-testid='fallback']").exists()).toBe(true);
  });

  it("onError called on error", async () => {
    const lifecycle = getLifecycleApi(router);

    lifecycle.addActivateGuard("dashboard", () => () => false);

    const onError = vi.fn();

    mountWithProvider(router, () =>
      h(
        RouterErrorBoundary,
        {
          fallback: (error: RouterError | Error) =>
            h("div", { "data-testid": "fallback" }, labelOf(error)),
          onError,
        },
        { default: () => h("div", "App") },
      ),
    );

    await expect(router.navigate("dashboard")).rejects.toMatchObject({
      code: errorCodes.CANNOT_ACTIVATE,
    });

    await flushPromises();

    expect(onError).toHaveBeenCalledTimes(1);

    const [error, toRoute, fromRoute] = onError.mock.calls[0] as [
      RouterError,
      unknown,
      unknown,
    ];

    expect(error.code).toBe(errorCodes.CANNOT_ACTIVATE);
    expect((toRoute as { name: string } | null)?.name).toBe("dashboard");
    expect((fromRoute as { name: string } | null)?.name).toBe("home");
  });

  it("onError not called on re-render", async () => {
    const lifecycle = getLifecycleApi(router);

    lifecycle.addActivateGuard("dashboard", () => () => false);

    const onError = vi.fn();
    const counter = ref(0);

    const TestWrapper = defineComponent({
      setup() {
        return () =>
          h(
            RouterErrorBoundary,
            {
              fallback: (error: RouterError | Error) =>
                h("div", { "data-testid": "fallback" }, labelOf(error)),
              onError,
            },
            {
              default: () =>
                h(
                  "button",
                  {
                    "data-testid": "rerender",
                    onClick: () => {
                      counter.value++;
                    },
                  },
                  `Re-render ${counter.value}`,
                ),
            },
          );
      },
    });

    const wrapper = mountWithProvider(router, () => h(TestWrapper));

    await expect(router.navigate("dashboard")).rejects.toMatchObject({
      code: errorCodes.CANNOT_ACTIVATE,
    });

    await flushPromises();

    expect(onError).toHaveBeenCalledTimes(1);

    await wrapper.find("[data-testid='rerender']").trigger("click");
    await flushPromises();

    expect(onError).toHaveBeenCalledTimes(1);
  });

  it("works with Link", async () => {
    const lifecycle = getLifecycleApi(router);

    lifecycle.addActivateGuard("dashboard", () => () => false);

    const wrapper = mountWithProvider(router, () =>
      h(
        RouterErrorBoundary,
        {
          fallback: (error: RouterError | Error) =>
            h("div", { "data-testid": "fallback" }, labelOf(error)),
        },
        {
          default: () =>
            h(
              Link,
              { routeName: "dashboard", "data-testid": "link" },
              { default: () => "Go to Dashboard" },
            ),
        },
      ),
    );

    expect(wrapper.find("[data-testid='fallback']").exists()).toBe(false);

    await wrapper.find("[data-testid='link']").trigger("click");
    await flushPromises();

    expect(wrapper.find("[data-testid='fallback']").exists()).toBe(true);
    expect(wrapper.find("[data-testid='fallback']").text()).toBe(
      errorCodes.CANNOT_ACTIVATE,
    );
  });

  it("nested boundaries both show error", async () => {
    const lifecycle = getLifecycleApi(router);

    lifecycle.addActivateGuard("dashboard", () => () => false);

    const wrapper = mountWithProvider(router, () =>
      h(
        RouterErrorBoundary,
        {
          fallback: (error: RouterError | Error) =>
            h("div", { "data-testid": "outer-fallback" }, labelOf(error)),
        },
        {
          default: () =>
            h(
              RouterErrorBoundary,
              {
                fallback: (error: RouterError | Error) =>
                  h("div", { "data-testid": "inner-fallback" }, labelOf(error)),
              },
              {
                default: () => h("div", { "data-testid": "children" }, "App"),
              },
            ),
        },
      ),
    );

    await expect(router.navigate("dashboard")).rejects.toMatchObject({
      code: errorCodes.CANNOT_ACTIVATE,
    });

    await flushPromises();

    expect(wrapper.find("[data-testid='outer-fallback']").exists()).toBe(true);
    expect(wrapper.find("[data-testid='inner-fallback']").exists()).toBe(true);
    expect(wrapper.find("[data-testid='outer-fallback']").text()).toBe(
      errorCodes.CANNOT_ACTIVATE,
    );
    expect(wrapper.find("[data-testid='inner-fallback']").text()).toBe(
      errorCodes.CANNOT_ACTIVATE,
    );
  });

  it("unsubscribes on unmount", async () => {
    const lifecycle = getLifecycleApi(router);

    lifecycle.addActivateGuard("dashboard", () => () => false);

    const onError = vi.fn();

    const wrapper = mountWithProvider(router, () =>
      h(
        RouterErrorBoundary,
        {
          fallback: (error: RouterError | Error) =>
            h("div", { "data-testid": "fallback" }, labelOf(error)),
          onError,
        },
        { default: () => h("div", "App") },
      ),
    );

    wrapper.unmount();

    await expect(router.navigate("dashboard")).rejects.toMatchObject({
      code: errorCodes.CANNOT_ACTIVATE,
    });

    await flushPromises();

    expect(onError).not.toHaveBeenCalled();
  });

  it("resetError then same cached error", async () => {
    const wrapper = mountWithProvider(router, () =>
      h(
        RouterErrorBoundary,
        {
          fallback: (error: RouterError | Error, resetError: () => void) =>
            h("div", { "data-testid": "fallback" }, [
              labelOf(error),
              h(
                "button",
                { "data-testid": "dismiss", onClick: resetError },
                "Dismiss",
              ),
            ]),
        },
        {
          default: () => h("div", { "data-testid": "children" }, "App"),
        },
      ),
    );

    await expect(router.navigate("home")).rejects.toMatchObject({
      code: errorCodes.SAME_STATES,
    });

    await flushPromises();

    expect(wrapper.find("[data-testid='fallback']").exists()).toBe(true);
    expect(wrapper.find("[data-testid='fallback']").text()).toContain(
      errorCodes.SAME_STATES,
    );

    await wrapper.find("[data-testid='dismiss']").trigger("click");
    await flushPromises();

    expect(wrapper.find("[data-testid='fallback']").exists()).toBe(false);

    await expect(router.navigate("home")).rejects.toMatchObject({
      code: errorCodes.SAME_STATES,
    });

    await flushPromises();

    expect(wrapper.find("[data-testid='fallback']").exists()).toBe(true);
    expect(wrapper.find("[data-testid='fallback']").text()).toContain(
      errorCodes.SAME_STATES,
    );
  });
});
