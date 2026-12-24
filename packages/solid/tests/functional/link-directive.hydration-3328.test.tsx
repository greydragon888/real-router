import { lazy } from "solid-js";
import { hydrate } from "solid-js/web";
import { describe, expect, it, onTestFinished, vi } from "vitest";

import { link, RouterProvider } from "@real-router/solid";

import { createTestRouterWithADefaultRouter } from "../helpers";

describe("use:link on a page that hydrates (#3328)", () => {
  // Solid holds back the effects of a page that hydrates until the lazy parts of it have
  // loaded. A page without an `onClick` has no listener of Solid's at `document`: here
  // the click does not get there.
  it("a link beside a lazy part that is yet to load opens its route", async () => {
    const router = createTestRouterWithADefaultRouter();
    const page = document.createElement("div");
    const button = document.createElement("button");
    const Late = lazy(() => new Promise<never>(() => {}));

    await router.start("/");
    vi.stubGlobal("_$HY", { events: [], completed: new WeakSet(), r: {} });
    page.append(button);
    page.addEventListener("click", (event) => {
      event.stopPropagation();
    });
    document.body.append(page);
    onTestFinished(
      hydrate(
        () => (
          <RouterProvider router={router}>
            {(() => {
              link(button, () => ({ routeName: "about" }));

              return <Late />;
            })()}
          </RouterProvider>
        ),
        page,
      ),
    );

    const navigate = vi.spyOn(router, "navigate");

    button.click();

    expect(navigate).toHaveBeenCalledTimes(1);
  });
});
