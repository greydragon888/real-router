import { createRouter } from "@real-router/core";
import { getPluginApi, getRoutesApi } from "@real-router/core/api";
import { describe, it, expect, beforeEach, afterEach } from "vitest";

import { validationPlugin } from "@real-router/validation-plugin";

import type { Route, Router } from "@real-router/core";
import type { RoutesApi } from "@real-router/core/api";

/**
 * The route validators, each driven through the door whose check runs it:
 * `add`'s parent option, `isActiveRoute`, `update`, `buildPath` and
 * `setRootPath`.
 */
describe("routes validators — through the doors", () => {
  let router: Router;
  let routes: RoutesApi;

  beforeEach(() => {
    router = createRouter(
      [
        { name: "home", path: "/home" },
        { name: "about", path: "/about" },
        { name: "items", path: "/items/:id" },
        { name: "users", path: "/users/:id" },
      ],
      { defaultRoute: "home" },
    );
    router.usePlugin(validationPlugin());
    routes = getRoutesApi(router);
  });

  afterEach(() => {
    router.stop();
  });

  describe("add — the parent option", () => {
    it.each([
      ["a number", 123, "number"],
      ["null", null, "null"],
      ["an empty string", "", "string"],
    ])("refuses %s as the parent", (_label, parent, described) => {
      expect(() => {
        routes.add([{ name: "child", path: "/child" }], {
          parent: parent as never,
        });
      }).toThrow(
        `[router.addRoute] parent option must be a non-empty string, got ${described}`,
      );
    });

    it("refuses a parent the table does not hold", () => {
      expect(() => {
        routes.add([{ name: "child", path: "/child" }], { parent: "nope" });
      }).toThrow('[router.addRoute] Parent route "nope" does not exist');
    });

    it("passes for a parent the table holds", () => {
      expect(() => {
        routes.add([{ name: "child", path: "/child" }], { parent: "home" });
      }).not.toThrow();
      expect(routes.has("home.child")).toBe(true);
    });
  });

  describe("add — a batch route's guards", () => {
    // ⚑ Bare core registers a guard that is not a function; the plugin refuses
    // it, at every depth of the batch.
    it.each(["canActivate", "canDeactivate"])(
      "refuses a %s that is not a function",
      (guard) => {
        expect(() => {
          routes.add([{ name: "guarded", path: "/guarded", [guard]: true }]);
        }).toThrow(
          new TypeError(
            `[router.addRoute] ${guard} must be a function, got boolean`,
          ),
        );
        expect(() => {
          routes.add([
            {
              name: "parent",
              path: "/parent",
              children: [{ name: "child", path: "/child", [guard]: 1 }],
            },
          ]);
        }).toThrow(`${guard} must be a function, got number`);
      },
    );

    it("accepts guard factories", () => {
      expect(() => {
        routes.add([
          {
            name: "guarded",
            path: "/guarded",
            canActivate: () => () => true,
            canDeactivate: () => () => true,
          },
        ]);
      }).not.toThrow();
    });
  });

  describe("add and replace — children that are no array", () => {
    // ⚑ Bare core takes each of these values for no children. Any other value
    // that is no array fails in core's walk of the batch, before the plugin.
    describe.each<[string, (batch: Route[]) => void]>([
      [
        "add",
        (batch) => {
          routes.add(batch);
        },
      ],
      [
        "add under { parent }",
        (batch) => {
          routes.add(batch, { parent: "home" });
        },
      ],
      [
        "replace",
        (batch) => {
          routes.replace(batch);
        },
      ],
    ])("%s", (_door, hand) => {
      it.each([
        [null, "null"],
        [false, "boolean"],
        [0, "number"],
        ["", "string"],
      ])("refuses %j, at the top and nested", (children, described) => {
        const route = { name: "leaf", path: "/leaf", children } as never;
        const refusal = new TypeError(
          `[router.addRoute] Route "leaf" children must be an array, got ${described}`,
        );

        expect(() => {
          hand([route]);
        }).toThrow(refusal);
        expect(() => {
          hand([{ name: "top", path: "/top", children: [route] }]);
        }).toThrow(refusal);
      });
    });
  });

  describe("isActiveRoute — the name", () => {
    it.each([123, null])("refuses %s", (name) => {
      expect(() => router.isActiveRoute(name as never)).toThrow(
        `[router.isActiveRoute] name must be a string, got ${typeof name}`,
      );
    });

    it("passes for a route name", () => {
      expect(router.isActiveRoute("home")).toBe(false);
    });
  });

  describe("update — the name and the patch", () => {
    it("refuses the root", () => {
      expect(() => {
        routes.update("", {});
      }).toThrow(
        "[router.updateRoute] Invalid name: empty string. Cannot update root node.",
      );
    });

    it("refuses a null patch", () => {
      expect(() => {
        routes.update("home", null as never);
      }).toThrow("[router.updateRoute] updates must be an object, got null");
    });

    it("refuses an array patch", () => {
      expect(() => {
        routes.update("home", ["array"] as never);
      }).toThrow(
        "[router.updateRoute] updates must be an object, got array[1]",
      );
    });

    // ⚑ One cell per (slot, shape) (#1787).
    it.each([
      ["forwardTo", "a number", 123],
      ["forwardTo", "an async callback", async () => "home"],
      ["defaultParams", "a string", "string"],
      ["defaultParams", "an array", [1, 2, 3]],
      ["defaultSearch", "a string", "string"],
      ["defaultSearch", "an array", [1, 2, 3]],
      ["decodeParams", "a string", "not-fn"],
      ["decodeParams", "an async function", async (c: unknown) => c],
      ["encodeParams", "a number", 123],
      ["canActivate", "a boolean", false],
      ["canDeactivate", "a boolean", true],
    ])("refuses %s that is %s", (field, _shape, value) => {
      expect(() => {
        routes.update("about", { [field]: value });
      }).toThrow(/^\[router\.updateRoute] /);
    });

    it.each([
      ["forwardTo", "a route name", "home"],
      ["forwardTo", "a sync callback", () => "home"],
      ["forwardTo", "null", null],
      ["defaultParams", "a bag", { a: "1" }],
      ["defaultSearch", "a bag", { q: "1" }],
      ["defaultSearch", "null", null],
      ["decodeParams", "a function", (c: unknown) => c],
      ["decodeParams", "null", null],
      ["encodeParams", "a function", (c: unknown) => c],
      ["canActivate", "a factory", () => () => true],
      ["canDeactivate", "null", null],
    ])("accepts %s that is %s", (field, _shape, value) => {
      expect(() => {
        routes.update("about", { [field]: value });
      }).not.toThrow();
    });

    it("accepts an empty patch", () => {
      expect(() => {
        routes.update("home", {});
      }).not.toThrow();
    });

    it("refuses a route the table does not hold", () => {
      expect(() => {
        routes.update("nonexistent", {});
      }).toThrow(
        new ReferenceError(
          '[router.updateRoute] route "nonexistent" does not exist',
        ),
      );
    });
  });

  describe("buildPath — the route name", () => {
    it("refuses an empty name", () => {
      expect(() => router.buildPath("")).toThrow(
        '[router.buildPath] route must be a non-empty string, got ""',
      );
    });

    it("refuses a non-string name by its type", () => {
      expect(() => router.buildPath(42 as never)).toThrow(
        "[router.buildPath] route must be a non-empty string, got number",
      );
    });

    it("passes for a route name", () => {
      expect(router.buildPath("home")).toBe("/home");
    });
  });

  describe("setRootPath — the root path", () => {
    it.each([null, 123, {}])("refuses %s", (rootPath) => {
      expect(() => {
        getPluginApi(router).setRootPath(rootPath as never);
      }).toThrow(/^\[router\.setRootPath] rootPath must be a string, got /);
    });

    it.each(["/api", ""])("passes %j", (rootPath) => {
      expect(() => {
        getPluginApi(router).setRootPath(rootPath);
      }).not.toThrow();
    });
  });
});
