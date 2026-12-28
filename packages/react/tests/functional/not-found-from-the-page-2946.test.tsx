import { createRouter, UNKNOWN_ROUTE } from "@real-router/core";
import { act, render, screen } from "@testing-library/react";
import { useEffect, useState } from "react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
  RouterProvider,
  RouteView,
  useRoute,
  useRouteNode,
  useRouter,
} from "@real-router/react";

import type { Router } from "@real-router/core";
import type { FC } from "react";

// The URL matches a route, and its page learns from an API that there is
// nothing behind it: the page calls `navigateToNotFound()`, which shows the
// 404 at the same URL (#2946).

let answerMissing: () => void;

// `true` once the API has answered 404 for the page's record.
function useMissing(): boolean {
  const [missing, setMissing] = useState(false);

  useEffect(() => {
    answerMissing = () => {
      setMissing(true);
    };
  }, []);

  return missing;
}

const NotFound: FC = () => {
  const { route } = useRoute();

  return <p>no page, from {route.transition.from}</p>;
};

// Calls the door from its render.
const ItemPage: FC = () => {
  const router = useRouter();

  useRoute();

  if (useMissing()) {
    router.navigateToNotFound();

    return <p>missing</p>;
  }

  return <p>item</p>;
};

const RootSwitch: FC = () => {
  const { route } = useRouteNode("");

  return route?.name === UNKNOWN_ROUTE ? <NotFound /> : <ItemPage />;
};

const View: FC<{ keepAlive?: boolean }> = ({ keepAlive = false }) => (
  <RouteView nodeName="">
    <RouteView.Match segment="items" keepAlive={keepAlive}>
      <ItemPage />
    </RouteView.Match>
    <RouteView.NotFound>
      <NotFound />
    </RouteView.NotFound>
  </RouteView>
);

// Stays mounted while the 404 is shown, and shows it itself.
const Layout: FC = () => {
  const router = useRouter();
  const { route } = useRoute();
  const missing = useMissing();

  useEffect(() => {
    if (missing) {
      router.navigateToNotFound();
    }
  }, [missing, route, router]);

  return missing ? <NotFound /> : <p>item</p>;
};

describe("a page that finds its own record missing (#2946)", () => {
  let router: Router;

  beforeEach(async () => {
    router = createRouter(
      [
        { name: "home", path: "/" },
        { name: "items", path: "/items/:id" },
      ],
      { allowNotFound: true },
    );
    await router.start("/items/7");

    let commits = 0;

    router.subscribe(() => {
      commits += 1;

      // A page that every commit renders and that commits again would hang the
      // cell: on a stopped router its next call throws.
      if (commits === 20) {
        router.stop();
      }
    });
  });

  afterEach(() => {
    router.dispose();
  });

  // `kept`: how many item pages stay mounted behind the 404.
  it.each<{ through: string; App: FC; kept: number }>([
    { through: "a root switch on UNKNOWN_ROUTE", App: RootSwitch, kept: 0 },
    { through: "RouteView", App: View, kept: 0 },
    {
      through: "RouteView that keeps the page mounted",
      App: () => <View keepAlive />,
      kept: 1,
    },
    {
      through: "a layout whose effect follows the route",
      App: Layout,
      kept: 0,
    },
  ])("shows the 404 through $through", ({ App, kept }) => {
    render(
      <RouterProvider router={router}>
        <App />
      </RouterProvider>,
    );

    expect(screen.getByText("item")).toBeInTheDocument();

    act(() => {
      answerMissing();
    });

    expect(screen.getByText("no page, from items")).toBeInTheDocument();
    expect(screen.queryAllByText("missing")).toHaveLength(kept);
    expect(router.isActive()).toBe(true);
    expect(router.getState()?.path).toBe("/items/7");
  });
});
