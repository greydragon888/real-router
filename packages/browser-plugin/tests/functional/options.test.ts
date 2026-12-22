import { createRouter } from "@real-router/core";
import { describe, expect, it } from "vitest";

import { browserPluginFactory } from "@real-router/browser-plugin";

import { routerConfig } from "../helpers/testUtils";

/**
 * The options `browserPluginFactory` refuses and the `base` it normalises —
 * the validator and the normaliser all three URL plugins share.
 */

const urlUnder = (base: string): string => {
  const router = createRouter(routerConfig);

  router.usePlugin(browserPluginFactory({ base }));

  return router.buildUrl("users.view", { id: "1" });
};

describe("browser-plugin options", () => {
  describe("base: what is refused", () => {
    it.each([
      ["a newline", "/app\nX"],
      ["NUL", "/app\u0000"],
      ["DEL", "/app\u007F"],
    ])("refuses %s", (_name, base) => {
      expect(() => browserPluginFactory({ base })).toThrow(
        "[browser-plugin] Invalid 'base': must not contain control characters",
      );
    });

    it.each(["..", "../evil", "/app/../evil", "/app/.."])(
      "refuses the '..' segment of %j",
      (base) => {
        expect(() => browserPluginFactory({ base })).toThrow(
          "[browser-plugin] Invalid 'base': must not contain '..' segments",
        );
      },
    );

    it.each(["/app..foo", "/a..b", "/.../x"])(
      "takes %j: the '..' is inside a segment",
      (base) => {
        expect(urlUnder(base)).toBe(`${base}/users/view/1`);
      },
    );

    it("names the option and both types of a value of the wrong type", () => {
      expect(() =>
        browserPluginFactory({ forceDeactivate: "yes" as unknown as boolean }),
      ).toThrow(
        "[browser-plugin] Invalid type for 'forceDeactivate': expected boolean, got string",
      );
    });

    it("skips an option given as undefined, as if it were left out", () => {
      const router = createRouter(routerConfig);
      // What a JavaScript caller can pass; the type leaves the keys out.
      const given = {
        base: undefined,
        forceDeactivate: undefined,
      } as unknown as Parameters<typeof browserPluginFactory>[0];

      router.usePlugin(browserPluginFactory(given));

      expect(router.buildUrl("home")).toBe("/home");
    });
  });

  describe("base: how it is normalised", () => {
    it.each([
      ["/", ""],
      ["//", ""],
      ["///", ""],
      ["app", "/app"],
      ["app/", "/app"],
      ["/app/", "/app"],
      ["//app//", "/app"],
      ["/a///b////c", "/a/b/c"],
    ])("prints %j as %j", (base, printed) => {
      expect(urlUnder(base)).toBe(`${printed}/users/view/1`);
    });

    it("prints the index route as the base itself", () => {
      const router = createRouter(routerConfig);

      router.usePlugin(browserPluginFactory({ base: "/app/" }));

      expect(router.buildUrl("index")).toBe("/app");
    });
  });
});
