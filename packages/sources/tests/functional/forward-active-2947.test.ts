import { createRouter } from "@real-router/core";
import { describe, expect, it } from "vitest";

import { createActiveRouteSource, createActiveSource } from "../../src";

import type { RouterSource } from "../../src";
import type { Route, Router } from "@real-router/core";

// #2947: the flag behind a `<Link>` is `router.isActiveRoute` asked with the
// link's own arguments. Core answers a link to a forwarding route for the page
// it lands on (#1573) and builds the target with the route's defaults (#1549),
// so a comparison of route NAMES answers a different question. Every cell walks
// a fresh router through the same navigations and compares the source with
// core at every step.

const routes: Route[] = [
  { name: "home", path: "/", forwardTo: "dashboard" },
  {
    name: "dashboard",
    path: "/dashboard",
    children: [{ name: "stats", path: "/stats" }],
  },
  { name: "settings", path: "/settings" },
  {
    name: "users",
    path: "/users",
    forwardTo: "users.list",
    children: [
      { name: "list", path: "/list" },
      { name: "profile", path: "/profile" },
      { name: "old", path: "/old", forwardTo: "users.list" },
    ],
  },
  { name: "chainA", path: "/a", forwardTo: "chainB" },
  { name: "chainB", path: "/b", forwardTo: "dashboard.stats" },
  {
    name: "landing",
    path: "/landing",
    forwardTo: () => "admin",
  },
  { name: "admin", path: "/admin" },
  { name: "user", path: "/user" },
  { name: "items", path: "/items/:id" },
  {
    name: "latest",
    path: "/latest",
    forwardTo: "items",
    defaultParams: { id: "1" },
  },
  { name: "page", path: "/page/:id", defaultParams: { id: "1" } },
  {
    name: "section",
    path: "/s/:tab",
    defaultParams: { tab: "a" },
    children: [{ name: "item", path: "/:id" }],
  },
];

type Step = readonly [label: string, run: (router: Router) => unknown];

const WALK: readonly Step[] = [
  ["dashboard", (router) => router.navigate("dashboard")],
  ["dashboard.stats", (router) => router.navigate("dashboard.stats")],
  ["settings", (router) => router.navigate("settings")],
  ["home, forwarded to dashboard", (router) => router.navigate("home")],
  [
    "users.old, forwarded to users.list",
    (router) => router.navigate("users.old"),
  ],
  ["users.profile", (router) => router.navigate("users.profile")],
  [
    "chainA, forwarded to dashboard.stats",
    (router) => router.navigate("chainA"),
  ],
  ["landing, forwarded to admin", (router) => router.navigate("landing")],
  ["items 1", (router) => router.navigate("items", { id: "1" })],
  ["items 7", (router) => router.navigate("items", { id: "7" })],
  ["latest, forwarded to items 1", (router) => router.navigate("latest")],
  ["page 7", (router) => router.navigate("page", { id: "7" })],
  ["page 1", (router) => router.navigate("page", { id: "1" })],
  [
    "section b/5",
    (router) => router.navigate("section.item", { tab: "b", id: "5" }),
  ],
  [
    "section a/5",
    (router) => router.navigate("section.item", { tab: "a", id: "5" }),
  ],
  ["settings again", (router) => router.navigate("settings")],
];

interface LinkCase {
  readonly name: string;
  readonly shape: string;
}

const LINKS: readonly LinkCase[] = [
  { name: "home", shape: "forwards outside its own subtree" },
  { name: "users.old", shape: "forwards to a sibling" },
  { name: "chainA", shape: "forwards through a second hop" },
  { name: "landing", shape: "forwards to the route a callback picks" },
  { name: "latest", shape: "forwards with the source's defaultParams" },
  { name: "page", shape: "has no forwardTo, declares defaultParams" },
  { name: "section", shape: "is an ancestor that declares defaultParams" },
  { name: "users", shape: "forwards to its own child (control)" },
];

interface ActivePath {
  readonly label: string;
  readonly build: (router: Router, name: string) => RouterSource<boolean>;
  readonly core: (router: Router, name: string) => boolean;
}

const PATHS: readonly ActivePath[] = [
  {
    label: "default options (the shared selector)",
    build: (router, name) =>
      createActiveSource(
        router,
        name,
        undefined,
        undefined,
        false,
        true,
        undefined,
      ),
    core: (router, name) => router.isActiveRoute(name),
  },
  {
    label: "createActiveRouteSource with default options",
    build: (router, name) => createActiveRouteSource(router, name),
    core: (router, name) => router.isActiveRoute(name),
  },
  {
    label: "strict",
    build: (router, name) =>
      createActiveSource(
        router,
        name,
        undefined,
        undefined,
        true,
        true,
        undefined,
      ),
    core: (router, name) =>
      router.isActiveRoute(name, undefined, undefined, true),
  },
  {
    label: "ignoreQueryParams: false",
    build: (router, name) =>
      createActiveSource(
        router,
        name,
        undefined,
        undefined,
        false,
        false,
        undefined,
      ),
    core: (router, name) =>
      router.isActiveRoute(name, undefined, undefined, false, false),
  },
  {
    label: 'hash ""',
    build: (router, name) =>
      createActiveSource(router, name, undefined, undefined, false, true, ""),
    // No URL plugin claims `url`, so `""` matches whenever the route does.
    core: (router, name) => router.isActiveRoute(name),
  },
];

type Trace = [step: string, active: boolean][];

interface Walked {
  readonly source: Trace;
  readonly core: Trace;
}

async function walk(
  path: ActivePath,
  name: string,
  subscribe: "after start" | "before start",
): Promise<Walked> {
  const router = createRouter(routes);
  const walked: Walked = { source: [], core: [] };
  let source: RouterSource<boolean> | undefined;

  const record = (step: string): void => {
    walked.source.push([step, source?.getSnapshot() ?? false]);
    walked.core.push([step, path.core(router, name)]);
  };

  const connect = (): void => {
    source = path.build(router, name);
    source.subscribe(() => {});
  };

  if (subscribe === "before start") {
    connect();
    // Not `/dashboard`: the walk opens with that navigation.
    await router.start("/dashboard/stats");
    record("start on /dashboard/stats");
  } else {
    await router.start("/settings");
    connect();
    record("start on /settings");
  }

  for (const [step, run] of WALK) {
    await run(router);
    record(step);
  }

  router.stop();

  return walked;
}

const CELLS = PATHS.flatMap((path) =>
  LINKS.flatMap((link) =>
    (["after start", "before start"] as const).map((subscribe) => ({
      path,
      link,
      subscribe,
    })),
  ),
);

describe("a <Link>'s active flag is router.isActiveRoute with the link's arguments (#2947)", () => {
  it.each(CELLS)(
    "$path.label — $link.name $link.shape, subscribed $subscribe",
    async ({ path, link, subscribe }) => {
      const { source, core } = await walk(path, link.name, subscribe);

      expect(source).toStrictEqual(core);
    },
  );

  // The cells above compare two traces; this keeps the default-arguments path
  // from comparing two constant ones: core lights every case at some step of
  // the walk and darkens it at another. It walks that path only, and on others a
  // cell may compare two all-false traces (`strict` keeps `section` dark
  // throughout).
  it.each(LINKS)(
    "the walk lights $name and darkens it again (core, default arguments)",
    async ({ name }) => {
      const { core } = await walk(PATHS[0], name, "after start");

      expect(new Set(core.map(([, active]) => active))).toStrictEqual(
        new Set([true, false]),
      );
    },
  );
});
