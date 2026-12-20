// @vitest-environment node
import { createRouter } from "@real-router/core";
import { describe, expect, it } from "vitest";
import { createSSRApp, h } from "vue";
import { renderToString } from "vue/server-renderer";

import { RouterProvider, createDirectionTracker } from "@real-router/vue";

/**
 * A server render has no `document`, `window` or `history`. Vue runs a
 * `watch(…, { immediate: true })` callback once during a server render, so the
 * provider creates the utilities its props enable there too, and each one
 * stands down. A router module shared by the server and the browser may create
 * the direction tracker on the server as well.
 */
describe("the DOM utilities under a server render", () => {
  it("renders the page with every utility enabled, and reports no error", async () => {
    expect(typeof document).toBe("undefined");

    const router = createRouter([{ name: "home", path: "/" }]);

    await router.start("/");

    const errors: unknown[] = [];
    const app = createSSRApp({
      render: () =>
        h(
          RouterProvider,
          {
            router,
            announceNavigation: true,
            scrollRestoration: { mode: "restore" },
            scrollSpy: { selector: "[id]" },
            viewTransitions: true,
          },
          { default: () => h("p", "page") },
        ),
    });

    app.config.errorHandler = (error) => {
      errors.push(error);
    };

    const html = await renderToString(app);

    router.dispose();

    expect({ html, errors }).toStrictEqual({
      html: "<!--[--><p>page</p><!--]-->",
      errors: [],
    });
  });

  it("createDirectionTracker stands down, and its destroy() does nothing", () => {
    const router = createRouter([{ name: "home", path: "/" }]);
    const tracker = createDirectionTracker(router);

    expect(() => {
      tracker.destroy();
    }).not.toThrow();

    router.dispose();
  });
});
