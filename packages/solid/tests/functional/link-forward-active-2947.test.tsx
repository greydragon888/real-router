import { createRouter } from "@real-router/core";
import { render, screen } from "@solidjs/testing-library";
import { useContext } from "solid-js";
import { describe, expect, it } from "vitest";

// @ts-expect-error - link is used in JSX directives
// eslint-disable-next-line @typescript-eslint/no-unused-vars, sonarjs/unused-import
import { Link, RouterContext, RouterProvider, link } from "@real-router/solid";

import type { Route, Router } from "@real-router/core";

// #2947: every active check Solid renders — the default-props `<Link>`, which
// asks `routeSelector`, the slow-path `<Link>`, `use:link`, and the public
// `routeSelector` itself — answers what `router.isActiveRoute` answers with the
// same arguments. A link to a forwarding route lights on the page it lands on
// (#1573), and a link to a route with `defaultParams` points at the defaults
// (#1549).

const routes: Route[] = [
  { name: "home", path: "/", forwardTo: "dashboard" },
  {
    name: "dashboard",
    path: "/dashboard",
    children: [{ name: "stats", path: "/stats" }],
  },
  { name: "settings", path: "/settings" },
  { name: "page", path: "/page/:id", defaultParams: { id: "1" } },
];

type Step = readonly [label: string, run: (router: Router) => unknown];

const WALK: readonly Step[] = [
  ["dashboard", (router) => router.navigate("dashboard")],
  ["dashboard.stats", (router) => router.navigate("dashboard.stats")],
  ["settings", (router) => router.navigate("settings")],
  ["home, forwarded to dashboard", (router) => router.navigate("home")],
  ["page 7", (router) => router.navigate("page", { id: "7" })],
  ["page 1", (router) => router.navigate("page", { id: "1" })],
  ["settings again", (router) => router.navigate("settings")],
];

function SelectorProbe(props: Readonly<{ routeName: string; testId: string }>) {
  const context = useContext(RouterContext);

  return (
    <span
      data-testid={props.testId}
      data-active={String(context?.routeSelector(props.routeName))}
    />
  );
}

function Page() {
  return (
    <>
      <Link routeName="home" data-testid="fast">
        Home
      </Link>
      <Link routeName="home" activeStrict data-testid="strict">
        Home
      </Link>
      <Link routeName="home" ignoreQueryParams={false} data-testid="query">
        Home
      </Link>
      <a
        use:link={{ routeName: "home", activeClassName: "active" }}
        data-testid="directive"
      >
        Home
      </a>
      <Link routeName="page" data-testid="page">
        Page
      </Link>
      <SelectorProbe routeName="home" testId="selector" />
      <Link routeName="settings" data-testid="link-control">
        Settings
      </Link>
      <SelectorProbe routeName="settings" testId="selector-control" />
    </>
  );
}

interface Checked {
  readonly testId: string;
  readonly what: string;
  readonly core: (router: Router) => boolean;
}

const CHECKED: readonly Checked[] = [
  {
    testId: "fast",
    what: "<Link> with default props (routeSelector)",
    core: (router) => router.isActiveRoute("home"),
  },
  {
    testId: "strict",
    what: "<Link activeStrict>",
    core: (router) => router.isActiveRoute("home", undefined, undefined, true),
  },
  {
    testId: "query",
    what: "<Link ignoreQueryParams={false}>",
    core: (router) =>
      router.isActiveRoute("home", undefined, undefined, false, false),
  },
  {
    testId: "directive",
    what: "use:link",
    core: (router) => router.isActiveRoute("home"),
  },
  {
    testId: "page",
    what: "<Link> to a route with defaultParams",
    core: (router) => router.isActiveRoute("page"),
  },
  {
    testId: "selector",
    what: "RouterContext's routeSelector",
    core: (router) => router.isActiveRoute("home"),
  },
];

type Trace = [step: string, active: boolean][];

function isLit(testId: string): boolean {
  const element = screen.getByTestId(testId);

  return testId.startsWith("selector")
    ? element.dataset.active === "true"
    : element.classList.contains("active");
}

async function walk(
  checked: Checked,
  mount: "after start" | "before start",
): Promise<{ dom: Trace; core: Trace }> {
  const router = createRouter(routes);
  const dom: Trace = [];
  const core: Trace = [];

  const record = (step: string): void => {
    dom.push([step, isLit(checked.testId)]);
    core.push([step, checked.core(router)]);
  };

  const mountPage = (): void => {
    render(() => (
      <RouterProvider router={router}>
        <Page />
      </RouterProvider>
    ));
  };

  if (mount === "before start") {
    mountPage();
    // Not `/dashboard`: the walk opens with that navigation.
    await router.start("/dashboard/stats");
    record("start on /dashboard/stats");
  } else {
    await router.start("/settings");
    mountPage();
    record("start on /settings");
  }

  for (const [step, run] of WALK) {
    await run(router);
    record(step);
  }

  router.stop();

  return { dom, core };
}

const CELLS = CHECKED.flatMap((checked) =>
  (["after start", "before start"] as const).map((mount) => ({
    checked,
    mount,
  })),
);

describe("Solid's active checks answer what router.isActiveRoute answers (#2947)", () => {
  it.each(CELLS)(
    "$checked.what, mounted $mount",
    async ({ checked, mount }) => {
      const { dom, core } = await walk(checked, mount);

      expect(dom).toStrictEqual(core);
    },
  );

  // The cells read a class and a data attribute; this shows each reader works
  // on a link the current code lights, so a dark cell above is the verdict,
  // not a reader that never ran.
  it("the readers see a lit link, use:link writes its href (controls)", async () => {
    const router = createRouter(routes);

    await router.start("/settings");
    render(() => (
      <RouterProvider router={router}>
        <Page />
      </RouterProvider>
    ));

    expect({
      link: isLit("link-control"),
      selector: isLit("selector-control"),
      directiveHref: screen.getByTestId("directive").hasAttribute("href"),
    }).toStrictEqual({ link: true, selector: true, directiveHref: true });

    router.stop();
  });

  it("the walk lights the forwarding link and darkens it again (core)", async () => {
    const { core } = await walk(CHECKED[0], "after start");

    expect(new Set(core.map(([, active]) => active))).toStrictEqual(
      new Set([true, false]),
    );
  });
});
