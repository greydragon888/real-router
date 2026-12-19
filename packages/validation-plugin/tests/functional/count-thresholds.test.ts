import { createRouter } from "@real-router/core";
import { getDependenciesApi, getLifecycleApi } from "@real-router/core/api";
import { describe, it, expect } from "vitest";

import { validationPlugin } from "@real-router/validation-plugin";

import type { Router } from "@real-router/core";

/**
 * The count reports, read through the router's logger: each limit `L` warns
 * from `floor(L * 0.2)` and errors from `floor(L * 0.5)`, and a limit of `0`
 * reports nothing. With every limit at 10 the thresholds are 2 and 5.
 */
type Line = readonly [level: string, context: string, message: string];

function counted(limit: number): { router: Router; lines: Line[] } {
  const lines: Line[] = [];
  const router = createRouter([{ name: "home", path: "/home" }], {
    logger: {
      level: "all",
      callback: (level, context, message, ...rest) => {
        lines.push([level, context, [message, ...rest].map(String).join(" ")]);
      },
    },
    limits: {
      maxLifecycleHandlers: limit,
      maxPlugins: limit,
      maxDependencies: limit,
    },
  });

  router.usePlugin(validationPlugin());
  lines.length = 0;

  return { router, lines };
}

describe("lifecycle handlers — CAN_ACTIVATE_COUNT", () => {
  it("warns from the warn threshold and errors from the error threshold, the threshold itself included", () => {
    const { router, lines } = counted(10);

    for (let i = 0; i < 6; i++) {
      getLifecycleApi(router).addActivateGuard(`r${i}`, true);
    }

    expect(lines).toStrictEqual([
      [
        "warn",
        "router.canActivate",
        "2 lifecycle handlers registered. Consider consolidating logic.",
      ],
      [
        "warn",
        "router.canActivate",
        "3 lifecycle handlers registered. Consider consolidating logic.",
      ],
      [
        "warn",
        "router.canActivate",
        "4 lifecycle handlers registered. Consider consolidating logic.",
      ],
      [
        "error",
        "router.canActivate",
        "5 lifecycle handlers registered! This is excessive. Hard limit at 10.",
      ],
      [
        "error",
        "router.canActivate",
        "6 lifecycle handlers registered! This is excessive. Hard limit at 10.",
      ],
    ]);
  });

  it("a limit of 0 reports nothing", () => {
    const { router, lines } = counted(0);

    for (let i = 0; i < 6; i++) {
      getLifecycleApi(router).addActivateGuard(`r${i}`, true);
    }

    expect(lines).toStrictEqual([]);
  });
});

describe("plugins — USE_PLUGIN_COUNT", () => {
  it("warns from the warn threshold and errors from the error threshold, the threshold itself included", () => {
    const { router, lines } = counted(10);

    // The validation plugin is the first of the count.
    for (let i = 0; i < 5; i++) {
      router.usePlugin(() => ({}));
    }

    expect(lines).toStrictEqual([
      [
        "warn",
        "router.usePlugin",
        "2 plugins registered. Consider if all are necessary.",
      ],
      [
        "warn",
        "router.usePlugin",
        "3 plugins registered. Consider if all are necessary.",
      ],
      [
        "warn",
        "router.usePlugin",
        "4 plugins registered. Consider if all are necessary.",
      ],
      [
        "error",
        "router.usePlugin",
        "5 plugins registered! This is excessive. Hard limit at 10.",
      ],
      [
        "error",
        "router.usePlugin",
        "6 plugins registered! This is excessive. Hard limit at 10.",
      ],
    ]);
  });

  it("a limit of 0 reports nothing", () => {
    const { router, lines } = counted(0);

    for (let i = 0; i < 5; i++) {
      router.usePlugin(() => ({}));
    }

    expect(lines).toStrictEqual([]);
  });
});

describe("dependencies — SET_DEPENDENCY_COUNT", () => {
  it("warns AT the warn threshold and errors AT the error threshold, once each", () => {
    const { router, lines } = counted(10);
    const deps = getDependenciesApi(router as Router<Record<string, number>>);

    for (let i = 0; i < 6; i++) {
      deps.set(`d${i}`, i);
    }

    expect(lines).toStrictEqual([
      [
        "warn",
        "router.setDependency",
        "2 dependencies registered. Consider if all are necessary.",
      ],
      [
        "error",
        "router.setDependency",
        "5 dependencies registered! This indicates architectural problems. Hard limit at 10.",
      ],
    ]);
  });

  it("a limit of 0 reports nothing", () => {
    const { router, lines } = counted(0);
    const deps = getDependenciesApi(router as Router<Record<string, number>>);

    for (let i = 0; i < 6; i++) {
      deps.set(`d${i}`, i);
    }

    expect(lines).toStrictEqual([]);
  });

  it("names every key a setAll overwrites, comma-separated", () => {
    const { router, lines } = counted(10);
    const deps = getDependenciesApi(router as Router<Record<string, number>>);

    deps.set("a", 1);
    deps.set("b", 2);
    lines.length = 0;
    deps.setAll({ a: 3, b: 4 });

    expect(lines).toStrictEqual([
      ["warn", "router.setDependencies", "Overwritten: a, b"],
    ]);
  });
});
