/**
 * A finished app leaves its router to the garbage collector.
 *
 * `RouterProvider` lets go of the router when its scope ends, and
 * `createRouterPlugin` when the app unmounts. A server render reaches neither:
 * there nothing that outlives the app may hold the router (#779, #3166).
 */

import { describe, expect, it, vi } from "vitest";
import {
  createApp,
  createSSRApp,
  defineComponent,
  getCurrentInstance,
  h,
  nextTick,
  ref,
  withDirectives,
} from "vue";
import { renderToString } from "vue/server-renderer";

import { createRouterPlugin } from "../../src/createRouterPlugin";
import { vLink } from "../../src/directives/vLink";
import { RouterProvider } from "../../src/RouterProvider";
import { countAlive, createStressRouter } from "./helpers";

import type { Router } from "@real-router/core";
import type { App, VNode } from "vue";

const APPS = 50;

const link = (): VNode =>
  withDirectives(h("a", "Go"), [[vLink, { name: "route1" }]]);

type MakeApp = typeof createApp;

const setups: { of: string; create: (make: MakeApp, router: Router) => App }[] =
  [
    {
      of: "<RouterProvider>",
      create: (make, router) =>
        make({
          render: () => h(RouterProvider, { router }, { default: link }),
        }),
    },
    {
      of: "createRouterPlugin",
      create: (make, router) =>
        make({ render: link }).use(createRouterPlugin(router)),
    },
  ];

type Create = (typeof setups)[number]["create"];

// Each app and its router are made in a call of its own, so no frame of the
// test holds them once the call returns. Nothing disposes the router: a dropped
// one has to be collectable too.
async function renderToHtml(create: Create): Promise<WeakRef<object>> {
  const router = createStressRouter(5);

  await router.start("/route0");

  await expect(renderToString(create(createSSRApp, router))).resolves.toContain(
    "<a>Go</a>",
  );

  return new WeakRef(router);
}

async function renderOnServer(create: Create): Promise<WeakRef<object>> {
  vi.stubGlobal("document", undefined);

  try {
    return await renderToHtml(create);
  } finally {
    vi.unstubAllGlobals();
  }
}

async function mountAndUnmount(
  create: Create,
  makeApp: MakeApp,
): Promise<WeakRef<object>> {
  const router = createStressRouter(5);
  const host = document.createElement("div");

  await router.start("/route0");

  const app = create(makeApp, router);

  app.mount(host);
  host.querySelector("a")!.click();
  app.unmount();

  return new WeakRef(router);
}

const runs: {
  end: string;
  run: (create: Create) => Promise<WeakRef<object>>;
}[] = [
  { end: "a server render", run: renderOnServer },
  {
    end: "an unmount",
    run: (create) => mountAndUnmount(create, createApp),
  },
  {
    // Vue 3.3 and 3.4 have none.
    end: "an unmount without app.onUnmount",
    run: (create) =>
      mountAndUnmount(create, (root) => {
        const app = createApp(root);

        delete (app as Partial<App>).onUnmount;

        expect(app).not.toHaveProperty("onUnmount");

        return app;
      }),
  },
];

describe("a finished app leaves its router to the garbage collector", () => {
  describe.each(setups)("$of", ({ create }) => {
    it.each(runs)(`${APPS} apps, each after $end`, async ({ run }) => {
      const refs: WeakRef<object>[] = [];

      for (let i = 0; i < APPS; i++) {
        refs.push(await run(create));
      }

      await expect(countAlive(refs)).resolves.toBe(0);
    });
  });

  // A server that fakes the DOM looks like a browser to a guard on `document`.
  it(`<RouterProvider>: ${APPS} apps, each after a render on a server with a document`, async () => {
    const refs: WeakRef<object>[] = [];

    for (let i = 0; i < APPS; i++) {
      refs.push(await renderToHtml(setups[0].create));
    }

    await expect(countAlive(refs)).resolves.toBe(0);
  });

  it(`${APPS} pages of one app, each with a provider of its own, after the last one mounts`, async () => {
    const pages: WeakRef<object>[] = [];
    const current = ref(0);
    const router = createStressRouter(5);

    await router.start("/route0");

    const Page = defineComponent({
      setup() {
        pages.push(new WeakRef(getCurrentInstance()!));

        return () => h(RouterProvider, { router }, { default: link });
      },
    });
    const app = createApp({ render: () => h(Page, { key: current.value }) });

    app.mount(document.createElement("div"));

    while (pages.length < APPS) {
      current.value++;
      await nextTick();
    }

    await expect(countAlive(pages)).resolves.toBe(1);

    app.unmount();
  });

  // The control of the count: the same runs while the test holds the routers.
  it("a router that something still holds is counted", async () => {
    const held: Router[] = [];
    const refs: WeakRef<object>[] = [];

    for (const { run } of runs) {
      refs.push(
        await run((make, router) => {
          held.push(router);

          return setups[0].create(make, router);
        }),
      );
    }

    await expect(countAlive(refs)).resolves.toBe(runs.length);

    held.length = 0;

    await expect(countAlive(refs)).resolves.toBe(0);
  });
});
