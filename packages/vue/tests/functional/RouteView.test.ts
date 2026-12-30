import { browserPluginFactory } from "@real-router/browser-plugin";
import { createRouter } from "@real-router/core";
import { getRoutesApi } from "@real-router/core/api";
import { mount, flushPromises } from "@vue/test-utils";
import { describe, beforeEach, afterEach, it, expect, vi } from "vitest";
import { Fragment, Transition, defineComponent, h } from "vue";

import { RouterProvider, RouteView, useRoute } from "@real-router/vue";

import { createTestRouterWithADefaultRouter } from "../helpers";

import type { Router } from "@real-router/core";

function mountRouteView(router: Router, routeViewVNode: unknown) {
  return mount(
    defineComponent({
      setup: () => () =>
        h(RouterProvider, { router }, { default: () => routeViewVNode }),
    }),
  );
}

describe("RouteView", () => {
  let router: Router;

  beforeEach(() => {
    router = createTestRouterWithADefaultRouter();
  });

  afterEach(() => {
    router.stop();
  });

  describe("Segment matching", () => {
    it("should render matched Match", async () => {
      await router.start("/users/list");

      const wrapper = mountRouteView(
        router,
        h(
          RouteView,
          { nodeName: "" },
          {
            default: () =>
              h(
                RouteView.Match,
                { segment: "users" },
                {
                  default: () => h("div", { "data-testid": "users" }, "Users"),
                },
              ),
          },
        ),
      );

      expect(wrapper.find("[data-testid='users']").exists()).toBe(true);
      expect(wrapper.find("[data-testid='users']").text()).toBe("Users");
    });

    it("should return null if no match", async () => {
      await router.start("/about");

      const wrapper = mountRouteView(
        router,
        h(
          RouteView,
          { nodeName: "" },
          {
            default: () =>
              h(
                RouteView.Match,
                { segment: "users" },
                {
                  default: () => h("div", { "data-testid": "users" }, "Users"),
                },
              ),
          },
        ),
      );

      expect(wrapper.find("[data-testid='users']").exists()).toBe(false);
    });

    it("should support exact matching — matches exact route only", async () => {
      await router.start("/users");

      const wrapper = mountRouteView(
        router,
        h(
          RouteView,
          { nodeName: "" },
          {
            default: () =>
              h(
                RouteView.Match,
                { segment: "users", exact: true },
                {
                  default: () =>
                    h("div", { "data-testid": "users-exact" }, "Users Exact"),
                },
              ),
          },
        ),
      );

      expect(wrapper.find("[data-testid='users-exact']").exists()).toBe(true);
    });

    it("should support exact matching — does not match descendants", async () => {
      await router.start("/users/list");

      const wrapper = mountRouteView(
        router,
        h(
          RouteView,
          { nodeName: "" },
          {
            default: () =>
              h(
                RouteView.Match,
                { segment: "users", exact: true },
                {
                  default: () =>
                    h("div", { "data-testid": "users-exact" }, "Users Exact"),
                },
              ),
          },
        ),
      );

      expect(wrapper.find("[data-testid='users-exact']").exists()).toBe(false);
    });

    it("should support startsWith matching by default", async () => {
      await router.start("/users/list");

      const wrapper = mountRouteView(
        router,
        h(
          RouteView,
          { nodeName: "" },
          {
            default: () =>
              h(
                RouteView.Match,
                { segment: "users" },
                {
                  default: () => h("div", { "data-testid": "users" }, "Users"),
                },
              ),
          },
        ),
      );

      expect(wrapper.find("[data-testid='users']").exists()).toBe(true);
    });

    it("should render first Match on multiple matches", async () => {
      await router.start("/users/list");

      const wrapper = mountRouteView(
        router,
        h(
          RouteView,
          { nodeName: "" },
          {
            default: () => [
              h(
                RouteView.Match,
                { segment: "users" },
                {
                  default: () => h("div", { "data-testid": "first" }, "First"),
                },
              ),
              h(
                RouteView.Match,
                { segment: "users" },
                {
                  default: () =>
                    h("div", { "data-testid": "second" }, "Second"),
                },
              ),
            ],
          },
        ),
      );

      expect(wrapper.find("[data-testid='first']").exists()).toBe(true);
      expect(wrapper.find("[data-testid='second']").exists()).toBe(false);
    });

    it("should correctly build fullSegmentName for nested RouteView", async () => {
      await router.start("/users/list");

      const wrapper = mountRouteView(
        router,
        h(
          RouteView,
          { nodeName: "users" },
          {
            default: () => [
              h(
                RouteView.Match,
                { segment: "list" },
                {
                  default: () =>
                    h("div", { "data-testid": "users-list" }, "List"),
                },
              ),
              h(
                RouteView.Match,
                { segment: "view" },
                {
                  default: () =>
                    h("div", { "data-testid": "users-view" }, "View"),
                },
              ),
            ],
          },
        ),
      );

      expect(wrapper.find("[data-testid='users-list']").exists()).toBe(true);
      expect(wrapper.find("[data-testid='users-view']").exists()).toBe(false);

      await router.navigate("users.view", { id: "1" });
      await flushPromises();

      expect(wrapper.find("[data-testid='users-list']").exists()).toBe(false);
      expect(wrapper.find("[data-testid='users-view']").exists()).toBe(true);
    });

    it("should be dot-boundary safe", async () => {
      getRoutesApi(router).add([
        {
          name: "users2",
          path: "/users2",
          children: [{ name: "list", path: "/list" }],
        },
      ]);

      await router.start("/users2/list");

      const wrapper = mountRouteView(
        router,
        h(
          RouteView,
          { nodeName: "" },
          {
            default: () =>
              h(
                RouteView.Match,
                { segment: "users" },
                {
                  default: () => h("div", { "data-testid": "users" }, "Users"),
                },
              ),
          },
        ),
      );

      expect(wrapper.find("[data-testid='users']").exists()).toBe(false);
    });

    // Review §5.8 — leading-dot segment must NOT match. `isSegmentMatch`
    // delegates to `startsWithSegment(routeName, fullSegmentName)`, which
    // applies segment-boundary rules. A leading "." in `segment` makes
    // the boundary check fail on every route (e.g. ".users" never
    // matches "users.list" because the routeName starts with "u", not
    // ".u"). Lock as a regression — the alternative would be a silent
    // substring confusion bug.
    it("Match with leading-dot segment ('.users') never matches (segment-boundary rule)", async () => {
      await router.start("/users/list");

      const wrapper = mountRouteView(
        router,
        h(
          RouteView,
          { nodeName: "" },
          {
            default: () =>
              h(
                RouteView.Match,
                { segment: ".users" },
                {
                  default: () =>
                    h("div", { "data-testid": "dot-users" }, "Dot Users"),
                },
              ),
          },
        ),
      );

      // ".users" starts with a dot; startsWithSegment refuses to match
      // since routeName "users.list" does not begin with ".users".
      expect(wrapper.find("[data-testid='dot-users']").exists()).toBe(false);
    });
  });

  describe("Self", () => {
    it("renders Self when active === nodeName (no descendant active)", async () => {
      await router.start("/users");

      const wrapper = mountRouteView(
        router,
        h(
          RouteView,
          { nodeName: "users" },
          {
            default: () => [
              h(
                RouteView.Self,
                {},
                {
                  default: () =>
                    h("div", { "data-testid": "users-self" }, "Self"),
                },
              ),
              h(
                RouteView.Match,
                { segment: "view" },
                {
                  default: () => h("div", { "data-testid": "users-view" }, "V"),
                },
              ),
            ],
          },
        ),
      );

      expect(wrapper.find("[data-testid='users-self']").exists()).toBe(true);
      expect(wrapper.find("[data-testid='users-view']").exists()).toBe(false);
    });

    it("does not render Self when descendant Match is active", async () => {
      await router.start("/users/list");

      const wrapper = mountRouteView(
        router,
        h(
          RouteView,
          { nodeName: "users" },
          {
            default: () => [
              h(
                RouteView.Self,
                {},
                {
                  default: () =>
                    h("div", { "data-testid": "users-self" }, "Self"),
                },
              ),
              h(
                RouteView.Match,
                { segment: "list" },
                {
                  default: () => h("div", { "data-testid": "users-list" }, "L"),
                },
              ),
            ],
          },
        ),
      );

      expect(wrapper.find("[data-testid='users-list']").exists()).toBe(true);
      expect(wrapper.find("[data-testid='users-self']").exists()).toBe(false);
    });

    it("first <Self> wins when multiple are provided", async () => {
      await router.start("/users");

      const wrapper = mountRouteView(
        router,
        h(
          RouteView,
          { nodeName: "users" },
          {
            default: () => [
              h(
                RouteView.Self,
                {},
                {
                  default: () =>
                    h("div", { "data-testid": "users-self-first" }, "First"),
                },
              ),
              h(
                RouteView.Self,
                {},
                {
                  default: () =>
                    h("div", { "data-testid": "users-self-second" }, "Second"),
                },
              ),
            ],
          },
        ),
      );

      expect(wrapper.find("[data-testid='users-self-first']").exists()).toBe(
        true,
      );
      expect(wrapper.find("[data-testid='users-self-second']").exists()).toBe(
        false,
      );
    });

    it("should render Self, not NotFound, when active === nodeName", async () => {
      await router.start("/users");

      const wrapper = mountRouteView(
        router,
        h(
          RouteView,
          { nodeName: "users" },
          {
            default: () => [
              h(
                RouteView.Self,
                {},
                {
                  default: () => h("div", { "data-testid": "users-self" }, "S"),
                },
              ),
              h(
                RouteView.NotFound,
                {},
                {
                  default: () =>
                    h("div", { "data-testid": "not-found" }, "404"),
                },
              ),
            ],
          },
        ),
      );

      expect(wrapper.find("[data-testid='users-self']").exists()).toBe(true);
      expect(wrapper.find("[data-testid='not-found']").exists()).toBe(false);
    });

    it("does not render Self when active is unrelated leaf with no Match", async () => {
      await router.start("/users/list");

      const wrapper = mountRouteView(
        router,
        h(
          RouteView,
          { nodeName: "users" },
          {
            default: () =>
              h(
                RouteView.Self,
                {},
                {
                  default: () => h("div", { "data-testid": "users-self" }, "S"),
                },
              ),
          },
        ),
      );

      expect(wrapper.find("[data-testid='users-self']").exists()).toBe(false);
    });
  });

  describe("NotFound", () => {
    let notFoundRouter: Router;

    beforeEach(() => {
      notFoundRouter = createRouter(
        [
          { name: "test", path: "/" },
          { name: "home", path: "/home" },
          {
            name: "users",
            path: "/users",
            children: [{ name: "list", path: "/list" }],
          },
        ],
        {
          defaultRoute: "test",
          allowNotFound: true,
        },
      );
      notFoundRouter.usePlugin(browserPluginFactory({}));
    });

    afterEach(() => {
      notFoundRouter.stop();
    });

    it("should render NotFound for UNKNOWN_ROUTE", async () => {
      await notFoundRouter.start("/non-existent-path");

      const wrapper = mountRouteView(
        notFoundRouter,
        h(
          RouteView,
          { nodeName: "" },
          {
            default: () => [
              h(
                RouteView.Match,
                { segment: "users" },
                {
                  default: () => h("div", { "data-testid": "users" }, "Users"),
                },
              ),
              h(RouteView.NotFound, null, {
                default: () =>
                  h("div", { "data-testid": "not-found" }, "Not Found"),
              }),
            ],
          },
        ),
      );

      expect(wrapper.find("[data-testid='users']").exists()).toBe(false);
      expect(wrapper.find("[data-testid='not-found']").exists()).toBe(true);
    });

    it("should render NotFound at the URL of the page that calls navigateToNotFound()", async () => {
      await notFoundRouter.start("/users/list");

      const wrapper = mountRouteView(
        notFoundRouter,
        h(
          RouteView,
          { nodeName: "" },
          {
            default: () => [
              h(
                RouteView.Match,
                { segment: "users" },
                {
                  default: () => h("div", { "data-testid": "users" }, "Users"),
                },
              ),
              h(RouteView.NotFound, null, {
                default: () =>
                  h("div", { "data-testid": "not-found" }, "Not Found"),
              }),
            ],
          },
        ),
      );

      expect(wrapper.find("[data-testid='users']").exists()).toBe(true);

      notFoundRouter.navigateToNotFound();
      await flushPromises();

      expect(notFoundRouter.getState()?.path).toBe("/users/list");
      expect(wrapper.find("[data-testid='users']").exists()).toBe(false);
      expect(wrapper.find("[data-testid='not-found']").exists()).toBe(true);
    });

    // The node of such a view is the 404's own, and no segment is under that one.
    it.each([
      { at: "the page's own URL", path: undefined },
      { at: "an unknown URL", path: "/nowhere" },
    ])(
      "should render NotFound at $at in a view keyed by the section it shows",
      async ({ path }) => {
        await notFoundRouter.start("/users/list");

        const Section = defineComponent({
          setup() {
            const { route } = useRoute();

            return () => {
              const nodeName = route.value.name.replace(/\..*/, "");

              return h(
                RouteView,
                { key: nodeName, nodeName },
                {
                  default: () => [
                    h(
                      RouteView.Match,
                      { segment: "list" },
                      {
                        default: () =>
                          h("div", { "data-testid": "list" }, "List"),
                      },
                    ),
                    h(RouteView.NotFound, null, {
                      default: () =>
                        h("div", { "data-testid": "not-found" }, "Not Found"),
                    }),
                  ],
                },
              );
            };
          },
        });

        const wrapper = mountRouteView(notFoundRouter, h(Section));

        expect(wrapper.find("[data-testid='list']").exists()).toBe(true);

        notFoundRouter.navigateToNotFound(path);
        await flushPromises();

        expect(wrapper.find("[data-testid='list']").exists()).toBe(false);
        expect(wrapper.find("[data-testid='not-found']").exists()).toBe(true);
      },
    );

    // The 404 is the node of such a view, so its Self could fire there as well.
    it.each([
      {
        has: "a Self and a NotFound",
        markers: () => [
          h(RouteView.Self, null, { default: () => h("p", "index") }),
          h(RouteView.NotFound, null, { default: () => h("p", "404") }),
        ],
        shows: "404",
      },
      {
        has: "a Self and an empty NotFound",
        markers: () => [
          h(RouteView.Self, null, { default: () => h("p", "index") }),
          h(RouteView.NotFound),
        ],
        shows: "",
      },
      {
        has: "a Self alone",
        markers: () => [
          h(RouteView.Self, null, { default: () => h("p", "index") }),
        ],
        shows: "index",
      },
    ])(
      "should render '$shows' on a 404 in a view keyed by the section it shows and that has $has",
      async ({ markers, shows }) => {
        await notFoundRouter.start("/users");

        const Section = defineComponent({
          setup() {
            const { route } = useRoute();

            return () => {
              const nodeName = route.value.name.replace(/\..*/, "");

              return h(
                RouteView,
                { key: nodeName, nodeName },
                {
                  default: () => [
                    ...markers(),
                    h(
                      RouteView.Match,
                      { segment: "list" },
                      { default: () => h("p", "list") },
                    ),
                  ],
                },
              );
            };
          },
        });

        const wrapper = mountRouteView(notFoundRouter, h(Section));

        expect(wrapper.text()).toBe("index");

        notFoundRouter.navigateToNotFound("/nowhere");
        await flushPromises();

        expect(wrapper.text()).toBe(shows);

        await notFoundRouter.navigate("users");
        await flushPromises();

        expect(wrapper.text()).toBe("index");
      },
    );

    it("should not render NotFound for regular routes without match", async () => {
      await router.start("/about");

      const wrapper = mountRouteView(
        router,
        h(
          RouteView,
          { nodeName: "" },
          {
            default: () => [
              h(
                RouteView.Match,
                { segment: "users" },
                {
                  default: () => h("div", { "data-testid": "users" }, "Users"),
                },
              ),
              h(RouteView.NotFound, null, {
                default: () =>
                  h("div", { "data-testid": "not-found" }, "Not Found"),
              }),
            ],
          },
        ),
      );

      expect(wrapper.find("[data-testid='users']").exists()).toBe(false);
      expect(wrapper.find("[data-testid='not-found']").exists()).toBe(false);
    });
  });

  describe("Children handling", () => {
    it("should ignore non-Match/non-NotFound children", async () => {
      await router.start("/users/list");

      const wrapper = mountRouteView(
        router,
        h(
          RouteView,
          { nodeName: "" },
          {
            default: () => [
              "some string",
              h("div", { "data-testid": "random" }, "Random"),
              null,
              h(
                RouteView.Match,
                { segment: "users" },
                {
                  default: () => h("div", { "data-testid": "users" }, "Users"),
                },
              ),
            ],
          },
        ),
      );

      expect(wrapper.find("[data-testid='users']").exists()).toBe(true);
    });

    it("renders nothing when the RouteView has no default slot", async () => {
      await router.start("/users/list");

      const wrapper = mountRouteView(router, h(RouteView, { nodeName: "" }));

      expect(wrapper.html()).toBe("");
    });

    it("renders nothing when the default slot returns null", async () => {
      await router.start("/users/list");

      const wrapper = mountRouteView(
        router,
        h(RouteView, { nodeName: "" }, { default: () => null }),
      );

      expect(wrapper.html()).toBe("");
    });

    it("finds a Match nested in arrays", async () => {
      await router.start("/users/list");

      const wrapper = mountRouteView(
        router,
        h(
          RouteView,
          { nodeName: "" },
          {
            default: () => [
              [
                [
                  h(
                    RouteView.Match,
                    { segment: "users" },
                    {
                      default: () =>
                        h("div", { "data-testid": "users" }, "Users"),
                    },
                  ),
                ],
              ],
            ],
          },
        ),
      );

      expect(wrapper.find("[data-testid='users']").exists()).toBe(true);
    });

    it("skips an empty Fragment among the children", async () => {
      await router.start("/users/list");

      const wrapper = mountRouteView(
        router,
        h(
          RouteView,
          { nodeName: "" },
          {
            default: () => [
              h(Fragment),
              h(
                RouteView.Match,
                { segment: "users" },
                {
                  default: () => h("div", { "data-testid": "users" }, "Users"),
                },
              ),
            ],
          },
        ),
      );

      expect(wrapper.find("[data-testid='users']").exists()).toBe(true);
    });

    it("should support Match wrapped in Fragment", async () => {
      await router.start("/users/list");

      const wrapper = mountRouteView(
        router,
        h(
          RouteView,
          { nodeName: "" },
          {
            default: () =>
              h(Fragment, [
                h(
                  RouteView.Match,
                  { segment: "users" },
                  {
                    default: () =>
                      h("div", { "data-testid": "users" }, "Users"),
                  },
                ),
                h(
                  RouteView.Match,
                  { segment: "about" },
                  {
                    default: () =>
                      h("div", { "data-testid": "about" }, "About"),
                  },
                ),
              ]),
          },
        ),
      );

      expect(wrapper.find("[data-testid='users']").exists()).toBe(true);
      expect(wrapper.find("[data-testid='about']").exists()).toBe(false);
    });

    it("should support Match wrapped in nested Fragments (Fragment-in-Fragment)", async () => {
      await router.start("/users/list");

      const wrapper = mountRouteView(
        router,
        h(
          RouteView,
          { nodeName: "" },
          {
            default: () =>
              h(Fragment, [
                h(Fragment, [
                  h(Fragment, [
                    h(
                      RouteView.Match,
                      { segment: "users" },
                      {
                        default: () =>
                          h("div", { "data-testid": "deeply-nested" }, "Deep"),
                      },
                    ),
                  ]),
                ]),
              ]),
          },
        ),
      );

      expect(wrapper.find("[data-testid='deeply-nested']").exists()).toBe(true);
    });

    it("should ignore Match wrapped in custom component (vnode.type !== Match)", async () => {
      // Documents a known limitation: collectElements walks vnodes by their
      // `type` field. Match wrapped in any user-defined component is not
      // discoverable — the wrapper's render output is not inspected at the
      // static walk. Direct Match siblings still work.
      const WrapperComp = defineComponent({
        name: "WrapperComp",
        setup: () => () =>
          h(
            RouteView.Match,
            { segment: "users" },
            {
              default: () =>
                h("div", { "data-testid": "wrapped-match" }, "Wrapped"),
            },
          ),
      });

      await router.start("/users/list");

      const wrapper = mountRouteView(
        router,
        h(
          RouteView,
          { nodeName: "" },
          {
            default: () => [
              h(WrapperComp),
              h(
                RouteView.Match,
                { segment: "users" },
                {
                  default: () => h("div", { "data-testid": "users" }, "Users"),
                },
              ),
            ],
          },
        ),
      );

      expect(wrapper.find("[data-testid='users']").exists()).toBe(true);
      // Documents the limitation — wrapped Match is invisible to RouteView.
      expect(wrapper.find("[data-testid='wrapped-match']").exists()).toBe(
        false,
      );
    });

    it("should return null for empty RouteView", async () => {
      await router.start("/users/list");

      const wrapper = mountRouteView(
        router,
        h(RouteView, { nodeName: "" }, { default: () => null }),
      );

      expect(wrapper.html()).toBe("");
    });

    it("should work with the FIRST NotFound when multiple are present (first-wins) (#1439)", async () => {
      const notFoundRouter2 = createRouter(
        [
          { name: "test", path: "/" },
          { name: "home", path: "/home" },
        ],
        { defaultRoute: "test", allowNotFound: true },
      );

      notFoundRouter2.usePlugin(browserPluginFactory({}));
      await notFoundRouter2.start("/non-existent-path");

      const wrapper = mountRouteView(
        notFoundRouter2,
        h(
          RouteView,
          { nodeName: "" },
          {
            default: () => [
              h(RouteView.NotFound, null, {
                default: () => h("div", { "data-testid": "first-nf" }, "First"),
              }),
              h(
                RouteView.Match,
                { segment: "users" },
                {
                  default: () => h("div", { "data-testid": "users" }, "Users"),
                },
              ),
              h(RouteView.NotFound, null, {
                default: () => h("div", { "data-testid": "last-nf" }, "Last"),
              }),
            ],
          },
        ),
      );

      expect(wrapper.find("[data-testid='first-nf']").exists()).toBe(true);
      expect(wrapper.find("[data-testid='last-nf']").exists()).toBe(false);

      notFoundRouter2.stop();
    });
  });

  describe("Edge cases", () => {
    it("should handle Match with no slot content", async () => {
      await router.start("/users/list");

      const wrapper = mountRouteView(
        router,
        h(
          RouteView,
          { nodeName: "" },
          {
            default: () => h(RouteView.Match, { segment: "users" }),
          },
        ),
      );

      expect(wrapper.html()).toBe("");
    });

    // Review §5.3 — `evaluateMatch` constructs `fullSegmentName` as
    // `nodeName ? "${nodeName}.${segment}" : segment`. With `segment=""` and
    // a non-empty `nodeName`, the result is the literal `"nodeName."`
    // (trailing dot). `startsWithSegment` defensively rejects any segment
    // ending in `.` because the next position after `.` must be `.` or
    // end-of-string. Behaviour lock — pinning the documented gotcha:
    // `<Match segment="">` inside `<RouteView nodeName="users">` never
    // activates even when the route is `users.list`.
    it("Match segment='' with non-empty nodeName never activates (trailing-dot guard)", async () => {
      await router.start("/users/list");

      const wrapper = mountRouteView(
        router,
        h(
          RouteView,
          { nodeName: "users" },
          {
            default: () => [
              // `segment=""` + `nodeName="users"` → `fullSegmentName="users."`
              // → startsWithSegment rejects → Match never activates.
              h(
                RouteView.Match,
                { segment: "" },
                {
                  default: () =>
                    h("div", { "data-testid": "trailing-dot" }, "Bad"),
                },
              ),
              h(RouteView.NotFound, null, {
                default: () => h("div", { "data-testid": "nf" }, "NF"),
              }),
            ],
          },
        ),
      );

      // Match did NOT activate. NotFound also doesn't fire (route is known,
      // just not UNKNOWN_ROUTE), so the RouteView renders nothing.
      expect(wrapper.find("[data-testid='trailing-dot']").exists()).toBe(false);
      expect(wrapper.find("[data-testid='nf']").exists()).toBe(false);
    });

    // Review §5 isSegmentMatch sub-table: `undefined` segment (через
    // `evaluateMatch` defaulting). Match without `segment` prop reads
    // `props?.segment ?? ""` → empty segment → trailing-dot path (already
    // locked above) OR empty fullSegmentName at root → both paths reject.
    // Pin the "no segment prop at all" case explicitly so a future refactor
    // that changes the default value (e.g. to `undefined` or throws) surfaces.
    it("Match with NO `segment` prop never activates (segment defaults to '')", async () => {
      await router.start("/users/list");

      const wrapper = mountRouteView(
        router,
        h(
          RouteView,
          { nodeName: "" },
          {
            default: () => [
              // No segment prop — evaluateMatch reads props?.segment ?? "".
              h(RouteView.Match, null, {
                default: () =>
                  h(
                    "div",
                    { "data-testid": "no-segment-prop" },
                    "Should not render",
                  ),
              }),
              h(
                RouteView.Match,
                { segment: "users" },
                {
                  default: () =>
                    h("div", { "data-testid": "users-content" }, "users"),
                },
              ),
            ],
          },
        ),
      );

      // The no-segment Match must NOT activate; the segment="users" Match wins.
      expect(wrapper.find("[data-testid='no-segment-prop']").exists()).toBe(
        false,
      );
      expect(wrapper.find("[data-testid='users-content']").exists()).toBe(true);
    });

    // Review §5 isSegmentMatch sub-table: `segment="a.b.c"` (dotted).
    // The segment string itself is a dotted route name. With nodeName=""
    // and segment="users.list", `evaluateMatch` builds fullSegmentName =
    // "users.list" (segment branch — empty nodeName). routeName "users.list"
    // matches exactly. Tests the documented behavior that consumers can
    // declare deep matches inline without nesting RouteViews.
    it("Match with dotted `segment='users.list'` matches deep route name", async () => {
      await router.start("/users/list");

      const wrapper = mountRouteView(
        router,
        h(
          RouteView,
          { nodeName: "" },
          {
            default: () => [
              h(
                RouteView.Match,
                { segment: "users.list" },
                {
                  default: () =>
                    h("div", { "data-testid": "dotted-segment" }, "deep match"),
                },
              ),
            ],
          },
        ),
      );

      expect(wrapper.find("[data-testid='dotted-segment']").exists()).toBe(
        true,
      );
      expect(wrapper.find("[data-testid='dotted-segment']").text()).toBe(
        "deep match",
      );
    });

    // Review §5 isSegmentMatch sub-table: long-but-valid segment.
    // route-utils' MAX_SEGMENT_LENGTH = 10_000. A 256-char ASCII segment is
    // well within bounds. The cache path through `startsWithSegment`
    // tolerates the length, and the comparison still runs in O(name length).
    // Pin the upper-tested length so a regression that artificially clamps
    // segments (e.g. to 128) surfaces here.
    it("isSegmentMatch handles 256-char ASCII segments via startsWithSegment cache", async () => {
      const longSegment = "a".repeat(256);
      // Construct a router whose single route name IS the long segment so
      // the match path lights up exactly.
      const longRoute = createRouter([{ name: longSegment, path: "/long" }]);

      longRoute.usePlugin(browserPluginFactory({}));
      await longRoute.start("/long");

      const wrapper = mountRouteView(
        longRoute,
        h(
          RouteView,
          { nodeName: "" },
          {
            default: () =>
              h(
                RouteView.Match,
                { segment: longSegment },
                {
                  default: () =>
                    h("div", { "data-testid": "long-segment" }, "matched"),
                },
              ),
          },
        ),
      );

      expect(wrapper.find("[data-testid='long-segment']").exists()).toBe(true);

      longRoute.stop();
    });

    // Review §5 isSegmentMatch sub-table: Unicode segment — intentional
    // skip. route-utils' SAFE_SEGMENT_PATTERN is `/^[\w.-]+$/` with no `u`
    // flag, so `\w` is ASCII-only. Non-ASCII characters fail validation and
    // `startsWithSegment` throws `TypeError`. The Vue adapter does not catch
    // — the throw propagates from render synchronously. Lock the documented
    // limitation as a behaviour test so the intentional-skip status is
    // explicit (no longer "undocumented" per the review).
    it("Unicode segment throws synchronously at render (intentional limitation)", async () => {
      await router.start("/");

      // Suppress Vue's "Unhandled error during execution" console.error —
      // we expect the synchronous throw and assert on it directly.
      const consoleError = vi
        .spyOn(console, "error")
        .mockImplementation(() => {});
      const consoleWarn = vi
        .spyOn(console, "warn")
        .mockImplementation(() => {});

      // Use a try/catch instead of `.toThrow()` because Vue's render error
      // path wraps the original TypeError. We assert via inspection.
      let caught: unknown;

      try {
        mountRouteView(
          router,
          h(
            RouteView,
            { nodeName: "" },
            {
              default: () =>
                h(
                  RouteView.Match,
                  { segment: "пользователи" },
                  {
                    default: () => h("div", { "data-testid": "unicode" }, "ru"),
                  },
                ),
            },
          ),
        );
      } catch (error: unknown) {
        caught = error;
      }

      // Vue may surface the error via console.error rather than rethrow —
      // accept either path. The key invariant: a Unicode segment does NOT
      // silently render, and the failure surfaces to the consumer somehow.
      const surfaced =
        caught !== undefined ||
        consoleError.mock.calls.some((args) =>
          args.some(
            (arg) =>
              typeof arg === "object" &&
              arg !== null &&
              "message" in arg &&
              typeof (arg as { message: unknown }).message === "string" &&
              (arg as { message: string }).message.includes(
                "Segment contains invalid characters",
              ),
          ),
        );

      expect(surfaced).toBe(true);

      consoleError.mockRestore();
      consoleWarn.mockRestore();
    });

    // Review §5 isSegmentMatch sub-table: 6+ depth route names. The Inv 8
    // PBT in routeView.properties.ts covers 1-6 segments; this functional
    // test exercises 7-segment depth specifically — the regex-construction
    // path in `startsWithSegment` (escape + dotOrEnd) at extreme depth.
    it("RouteView matches 7-segment-deep route names (beyond PBT Inv 8 range)", async () => {
      // A route whose FULL name is a 7-segment dotted string. Spelled with
      // `children` — bare core refuses a dotted name in a DEFINITION since
      // #1763; the dotted form is how the resulting route is ADDRESSED, which
      // is what this test is about.
      const deepName = "a.b.c.d.e.f.g";
      const segments = deepName.split(".");
      let deepNode: Record<string, unknown> = {
        name: segments.at(-1),
        path: "",
      };

      for (let i = segments.length - 2; i >= 0; i--) {
        deepNode = {
          name: segments[i],
          path: i === 0 ? "/deep" : "",
          children: [deepNode],
        };
      }

      const deepRouter = createRouter([deepNode as never]);

      deepRouter.usePlugin(browserPluginFactory({}));
      await deepRouter.start("/deep");

      const wrapper = mountRouteView(
        deepRouter,
        h(
          RouteView,
          { nodeName: "" },
          {
            default: () => [
              // Non-exact ancestor prefix matches via startsWithSegment.
              h(
                RouteView.Match,
                { segment: "a.b.c.d.e.f" },
                {
                  default: () =>
                    h(
                      "div",
                      { "data-testid": "deep-ancestor" },
                      "deep ancestor",
                    ),
                },
              ),
            ],
          },
        ),
      );

      expect(wrapper.find("[data-testid='deep-ancestor']").exists()).toBe(true);

      deepRouter.stop();
    });
  });

  // CLAUDE.md gotcha #12 — Async-Wrapped `Match` Is Not Detected.
  // `collectElements` reads `slots.default?.()` and identifies markers by
  // raw reference equality on `vnode.type`. Wrapping `RouteView.Match` in
  // `defineAsyncComponent(...)` or a custom render function changes
  // `vnode.type` to the wrapper — the identity check fails and the wrapped
  // Match is silently skipped (no console warning).
  //
  // The route is still KNOWN_ROUTE so `<RouteView.NotFound>` will NOT
  // activate either — the RouteView simply renders nothing.
  describe("gotcha #12: marker identity check — wrapped Match is silently skipped", () => {
    it("defineAsyncComponent(RouteView.Match) loses identity — Match never activates", async () => {
      const { defineAsyncComponent } = await import("vue");

      await router.start("/users/list");

      // The async wrapper changes vnode.type from `Match` to the
      // defineAsyncComponent-returned component, breaking the identity check.
      const AsyncMatch = defineAsyncComponent(() =>
        Promise.resolve(RouteView.Match),
      );

      const wrapper = mountRouteView(
        router,
        h(
          RouteView,
          { nodeName: "" },
          {
            default: () => [
              h(
                AsyncMatch,
                { segment: "users" },
                {
                  default: () =>
                    h(
                      "div",
                      { "data-testid": "async-wrapped-content" },
                      "wrapped",
                    ),
                },
              ),
              h(RouteView.NotFound, null, {
                default: () =>
                  h("div", { "data-testid": "nf-fallback" }, "Not Found"),
              }),
            ],
          },
        ),
      );

      await flushPromises();

      // The wrapped Match contents must NOT render — identity check failed.
      expect(
        wrapper.find("[data-testid='async-wrapped-content']").exists(),
      ).toBe(false);
      // NotFound also does NOT activate — route "users.list" is KNOWN_ROUTE,
      // so the appendFallback NotFound branch is gated off.
      expect(wrapper.find("[data-testid='nf-fallback']").exists()).toBe(false);
    });

    it("custom function component wrapping Match loses identity — same silent skip", async () => {
      await router.start("/users/list");

      // A consumer trying to factor out a "labelled match" via a custom
      // function component is the canonical footgun. vnode.type points at
      // CustomMatchWrapper, not at Match.
      const CustomMatchWrapper = defineComponent({
        props: { segment: { type: String, required: true } },
        setup(props, { slots }) {
          return () => h(RouteView.Match, { segment: props.segment }, slots);
        },
      });

      const wrapper = mountRouteView(
        router,
        h(
          RouteView,
          { nodeName: "" },
          {
            default: () =>
              h(
                CustomMatchWrapper,
                { segment: "users" },
                {
                  default: () =>
                    h(
                      "div",
                      { "data-testid": "custom-wrapped-content" },
                      "wrapped",
                    ),
                },
              ),
          },
        ),
      );

      await flushPromises();

      expect(
        wrapper.find("[data-testid='custom-wrapped-content']").exists(),
      ).toBe(false);
    });

    it("const alias preserves identity — Match still detected", async () => {
      await router.start("/users/list");

      // `const Alias = RouteView.Match;` does NOT change identity — Alias
      // and RouteView.Match are the same component reference. The detection
      // works exactly as if the original were used.
      const Alias = RouteView.Match;

      const wrapper = mountRouteView(
        router,
        h(
          RouteView,
          { nodeName: "" },
          {
            default: () =>
              h(
                Alias,
                { segment: "users" },
                {
                  default: () =>
                    h("div", { "data-testid": "alias-content" }, "aliased"),
                },
              ),
          },
        ),
      );

      await flushPromises();

      // Alias === Match → identity check passes → content renders.
      expect(wrapper.find("[data-testid='alias-content']").exists()).toBe(true);
      expect(wrapper.find("[data-testid='alias-content']").text()).toBe(
        "aliased",
      );
    });
  });

  // A `<RouteView.Match>` is a marker that never renders, so Vue never casts
  // its `keepAlive` prop: RouteView reads the raw value. It keeps the page
  // alive for exactly the forms Vue's runtime treats as a set boolean — `true`,
  // `""` (the `<Match keepAlive>` shorthand) and `"keep-alive"` (the kebab
  // attribute) — and for no other truthy value.
  describe("per-Match keepAlive — accepted vs rejected values", () => {
    async function setupsAcrossALeaveAndReturn(
      keepAlive: unknown,
    ): Promise<number> {
      await router.start("/users/list");

      let setups = 0;
      const Page = defineComponent({
        setup() {
          setups++;

          return () => h("div", { "data-testid": "users" }, "Users");
        },
      });

      const wrapper = mountRouteView(
        router,
        h(
          RouteView,
          { nodeName: "" },
          {
            default: () => [
              h(RouteView.Match, { segment: "users", keepAlive } as never, {
                default: () => h(Page),
              }),
              h(
                RouteView.Match,
                { segment: "about" },
                { default: () => h("div", "About") },
              ),
            ],
          },
        ),
      );

      await router.navigate("about");
      await flushPromises();
      await router.navigate("users.list");
      await flushPromises();

      expect(wrapper.find("[data-testid='users']").exists()).toBe(true);

      wrapper.unmount();

      return setups;
    }

    it.each([[true], [""], ["keep-alive"]])(
      "keeps the page alive for keepAlive=%o",
      async (value) => {
        await expect(setupsAcrossALeaveAndReturn(value)).resolves.toBe(1);
      },
    );

    it.each([
      [false],
      [undefined],
      [null],
      [0],
      [1],
      ["true"],
      ["1"],
      ["keepAlive"],
      [" "],
      [{}],
      [[]],
      [() => true],
      [Symbol("ka")],
    ])("remounts the page for keepAlive=%o", async (value) => {
      await expect(setupsAcrossALeaveAndReturn(value)).resolves.toBe(2);
    });
  });

  describe("Marker components", () => {
    it("Match renders null when used standalone", () => {
      const wrapper = mount(RouteView.Match, {
        props: { segment: "x" },
        slots: { default: () => "content" },
      });

      expect(wrapper.html()).toBe("");
    });

    it("Self renders null when used standalone", () => {
      const wrapper = mount(RouteView.Self, {
        slots: { default: () => "content" },
      });

      expect(wrapper.html()).toBe("");
    });

    it("NotFound renders null when used standalone", () => {
      const wrapper = mount(RouteView.NotFound, {
        slots: { default: () => "content" },
      });

      expect(wrapper.html()).toBe("");
    });
  });

  describe("State", () => {
    it("should return null if route is undefined (router not started)", () => {
      const wrapper = mountRouteView(
        router,
        h(
          RouteView,
          { nodeName: "" },
          {
            default: () =>
              h(
                RouteView.Match,
                { segment: "users" },
                {
                  default: () => h("div", { "data-testid": "users" }, "Users"),
                },
              ),
          },
        ),
      );

      expect(wrapper.find("[data-testid='users']").exists()).toBe(false);
    });
  });

  describe("Re-renders", () => {
    it("should re-render when navigating within nodeName", async () => {
      await router.start("/users/list");

      const wrapper = mountRouteView(
        router,
        h(
          RouteView,
          { nodeName: "users" },
          {
            default: () => [
              h(
                RouteView.Match,
                { segment: "list" },
                {
                  default: () => h("div", { "data-testid": "list" }, "List"),
                },
              ),
              h(
                RouteView.Match,
                { segment: "view" },
                {
                  default: () => h("div", { "data-testid": "view" }, "View"),
                },
              ),
            ],
          },
        ),
      );

      expect(wrapper.find("[data-testid='list']").exists()).toBe(true);

      await router.navigate("users.view", { id: "1" });
      await flushPromises();

      expect(wrapper.find("[data-testid='list']").exists()).toBe(false);
      expect(wrapper.find("[data-testid='view']").exists()).toBe(true);
    });

    it("should not render when navigating outside nodeName", async () => {
      await router.start("/users/list");

      const wrapper = mountRouteView(
        router,
        h(
          RouteView,
          { nodeName: "users" },
          {
            default: () =>
              h(
                RouteView.Match,
                { segment: "list" },
                {
                  default: () => h("div", { "data-testid": "list" }, "List"),
                },
              ),
          },
        ),
      );

      expect(wrapper.find("[data-testid='list']").exists()).toBe(true);

      await router.navigate("about");
      await flushPromises();

      expect(wrapper.find("[data-testid='list']").exists()).toBe(false);
    });
  });

  describe("NotFound with keepAlive", () => {
    let notFoundRouter: Router;

    beforeEach(() => {
      notFoundRouter = createRouter(
        [
          { name: "test", path: "/" },
          { name: "home", path: "/home" },
          {
            name: "users",
            path: "/users",
            children: [{ name: "list", path: "/list" }],
          },
        ],
        {
          defaultRoute: "test",
          allowNotFound: true,
        },
      );
      notFoundRouter.usePlugin(browserPluginFactory({}));
    });

    afterEach(() => {
      notFoundRouter.stop();
    });

    it("should render NotFound in non-keepAlive mode when route is UNKNOWN_ROUTE", async () => {
      await notFoundRouter.start("/non-existent-path");

      const wrapper = mountRouteView(
        notFoundRouter,
        h(
          RouteView,
          { nodeName: "", keepAlive: false },
          {
            default: () => [
              h(
                RouteView.Match,
                { segment: "users" },
                {
                  default: () => h("div", { "data-testid": "users" }, "Users"),
                },
              ),
              h(RouteView.NotFound, null, {
                default: () =>
                  h("div", { "data-testid": "not-found" }, "Not Found"),
              }),
            ],
          },
        ),
      );

      expect(wrapper.find("[data-testid='not-found']").exists()).toBe(true);
    });

    it("should render NotFound through KeepAlive wrapper when keepAlive is true and route is UNKNOWN_ROUTE", async () => {
      await notFoundRouter.start("/non-existent-path");

      const wrapper = mountRouteView(
        notFoundRouter,
        h(
          RouteView,
          { nodeName: "", keepAlive: true },
          {
            default: () => [
              h(
                RouteView.Match,
                { segment: "users" },
                {
                  default: () => h("div", { "data-testid": "users" }, "Users"),
                },
              ),
              h(RouteView.NotFound, null, {
                default: () =>
                  h("div", { "data-testid": "not-found" }, "Not Found"),
              }),
            ],
          },
        ),
      );

      expect(wrapper.find("[data-testid='not-found']").exists()).toBe(true);
    });
  });

  describe("Nested array children", () => {
    it("finds a NotFound nested in an array beside a Match, past values that are no VNodes", async () => {
      const notFoundRouter = createRouter([{ name: "users", path: "/users" }], {
        allowNotFound: true,
      });

      await notFoundRouter.start("/nowhere");

      const wrapper = mountRouteView(
        notFoundRouter,
        h(
          RouteView,
          { nodeName: "" },
          {
            default: () => [
              h(
                RouteView.Match,
                { segment: "users" },
                {
                  default: () => h("div", { "data-testid": "users" }, "Users"),
                },
              ),
              [
                "string",
                123,
                null,
                undefined,
                [
                  h(RouteView.NotFound, null, {
                    default: () =>
                      h("div", { "data-testid": "not-found" }, "Not Found"),
                  }),
                ],
              ],
            ],
          },
        ),
      );

      expect(wrapper.find("[data-testid='users']").exists()).toBe(false);
      expect(wrapper.find("[data-testid='not-found']").exists()).toBe(true);

      notFoundRouter.stop();
    });
  });

  describe("Match without props", () => {
    it("should handle Match with null props (no segment prop)", async () => {
      await router.start("/users/list");

      const wrapper = mountRouteView(
        router,
        h(
          RouteView,
          { nodeName: "" },
          {
            default: () => [
              h(
                RouteView.Match,
                { segment: "users" },
                {
                  default: () => h("div", { "data-testid": "users" }, "Users"),
                },
              ),
              h(RouteView.Match, null as any, {
                default: () =>
                  h("div", { "data-testid": "fallback" }, "Fallback"),
              }),
            ],
          },
        ),
      );

      expect(wrapper.find("[data-testid='users']").exists()).toBe(true);
      expect(wrapper.find("[data-testid='fallback']").exists()).toBe(false);
    });
  });

  describe("KeepAlive with empty NotFound content", () => {
    let notFoundRouter: Router;

    beforeEach(() => {
      notFoundRouter = createRouter(
        [
          { name: "test", path: "/" },
          { name: "home", path: "/home" },
        ],
        {
          defaultRoute: "test",
          allowNotFound: true,
        },
      );
      notFoundRouter.usePlugin(browserPluginFactory({}));
    });

    afterEach(() => {
      notFoundRouter.stop();
    });

    it("should handle NotFound with no slot content in keepAlive mode", async () => {
      await notFoundRouter.start("/non-existent-path");

      const wrapper = mountRouteView(
        notFoundRouter,
        h(
          RouteView,
          { nodeName: "", keepAlive: true },
          {
            default: () => h(RouteView.NotFound),
          },
        ),
      );

      expect(wrapper.html()).toBe("");
    });

    it("should handle NotFound with no slot content in non-keepAlive mode", async () => {
      await notFoundRouter.start("/non-existent-path");

      const wrapper = mountRouteView(
        notFoundRouter,
        h(
          RouteView,
          { nodeName: "", keepAlive: false },
          {
            default: () => h(RouteView.NotFound),
          },
        ),
      );

      expect(wrapper.html()).toBe("");
    });
  });

  describe("Suspense fallback", () => {
    it("should render fallback when provided", async () => {
      await router.start("/users/list");

      const wrapper = mountRouteView(
        router,
        h(
          RouteView,
          { nodeName: "" },
          {
            default: () =>
              h(
                RouteView.Match,
                {
                  segment: "users",
                  fallback: () =>
                    h("div", { "data-testid": "fallback" }, "Loading..."),
                },
                {
                  default: () => h("div", { "data-testid": "users" }, "Users"),
                },
              ),
          },
        ),
      );

      expect(wrapper.find("[data-testid='users']").exists()).toBe(true);
    });

    it("should not render fallback when no fallback prop", async () => {
      await router.start("/users/list");

      const wrapper = mountRouteView(
        router,
        h(
          RouteView,
          { nodeName: "" },
          {
            default: () =>
              h(
                RouteView.Match,
                { segment: "users" },
                {
                  default: () => h("div", { "data-testid": "users" }, "Users"),
                },
              ),
          },
        ),
      );

      expect(wrapper.find("[data-testid='users']").exists()).toBe(true);
      expect(wrapper.find("[data-testid='fallback']").exists()).toBe(false);
    });

    it("should render fallback with keepAlive when provided", async () => {
      await router.start("/users/list");

      const wrapper = mountRouteView(
        router,
        h(
          RouteView,
          { nodeName: "", keepAlive: true },
          {
            default: () =>
              h(
                RouteView.Match,
                {
                  segment: "users",
                  fallback: () =>
                    h("div", { "data-testid": "fallback" }, "Loading..."),
                },
                {
                  default: () => h("div", { "data-testid": "users" }, "Users"),
                },
              ),
          },
        ),
      );

      expect(wrapper.find("[data-testid='users']").exists()).toBe(true);
    });

    it("should display fallback while async component resolves, then real content", async () => {
      const { defineAsyncComponent, nextTick } = await import("vue");

      let resolveAsync!: (
        component: ReturnType<typeof defineComponent>,
      ) => void;
      const asyncComponentPromise = new Promise<
        ReturnType<typeof defineComponent>
      >((resolve) => {
        resolveAsync = resolve;
      });

      const LazyContent = defineAsyncComponent(() => asyncComponentPromise);

      await router.start("/users/list");

      const wrapper = mountRouteView(
        router,
        h(
          RouteView,
          { nodeName: "" },
          {
            default: () =>
              h(
                RouteView.Match,
                {
                  segment: "users",
                  fallback: () =>
                    h("div", { "data-testid": "fallback" }, "Loading..."),
                },
                { default: () => h(LazyContent) },
              ),
          },
        ),
      );

      // Before async resolves: Suspense renders the fallback.
      await nextTick();

      expect(wrapper.find("[data-testid='fallback']").exists()).toBe(true);

      // Resolve the async component → fallback replaced with real content.
      resolveAsync(
        defineComponent({
          setup: () => () =>
            h("div", { "data-testid": "lazy-loaded" }, "Real content"),
        }),
      );
      await flushPromises();
      await nextTick();

      expect(wrapper.find("[data-testid='fallback']").exists()).toBe(false);
      expect(wrapper.find("[data-testid='lazy-loaded']").exists()).toBe(true);
    });

    it("should render fallback as VNode when provided", async () => {
      await router.start("/users/list");

      const wrapper = mountRouteView(
        router,
        h(
          RouteView,
          { nodeName: "" },
          {
            default: () =>
              h(
                RouteView.Match,
                {
                  segment: "users",
                  fallback: h(
                    "div",
                    { "data-testid": "fallback" },
                    "Loading...",
                  ),
                },
                {
                  default: () => h("div", { "data-testid": "users" }, "Users"),
                },
              ),
          },
        ),
      );

      expect(wrapper.find("[data-testid='users']").exists()).toBe(true);
    });
  });

  describe('Right in a <Transition mode="out-in">', () => {
    // Below the start of the peer range Vue leaves the screen empty here: up to 3.5.43
    // whichever way the leave ends, on 3.5.44 when it ends at once (#3433).
    const endings = {
      "at once": (done: () => void) => {
        done();
      },
      later: (done: () => void) => {
        setTimeout(done);
      },
    };

    it.each([
      { ends: "at once", keepAlive: false },
      { ends: "at once", keepAlive: true },
      { ends: "later", keepAlive: false },
      { ends: "later", keepAlive: true },
    ] as const)(
      "a view with a key of its own gives way to the next page and back: the leave ends $ends, keepAlive: $keepAlive",
      async ({ ends, keepAlive }) => {
        const Shell = defineComponent({
          setup() {
            const { route } = useRoute();
            const pages = ["home", "about"].map((segment) =>
              h(
                RouteView.Match,
                { segment },
                { default: () => h("p", segment) },
              ),
            );

            return () =>
              h(
                Transition,
                {
                  mode: "out-in",
                  css: false,
                  onLeave: (_page, done) => {
                    endings[ends](done);
                  },
                },
                {
                  default: () =>
                    h(
                      RouteView,
                      { key: route.value.name, nodeName: "", keepAlive },
                      { default: () => pages },
                    ),
                },
              );
          },
        });
        const host = document.createElement("div");

        await router.start("/home");

        const wrapper = mount(
          () => h(RouterProvider, { router }, { default: () => h(Shell) }),
          {
            attachTo: host,
            // The library puts a stub in the place of a `<Transition>` by default.
            global: { stubs: { transition: false } },
          },
        );

        expect(host.textContent).toBe("home");

        await router.navigate("about");
        await vi.waitFor(() => {
          expect(host.textContent).toBe("about");
        });

        await router.navigate("home");
        await vi.waitFor(() => {
          expect(host.textContent).toBe("home");
        });

        wrapper.unmount();
      },
    );
  });

  describe("Right in a <Transition>", () => {
    // Below the start of the peer range, up to 3.5.45, Vue skips the enter of a page that
    // comes back as it leaves, and in a CSS transition the page stays out of sight (#3433).
    it.each([false, true])(
      "a view with one page plays the page in when it comes back as it leaves, keepAlive: %s",
      async (keepAlive) => {
        let endLeave = (): void => {};
        const onLeave = (_page: Element, done: () => void): void => {
          endLeave = done;
        };
        const onEnter = vi.fn((_page: Element, done: () => void) => {
          done();
        });
        const host = document.createElement("div");
        const drawer = () =>
          h(
            RouteView.Match,
            { segment: "about" },
            { default: () => h("p", "drawer") },
          );

        await router.start("/about");

        const wrapper = mount(
          () =>
            h(
              RouterProvider,
              { router },
              {
                default: () =>
                  h(
                    Transition,
                    { css: false, onLeave, onEnter },
                    {
                      default: () =>
                        h(
                          RouteView,
                          { nodeName: "", keepAlive },
                          { default: drawer },
                        ),
                    },
                  ),
              },
            ),
          {
            attachTo: host,
            // The library puts a stub in the place of a `<Transition>` by default.
            global: { stubs: { transition: false } },
          },
        );

        await router.navigate("home");
        await flushPromises();

        // On its way out until the leave ends.
        expect(host.textContent).toBe("drawer");

        await router.navigate("about");
        await flushPromises();
        endLeave();

        expect(onEnter).toHaveBeenCalledTimes(1);
        expect(host.textContent).toBe("drawer");

        wrapper.unmount();
      },
    );
  });

  describe('CLAUDE.md gotcha #11 — Empty segment="" Never Matches', () => {
    // `<RouteView.Match segment="">` feeds `fullSegmentName=""` into
    // `startsWithSegment(routeName, fullSegmentName)`, which is documented to
    // return `false` for any empty `fullSegmentName` (defensive guard in
    // `@real-router/route-utils`). The result: `<Match segment="">` silently
    // never renders. Use `<RouteView.Self>` (or set `segment` to the real
    // route name) when you want "this exact node" behaviour.
    //
    // No runtime warning is emitted — the gotcha is purely behavioural.
    // This regression test locks the silent-no-match outcome.
    it('Match with segment="" never renders, even when routeName is also empty', async () => {
      await router.start("/home");

      const wrapper = mountRouteView(
        router,
        h(
          RouteView,
          { nodeName: "" },
          {
            default: () =>
              h(
                RouteView.Match,
                { segment: "" },
                {
                  default: () =>
                    h("div", { "data-testid": "empty-match" }, "Empty"),
                },
              ),
          },
        ),
      );

      // Documented behaviour: empty fullSegmentName ("" + "" join) is rejected
      // by route-utils' startsWithSegment — Match silently does not render.
      expect(wrapper.find("[data-testid='empty-match']").exists()).toBe(false);
    });

    it('Match with segment="" never renders even when nodeName is non-empty (fullSegmentName="users." is also rejected)', async () => {
      await router.start("/users/list");

      const wrapper = mountRouteView(
        router,
        h(
          RouteView,
          { nodeName: "users" },
          {
            default: () => [
              // segment="" produces fullSegmentName="users." (trailing dot) which
              // is NOT equal to "users.list" and does NOT prefix-match it under
              // segment-boundary rules — Match never activates.
              h(
                RouteView.Match,
                { segment: "" },
                {
                  default: () =>
                    h("div", { "data-testid": "empty-match" }, "Empty"),
                },
              ),
              // Sanity: a sibling Match with the correct (relative) segment
              // does activate — `nodeName="users"` + `segment="list"` →
              // fullSegmentName="users.list" which matches the active route.
              // Confirms the test is wired correctly and only the empty-segment
              // Match is the one being rejected.
              h(
                RouteView.Match,
                { segment: "list" },
                {
                  default: () => h("div", { "data-testid": "list" }, "List"),
                },
              ),
            ],
          },
        ),
      );

      expect(wrapper.find("[data-testid='empty-match']").exists()).toBe(false);
      expect(wrapper.find("[data-testid='list']").exists()).toBe(true);
    });

    it('Self renders instead — the documented replacement for segment=""', async () => {
      await router.start("/home");

      const wrapper = mountRouteView(
        router,
        h(
          RouteView,
          { nodeName: "home" },
          {
            default: () =>
              h(RouteView.Self, null, {
                default: () => h("div", { "data-testid": "self" }, "Self"),
              }),
          },
        ),
      );

      // Self is the documented replacement for the segment="" pattern when
      // you want "render when the route is exactly this node".
      expect(wrapper.find("[data-testid='self']").exists()).toBe(true);
    });
  });

  describe("CLAUDE.md gotcha #14 — keepAlive wrappers are markRaw'd", () => {
    // RouteView creates one wrapper component per segment via
    // `markRaw(defineComponent(...))` (see `RouteView.ts`). `markRaw`
    // sets the `__v_skip` flag (Vue's `ReactiveFlags.SKIP`), which makes
    // `reactive()` / `shallowReactive()` skip the object instead of proxying
    // it. Without `markRaw`, Vue would attempt to proxy the component
    // definition whenever it flows through reactive state — wasted work and,
    // critically, an identity hazard for `<KeepAlive>` caching (which keys
    // by component-reference identity; a proxy would have a different
    // identity than the raw definition and break cache reuse).
    //
    // Direct test: locate the per-segment wrapper component in the mounted
    // tree by its `KeepAlive-<segment>` name and assert that its component
    // definition carries the `__v_skip` marker.
    it("KeepAlive wrapper components carry the `__v_skip` markRaw marker", async () => {
      await router.start("/users/list");

      const view = mountRouteView(
        router,
        h(
          RouteView,
          { nodeName: "", keepAlive: true },
          {
            default: () =>
              h(
                RouteView.Match,
                { segment: "users" },
                {
                  default: () =>
                    h("div", { "data-testid": "users-content" }, "Users"),
                },
              ),
          },
        ),
      );

      await flushPromises();

      // Locate the wrapper instance generated by createWrapperComponent
      // (`RouteView.ts`). The wrapper is named `KeepAlive-${segment}` and is
      // the immediate parent of the matched user content.
      const wrapperInstance = view.findComponent({ name: "KeepAlive-users" });

      expect(wrapperInstance.exists()).toBe(true);

      // Vue 3 keeps the original component definition (the object passed to
      // `defineComponent`) on `vm.$.type` — that's the same reference that
      // was wrapped with `markRaw`. The marker `__v_skip === true` is set on
      // the definition itself by `markRaw` (see Vue's `ReactiveFlags.SKIP`).
      const vmInternal = wrapperInstance.vm.$ as {
        type: Record<string, unknown>;
      };
      const componentDefinition = vmInternal.type;

      expect(componentDefinition.__v_skip).toBe(true);
    });
  });
});
