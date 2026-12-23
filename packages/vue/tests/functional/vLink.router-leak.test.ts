import { createRouter } from "@real-router/core";
import { mount } from "@vue/test-utils";
import { afterEach, describe, it, expect, vi } from "vitest";
import {
  createApp,
  createSSRApp,
  defineComponent,
  h,
  withDirectives,
} from "vue";
import { renderToString } from "vue/server-renderer";

import { createRouterPlugin, RouterProvider, vLink } from "@real-router/vue";

import type { Router } from "@real-router/core";
import type { App } from "vue";

// On a page without a provider a v-link refuses to mount. If this one mounts, it
// found a router that an app of the past left where a later app can reach it.
const BareVLink = defineComponent({
  setup: () => () =>
    withDirectives(h("div", "Go"), [[vLink, { name: "home" }]]),
});

// `mount` of @vue/test-utils rethrows what the app reported while mounting.
const mountBareVLink = (): unknown => mount(BareVLink);

const NO_ROUTER = /requires a RouterProvider ancestor/;

const createRequestRouter = (): Router =>
  createRouter([{ name: "home", path: "/" }]);

const appWithProvider = (router: Router): App =>
  createSSRApp({
    render: () => h(RouterProvider, { router }, { default: () => h("main") }),
  });

describe("a finished app leaves no router for a later v-link to find", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  // The canonical request: a fresh app and router, `renderToString`, then
  // `router.dispose()`. Nothing unmounts the app, so no teardown hook runs.
  // A server has no `document`, unless it fakes the DOM.
  it.each<{
    app: string;
    create: (router: Router) => App;
    ofServer: Document | undefined;
  }>([
    {
      app: "<RouterProvider> (#779)",
      create: appWithProvider,
      ofServer: undefined,
    },
    {
      app: "<RouterProvider>, on a server with a document",
      create: appWithProvider,
      ofServer: document,
    },
    {
      app: "createRouterPlugin (#3166)",
      create: (router) =>
        createSSRApp({ render: () => h("main") }).use(
          createRouterPlugin(router),
        ),
      ofServer: undefined,
    },
  ])("a server render through $app", async ({ create, ofServer }) => {
    const router = createRequestRouter();

    vi.stubGlobal("document", ofServer);

    await expect(renderToString(create(router))).resolves.toContain("<main");

    router.dispose();
    vi.unstubAllGlobals();

    expect(mountBareVLink).toThrow(NO_ROUTER);
  });

  // Vue has `app.onUnmount` since 3.5; the package supports 3.3 and 3.4 too.
  it("an unmounted app with createRouterPlugin, on a Vue without app.onUnmount (#3166)", () => {
    const router = createRequestRouter();
    const app = createApp({ render: () => h("div") });
    const host = document.createElement("div");

    delete (app as Partial<App>).onUnmount;

    expect(app).not.toHaveProperty("onUnmount");

    app.use(createRouterPlugin(router));
    app.mount(host);

    expect(host.childElementCount).toBe(1);

    app.unmount();
    router.dispose();

    expect(host.childElementCount).toBe(0);
    expect(mountBareVLink).toThrow(NO_ROUTER);
  });

  // Vue warns about an `unmount()` before the mount and ignores it.
  it("an app unmounted before it mounts, on a Vue without app.onUnmount, keeps its router", () => {
    const router = createRequestRouter();
    const app = createApp(BareVLink);
    const host = document.createElement("div");

    vi.spyOn(router, "navigate");
    delete (app as Partial<App>).onUnmount;
    app.use(createRouterPlugin(router));
    app.unmount();
    app.mount(host);
    host.querySelector("div")!.click();

    expect(router.navigate).toHaveBeenCalledTimes(1);

    app.unmount();
  });

  // Vue runs what `app.onUnmount` took on every `unmount()`, the second one too.
  it("an app unmounted twice takes its own router alone: the one of an app that stays is still found", () => {
    const stays = createRequestRouter();
    const appThatStays = createApp({ render: () => h("div") }).use(
      createRouterPlugin(stays),
    );
    const app = createApp({ render: () => h("div") }).use(
      createRouterPlugin(createRequestRouter()),
    );

    vi.spyOn(stays, "navigate");
    appThatStays.mount(document.createElement("div"));
    app.mount(document.createElement("div"));
    app.unmount();
    app.unmount();

    const wrapper = mount(BareVLink);

    wrapper.element.dispatchEvent(new MouseEvent("click"));

    expect(stays.navigate).toHaveBeenCalledTimes(1);

    wrapper.unmount();
    appThatStays.unmount();
  });
});
