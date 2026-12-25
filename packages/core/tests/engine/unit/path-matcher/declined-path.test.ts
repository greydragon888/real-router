import { afterEach, describe, expect, it, vi } from "vitest";

import { createRouter, noMatch } from "@real-router/core";
import { getPluginApi } from "@real-router/core/api";

import { SegmentMatcher } from "../../../../src/engine/path-matcher";

/**
 * `matchPath` asks the matcher again for a path a route's codec declined
 * (#3017), and must end whatever the matcher answers. This matcher answers the
 * declined route again, which the real one never does.
 */
describe("a path declined over and over (#3017)", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("matches no route, and its codec is asked once", () => {
    const match = SegmentMatcher.prototype.match;

    vi.spyOn(SegmentMatcher.prototype, "match").mockImplementation(function (
      this: SegmentMatcher,
      path,
    ) {
      return match.call(this, path);
    });

    const decodeParams = vi.fn(() => {
      throw noMatch();
    });
    const router = createRouter([
      { name: "day", path: "/day/:day", decodeParams },
      { name: "notFound", path: "/*rest" },
    ]);

    expect(getPluginApi(router).matchPath("/day/x")).toBeUndefined();
    expect(decodeParams).toHaveBeenCalledTimes(1);
  });
});
