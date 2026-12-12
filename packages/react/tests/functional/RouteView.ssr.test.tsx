import { createRouter } from "@real-router/core";
import { act, screen } from "@testing-library/react";
import { Activity } from "react";
import { hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { describe, it, expect } from "vitest";

import { RouteView, RouterProvider } from "@real-router/react";

import type { Router } from "@real-router/core";
import type { ReactElement } from "react";
import type { Root } from "react-dom/client";

const routes = [
  { name: "home", path: "/" },
  {
    name: "users",
    path: "/users",
    children: [{ name: "profile", path: "/:id" }],
  },
];

function createAppRouter(): Router {
  return createRouter(routes, { allowNotFound: true });
}

function app(router: Router, keepAlive: boolean): ReactElement {
  return (
    <RouterProvider router={router}>
      <RouteView nodeName="">
        <RouteView.Match segment="home">
          <main>home</main>
        </RouteView.Match>
        <RouteView.Match segment="users" keepAlive={keepAlive}>
          <main>users</main>
        </RouteView.Match>
        <RouteView.NotFound>
          <main>not found</main>
        </RouteView.NotFound>
      </RouteView>
    </RouterProvider>
  );
}

async function renderOnServer(
  path: string,
  keepAlive: boolean,
): Promise<string> {
  const router = createAppRouter();

  await router.start(path);

  try {
    return renderToString(app(router, keepAlive));
  } finally {
    router.dispose();
  }
}

describe("RouteView — server render", () => {
  describe("renderToString", () => {
    it("renders the active match", async () => {
      const view = await renderOnServer("/users/42", false);

      expect(view).toBe("<main>users</main>");
    });

    it("renders a keepAlive match's children inside Activity's markup", async () => {
      const view = await renderOnServer("/users/42", true);

      expect(view).toContain("<main>users</main>");
      expect(view).toBe(
        renderToString(
          <Activity mode="visible">
            <main>users</main>
          </Activity>,
        ),
      );
    });

    it("leaves out a keepAlive match the router has left before the render", async () => {
      const router = createAppRouter();

      await router.start("/users/42");
      await router.navigate("home");

      const view = renderToString(app(router, true));

      router.dispose();

      expect(view).toBe("<main>home</main>");
    });

    it("renders RouteView.NotFound for a URL no route matches", async () => {
      const view = await renderOnServer("/nope", false);

      expect(view).toBe("<main>not found</main>");
    });
  });

  describe("renderToString → hydrateRoot", () => {
    it("hydrates a keepAlive match in place and keeps the hydrated node once the router leaves it", async () => {
      const container = document.createElement("div");

      document.body.append(container);
      container.innerHTML = await renderOnServer("/users/42", true);

      const serverNode = screen.getByRole("main");
      const recoverableErrors: unknown[] = [];
      const router = createAppRouter();

      await router.start("/users/42");

      let root!: Root;

      await act(async () => {
        root = hydrateRoot(container, app(router, true), {
          onRecoverableError: (error) => {
            recoverableErrors.push(error);
          },
        });
      });

      expect(recoverableErrors).toStrictEqual([]);
      expect(serverNode).toHaveTextContent("users");
      expect(screen.getByRole("main")).toBe(serverNode);

      await act(async () => {
        await router.navigate("home");
      });

      expect(serverNode).toBeInTheDocument();
      expect(serverNode).not.toBeVisible();
      expect(screen.getByRole("main")).toHaveTextContent("home");

      root.unmount();
      container.remove();
      router.dispose();
    });
  });
});
