import { createRouter } from "@real-router/core";
import { mount } from "@vue/test-utils";
import { afterEach, describe, expect, it, vi } from "vitest";
import { defineComponent, h, markRaw, reactive } from "vue";

import { Link, RouterProvider } from "@real-router/vue";

import type { Route, Router } from "@real-router/core";

/**
 * A router stored in `reactive()` — a Pinia store's state included — reaches
 * `<Link>` as a Proxy, which core's registry does not know (#2294). The href
 * cannot follow `forwardTo` then: it prints the literal route, and the
 * developer is told why. `markRaw` is the remedy `packages/vue/CLAUDE.md`
 * names.
 */
const ROUTES: Route[] = [
  { name: "home", path: "/" },
  { name: "old", path: "/old", forwardTo: "fresh" },
  { name: "fresh", path: "/fresh" },
];

let router: Router | undefined;

async function started(): Promise<Router> {
  router = createRouter(ROUTES);
  await router.start("/");

  return router;
}

function hrefUnder(provided: Router): string | undefined {
  const wrapper = mount(
    defineComponent({
      setup: () => () =>
        h(
          RouterProvider,
          { router: provided },
          { default: () => h(Link, { routeName: "old" }, () => "old") },
        ),
    }),
  );
  const href = wrapper.find("a").attributes("href");

  wrapper.unmount();

  return href;
}

const reported = (spy: { mock: { calls: unknown[][] } }): string[] =>
  spy.mock.calls
    .map((call) => String(call[0]))
    .filter((message) => message.includes("rendered its LITERAL path"));

describe("<Link> under a router stored in reactive() (#2294)", () => {
  afterEach(() => {
    router?.stop();
    router = undefined;
    vi.restoreAllMocks();
  });

  it("renders the literal href and names the two causes", async () => {
    // Vue's unwrapping type drops the class's private members; at runtime the
    // value is the reactive Proxy over the router, which is the point.
    const store = reactive({ router: await started() }) as { router: Router };
    const error = vi.spyOn(console, "error").mockImplementation(() => {});

    expect(hrefUnder(store.router), "forwardTo is not followed").toBe("/old");
    expect(reported(error), "said once, naming the causes").toStrictEqual([
      expect.stringMatching(/Proxy.*markRaw.*two copies/s),
    ]);
  });

  it("CONTROL — markRaw keeps it the router core built: the href follows forwardTo, silently", async () => {
    const store = reactive({ router: markRaw(await started()) });
    const error = vi.spyOn(console, "error").mockImplementation(() => {});

    expect(hrefUnder(store.router)).toBe("/fresh");
    expect(reported(error)).toStrictEqual([]);
  });
});
