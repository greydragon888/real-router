import { createRouter } from "@real-router/core";
import { mount } from "@vue/test-utils";
import { afterEach, describe, it, expect, vi } from "vitest";
import { createSSRApp, defineComponent, h, withDirectives } from "vue";
import { renderToString } from "vue/server-renderer";

import { RouterProvider, vLink } from "@real-router/vue";

import type { Router } from "@real-router/core";

// The server renders below run with `document` undefined, which is what tells
// RouterProvider it is on a server, then the client part mounts in jsdom. The
// v-link directive reads the router stack only when it mounts in client DOM,
// so a bare v-link mounted afterwards shows what the server renders left
// there: nothing, so it refuses to mount without a RouterProvider around it.
const ssrHost = (router: Router) =>
  createSSRApp({ render: () => h(RouterProvider, { router }) });

const BareVLink = defineComponent({
  setup: () => () =>
    withDirectives(h("div", "Go"), [[vLink, { name: "home" }]]),
});

describe("RouterProvider — SSR v-link directive-stack leak (#779)", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("leaves no per-request router on the v-link stack across server renders", async () => {
    const r1 = createRouter([{ name: "home", path: "/" }]);
    const r2 = createRouter([{ name: "home", path: "/" }]);

    vi.stubGlobal("document", undefined);

    // Canonical per-request SSR: a fresh app per request, renderToString, and
    // NO app.unmount(), so the release hook of the stack never fires.
    await expect(renderToString(ssrHost(r1))).resolves.toBe("<!---->");
    await expect(renderToString(ssrHost(r2))).resolves.toBe("<!---->");

    r1.dispose();
    r2.dispose();
    vi.unstubAllGlobals();

    // `mount` of @vue/test-utils rethrows what the app reported while mounting.
    expect(() => mount(BareVLink)).toThrow(
      /requires a RouterProvider ancestor/,
    );
  });
});
