// packages/validation-plugin/tests/functional/thrown-error-open-2775.test.ts

import { createRouter } from "@real-router/core";
import { describe, expect, it } from "vitest";

import { validationPlugin } from "@real-router/validation-plugin";

/**
 * An error this plugin THROWS stays open to the tools that write into an error
 * they handle, like core's own (#2775): Node's `fetch` and Bluebird's long
 * stack traces throw on an error that is not extensible.
 *
 * Keyed on the DOOR that can reject — registration after `start()` — and not on
 * the `new RouterError` line, which is what would go stale if the throw moved.
 *
 * ⚠ A consumer cannot tell WHICH package produced the error it caught, so the
 * plugin's throws follow the rule core's do (#1964).
 */
describe("a thrown RouterError stays open to a tool (#2775)", () => {
  it("usePlugin after start", async () => {
    const router = createRouter([{ name: "home", path: "/home" }]);

    await router.start("/home");

    let caught: unknown;

    try {
      router.usePlugin(validationPlugin());
    } catch (error) {
      caught = error;
    }

    expect(caught, "the door rejected").toBeDefined();
    expect(Object.isExtensible(caught)).toBe(true);
    expect(() => {
      Error.captureStackTrace(caught as object);
    }).not.toThrow();

    router.dispose();
  });

  it("CONTROL: the door still rejects for its own reason", async () => {
    const router = createRouter([{ name: "home", path: "/home" }]);

    await router.start("/home");

    // Without this the cell above is satisfied by any open object, including
    // one thrown for an unrelated reason.
    expect(() => router.usePlugin(validationPlugin())).toThrow(
      "[validation-plugin] must be registered before router.start()",
    );

    router.dispose();
  });

  it("CONTROL: before start the door does not reject at all", () => {
    const router = createRouter([{ name: "home", path: "/home" }]);

    expect(() => router.usePlugin(validationPlugin())).not.toThrow();

    router.dispose();
  });
});
