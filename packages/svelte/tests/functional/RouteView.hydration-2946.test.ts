import { createRouter } from "@real-router/core";
import { svelte } from "@sveltejs/vite-plugin-svelte";
import { flushSync, hydrate, unmount } from "svelte";
import { describe, expect, it, onTestFinished } from "vitest";
import { createViteServer } from "vitest/node";

import RouteViewPagesTest from "../helpers/RouteViewPagesTest.svelte";

import type { Router } from "@real-router/core";
import type { Component } from "svelte";

const createPagesRouter = (): Router =>
  createRouter(
    [
      { name: "home", path: "/" },
      { name: "about", path: "/about" },
      {
        name: "users",
        path: "/users",
        children: [
          { name: "list", path: "/list" },
          { name: "view", path: "/:id" },
          { name: "edit", path: "/:id/edit" },
        ],
      },
    ],
    { allowNotFound: true },
  );

/**
 * The HTML that a server gives for each path. The config of these tests compiles
 * the components for a browser, so another Vite compiles them for the server.
 */
async function renderOnServer(paths: string[]): Promise<Map<string, string>> {
  const vite = await createViteServer({
    configFile: false,
    logLevel: "error",
    appType: "custom",
    server: { middlewareMode: true, hmr: false, watch: null },
    plugins: [svelte({ configFile: false })],
    ssr: {
      noExternal: true,
      resolve: { conditions: ["@real-router/internal-source"] },
    },
  });

  try {
    const { render } = (await vite.ssrLoadModule("svelte/server")) as {
      render: (
        app: unknown,
        options: { props: object },
      ) => PromiseLike<{ body: string }>;
    };
    const { default: App } = (await vite.ssrLoadModule(
      "/tests/helpers/RouteViewPagesTest.svelte",
    )) as { default: Component };
    const pages = new Map<string, string>();

    for (const path of paths) {
      const router = createPagesRouter();

      await router.start(path);

      const { body } = await render(App, { props: { router } });

      router.stop();
      pages.set(path, body);
    }

    return pages;
  } finally {
    await vite.close();
  }
}

const served = await renderOnServer(["/", "/users/list"]);

/** The app of `path`, over the page of the server. */
async function hydrateAt(path: string) {
  const router = createPagesRouter();
  const target = document.createElement("div");

  target.innerHTML = served.get(path) ?? "";
  document.body.append(target);
  await router.start(path);

  const app = hydrate(RouteViewPagesTest, { target, props: { router } });

  onTestFinished(async () => {
    await unmount(app);
    target.remove();
    router.stop();
  });

  const screen = (): string => {
    flushSync();

    return target.textContent.replaceAll(/\s/g, "");
  };

  return { router, screen };
}

// The branch of the view that holds the server's page closes without the page on
// the screen, when that one has come in its place meanwhile.
describe("a view over the page of the server (#2946)", () => {
  it("shows the 404 alone after a page that has replaced the server's", async () => {
    const { router, screen } = await hydrateAt("/");
    const shown = [screen()];

    await router.navigate("about");
    shown.push(screen());
    router.navigateToNotFound();
    shown.push(screen());

    expect(shown).toStrictEqual(["[home]", "[about]", "[404]"]);
  });

  it.each([
    { to: "users", params: {}, page: "the node's own page", next: "[all]" },
    { to: "users.edit", params: { id: "1" }, page: "no page", next: "" },
  ])(
    "shows $page alone after one that has replaced the server's",
    async ({ to, params, next }) => {
      const { router, screen } = await hydrateAt("/users/list");
      const shown = [screen()];

      await router.navigate("users.view", { id: "1" });
      shown.push(screen());
      await router.navigate(to, params);
      shown.push(screen());

      expect(shown).toStrictEqual([
        "[users[list]]",
        "[users[one]]",
        `[users${next}]`,
      ]);
    },
  );
});
