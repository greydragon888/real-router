import { describe, expect, it } from "vitest";

import { createRouter } from "@real-router/core";
import { getPluginApi } from "@real-router/core/api";

/**
 * #2206 — what answers `matchPath("/")`: the static cache, or the root block of
 * `SegmentMatcher.#traverse`.
 *
 * `"/"` enters `#staticCache` only from `registerStandardRoute`, and only for a
 * route that NORMALISES to `"/"`. A table without one leaves the key absent,
 * `match()` misses, and the block answers: ordinary traffic, not a corner.
 *
 * A and B both execute the block: in A the root holds no route, in B its slash
 * child answers. In C the cache answers and the block is never entered. D is the
 * page at `"/"` in a pathless group (`path: ""`): the group yields its place at
 * the root to the page (#3381).
 */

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

  it("D · answers the page at '/' in a pathless group, not the group", () => {
    const router = createRouter([
      {
        name: "group",
        path: "",
        children: [
          { name: "page", path: "/" },
          { name: "about", path: "/about" },
        ],
      },
    ]);

    expect(getPluginApi(router).matchPath("/")?.name).toBe("group.page");
  });

  it("B and C answer alike from opposite sides of the cache", () => {
    const viaTraverse = createRouter([{ name: "home", path: "" }]);
    const viaCache = createRouter([{ name: "home", path: "/" }]);

    expect(getPluginApi(viaTraverse).matchPath("/")?.name).toBe(
      getPluginApi(viaCache).matchPath("/")?.name,
    );
  });
});
