import { describe, expect, it } from "vitest";

import { createRouter } from "@real-router/core";
import { getPluginApi } from "@real-router/core/api";

import type { Route } from "@real-router/core";

/**
 * #2206 — what answers `matchPath("/")`: the static cache, or the root block of
 * `SegmentMatcher.#traverse`.
 *
 * `"/"` enters `#staticCache` only from `registerStandardRoute`, and only for a
 * route that NORMALISES to `"/"`. A table without one leaves the key absent,
 * `match()` misses, and the block answers: ordinary traffic, not a corner.
 *
 * A and B both execute the block and take a different arm of the `??`. In C the
 * cache answers and the block is never entered. D is the shape the two answer
 * differently: a pathless group (`path: ""`) sits in the root's slash-child
 * slot, which the block reads first, so only the cache answers the page.
 *
 * ⚠ The `?? this.#root.route` arm is NOT redundant, and the trap is that this
 * suite cannot say so: every route at `"/"` is cached, so the arm is never
 * VALUED, and deleting it leaves the suite green and reads as dead-code
 * removal. It is the trie's own answer for such a table: with the cache write
 * disabled D reddens, and with the arm removed as well C does too.
 */

const page: Route = { name: "page", path: "/" };
const about: Route = { name: "about", path: "/about" };

/** A layout route: a segment of its own and no path of its own. */
const group = (children: Route[]): Route => ({
  name: "group",
  path: "",
  children,
});

const PAGE_AND_GROUP: readonly [string, Route[], string][] = [
  ["inside it", [group([page, about])], "group.page"],
  ["declared after it", [group([about]), page], "page"],
  ["declared before it", [page, group([about])], "page"],
];

describe("#2206 — matchPath('/') from the cache and from the trie", () => {
  it("A · answers undefined when the root carries neither arm", () => {
    const router = createRouter([{ name: "x", path: "/x" }]);

    expect(getPluginApi(router).matchPath("/")).toBeUndefined();
  });

  it("B · answers the root's slash child, which is never cached", () => {
    const router = createRouter([
      { name: "home", path: "" },
      { name: "x", path: "/x" },
    ]);

    expect(getPluginApi(router).matchPath("/")?.name).toBe("home");
  });

  it("C · control — a route AT '/' is cached, so the block is not entered", () => {
    const router = createRouter([
      { name: "home", path: "/" },
      { name: "x", path: "/x" },
    ]);

    expect(getPluginApi(router).matchPath("/")?.name).toBe("home");
  });

  it("D has a cell per place the page can stand in", () => {
    expect(PAGE_AND_GROUP).toHaveLength(3);
  });

  it.each(PAGE_AND_GROUP)(
    "D · the page at '/' wins over a pathless group: a page %s",
    (_label, routes, name) => {
      expect(getPluginApi(createRouter(routes)).matchPath("/")?.name).toBe(
        name,
      );
    },
  );

  it("B and C answer alike from opposite sides of the cache", () => {
    const viaTraverse = createRouter([{ name: "home", path: "" }]);
    const viaCache = createRouter([{ name: "home", path: "/" }]);

    expect(getPluginApi(viaTraverse).matchPath("/")?.name).toBe(
      getPluginApi(viaCache).matchPath("/")?.name,
    );
  });
});
