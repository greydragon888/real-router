import { createRouter, events } from "@real-router/core";
import {
  cloneRouter,
  getDependenciesApi,
  getLifecycleApi,
  getPluginApi,
} from "@real-router/core/api";
import { describe, it, expect, afterEach, vi } from "vitest";

import { validationPlugin } from "@real-router/validation-plugin";

import type { Router } from "@real-router/core";

type NumDeps = Record<string, number>;

let router: Router;

describe("core/limits — with validationPlugin", () => {
  afterEach(() => {
    router.stop();
  });

  describe("valid limits flow through createRouter()", () => {
    it("should accept valid custom limit without error", () => {
      router = createRouter([], { limits: { maxPlugins: 10 } });

      expect(() => router.usePlugin(validationPlugin())).not.toThrow();
    });

    it("should accept 0 (unlimited) without error", () => {
      router = createRouter([], { limits: { maxPlugins: 0 } });

      expect(() => router.usePlugin(validationPlugin())).not.toThrow();
    });

    it("should accept empty limits object without error", () => {
      router = createRouter([], { limits: {} });

      expect(() => router.usePlugin(validationPlugin())).not.toThrow();
    });

    it("should accept all valid limit keys", () => {
      router = createRouter([], {
        limits: {
          maxPlugins: 10,
          maxDependencies: 50,
          maxListeners: 30,
          maxLifecycleHandlers: 100,
        },
      });

      expect(() => router.usePlugin(validationPlugin())).not.toThrow();
    });
  });

  describe("custom limits enforced", () => {
    it("should enforce custom maxPlugins limit", () => {
      router = createRouter([], { limits: { maxPlugins: 3 } });
      router.usePlugin(validationPlugin());

      expect(() => {
        router.usePlugin(() => ({}));
        router.usePlugin(() => ({}));
      }).not.toThrow();

      expect(() => {
        router.usePlugin(() => ({}));
      }).toThrow("Plugin limit exceeded");
    });

    it("should enforce custom maxDependencies limit", () => {
      type NumDeps = Record<string, number>;
      const r = createRouter<NumDeps>([], { limits: { maxDependencies: 3 } });

      r.usePlugin(validationPlugin());
      const deps = getDependenciesApi(r);

      expect(() => {
        deps.set("dep0", 0);
        deps.set("dep1", 1);
        deps.set("dep2", 2);
      }).not.toThrow();

      expect(() => {
        deps.set("dep3", 3);
      }).toThrow("Dependency limit exceeded");

      r.stop();
    });

    it("should enforce custom maxListeners limit", () => {
      router = createRouter([], { limits: { maxListeners: 1 } });
      router.usePlugin(validationPlugin());

      expect(() => {
        getPluginApi(router).addEventListener(events.ROUTER_START, () => {});
      }).not.toThrow();

      expect(() => {
        getPluginApi(router).addEventListener(events.ROUTER_START, () => {});
      }).toThrow("Listener limit");
    });
  });

  describe("0 = unlimited behavior", () => {
    it("should allow unlimited plugins when maxPlugins = 0", () => {
      router = createRouter([], { limits: { maxPlugins: 0 } });
      router.usePlugin(validationPlugin());

      expect(() => {
        for (let i = 0; i < 10; i++) {
          router.usePlugin(() => ({}));
        }
      }).not.toThrow();
    });

    it("should allow unlimited dependencies when maxDependencies = 0", () => {
      const r = createRouter<NumDeps>([], { limits: { maxDependencies: 0 } });

      r.usePlugin(validationPlugin());
      const deps = getDependenciesApi(r);

      const manyDeps: NumDeps = {};

      for (let i = 0; i < 150; i++) {
        manyDeps[`dep${i}`] = i;
      }

      expect(() => {
        deps.setAll(manyDeps);
      }).not.toThrow();

      expect(() => {
        deps.set("extraDep", 999);
      }).not.toThrow();
    });

    it("should allow unlimited listeners when maxListeners = 0", () => {
      router = createRouter([], { limits: { maxListeners: 0 } });
      router.usePlugin(validationPlugin());

      expect(() => {
        for (let i = 0; i < 10; i++) {
          getPluginApi(router).addEventListener(events.ROUTER_START, () => {});
        }
      }).not.toThrow();
    });

    it("should allow unlimited lifecycle handlers when maxLifecycleHandlers = 0", () => {
      router = createRouter([], { limits: { maxLifecycleHandlers: 0 } });
      router.usePlugin(validationPlugin());

      expect(() => {
        for (let i = 0; i < 10; i++) {
          getLifecycleApi(router).addActivateGuard(`route${i}`, true);
          getLifecycleApi(router).addDeactivateGuard(`route${i}`, true);
        }
      }).not.toThrow();
    });
  });

  describe("default limits work", () => {
    it("should enforce default maxPlugins limit (50)", () => {
      router = createRouter([]);
      router.usePlugin(validationPlugin());

      expect(() => {
        for (let i = 0; i < 49; i++) {
          router.usePlugin(() => ({}));
        }
      }).not.toThrow();

      expect(() => {
        router.usePlugin(() => ({}));
      }).toThrow("Plugin limit exceeded");
    });

    it("should enforce default maxDependencies limit (100)", () => {
      type NumDeps = Record<string, number>;
      const r = createRouter<NumDeps>([]);

      r.usePlugin(validationPlugin());
      const deps = getDependenciesApi(r);

      expect(() => {
        for (let i = 0; i < 100; i++) {
          deps.set(`dep${i}`, i);
        }
      }).not.toThrow();

      expect(() => {
        deps.set("dep100", 100);
      }).toThrow("Dependency limit exceeded");

      r.stop();
    });

    it("should enforce default maxListeners limit (10000)", () => {
      router = createRouter([]);
      router.usePlugin(validationPlugin());

      expect(() => {
        for (let i = 0; i < 10_000; i++) {
          getPluginApi(router).addEventListener(events.ROUTER_START, () => {});
        }
      }).not.toThrow();

      expect(() => {
        getPluginApi(router).addEventListener(events.ROUTER_START, () => {});
      }).toThrow("Listener limit");
    });

    it("should work without explicit limits option", () => {
      router = createRouter([]);
      router.usePlugin(validationPlugin());

      expect(() => {
        for (let i = 0; i < 49; i++) {
          router.usePlugin(() => ({}));
        }
      }).not.toThrow();

      expect(() => {
        router.usePlugin(() => ({}));
      }).toThrow("Plugin limit exceeded");
    });
  });

  describe("lifecycle handler thresholds", () => {
    it("should enforce default maxLifecycleHandlers limit (200)", () => {
      router = createRouter([]);
      router.usePlugin(validationPlugin());

      expect(() => {
        for (let i = 0; i < 200; i++) {
          getLifecycleApi(router).addActivateGuard(`route${i}`, true);
        }
      }).not.toThrow();

      expect(() => {
        getLifecycleApi(router).addActivateGuard("route200", true);
      }).toThrow(/limit exceeded.*200/i);
    });
  });

  describe("edge cases and combinations", () => {
    it("should handle mixed custom and default limits", () => {
      router = createRouter([], { limits: { maxPlugins: 6 } });
      router.usePlugin(validationPlugin());

      expect(() => {
        for (let i = 0; i < 5; i++) {
          router.usePlugin(() => ({}));
        }
      }).not.toThrow();

      expect(() => {
        router.usePlugin(() => ({}));
      }).toThrow("Plugin limit exceeded");
    });

    it("should handle limit of 2 (validationPlugin + 1 user plugin)", () => {
      router = createRouter([], { limits: { maxPlugins: 2 } });
      router.usePlugin(validationPlugin());

      expect(() => {
        router.usePlugin(() => ({}));
      }).not.toThrow();

      expect(() => {
        router.usePlugin(() => ({}));
      }).toThrow("Plugin limit exceeded");
    });

    it("should handle very large custom limits", () => {
      router = createRouter([], { limits: { maxPlugins: 1000 } });
      router.usePlugin(validationPlugin());

      expect(() => {
        for (let i = 0; i < 100; i++) {
          router.usePlugin(() => ({}));
        }
      }).not.toThrow();
    });

    it("should preserve limits in cloned router (the replayed plugin counts)", () => {
      router = createRouter([], { limits: { maxPlugins: 4 } });
      router.usePlugin(validationPlugin());

      const cloned = cloneRouter(router);

      // ⚑ The clone starts at ONE plugin, not zero: `cloneRouter` re-runs the
      // base's factories, and since #2349 installing the validation plugin
      // again is refused rather than counted twice.
      expect(() => {
        cloned.usePlugin(() => ({}));
        cloned.usePlugin(() => ({}));
        cloned.usePlugin(() => ({}));
      }).not.toThrow();

      expect(() => {
        cloned.usePlugin(() => ({}));
      }).toThrow("Plugin limit exceeded");
    });

    it("should handle all limits set to 0 (unlimited everything)", () => {
      router = createRouter([], {
        limits: {
          maxPlugins: 0,
          maxDependencies: 0,
          maxListeners: 0,
          maxLifecycleHandlers: 0,
        },
      });
      router.usePlugin(validationPlugin());

      expect(() => {
        for (let i = 0; i < 20; i++) {
          router.usePlugin(() => ({}));
        }
      }).not.toThrow();
    });

    it("should accept limits: undefined (skip validation)", () => {
      router = createRouter([], { limits: undefined } as never);

      expect(() => router.usePlugin(validationPlugin())).not.toThrow();
    });
  });

  // #1188 — proactive warn@20% / error@50% threshold for the listener counter,
  // mirroring plugins / lifecycle / dependencies. Core keeps the bare-Error hard
  // cap; the plugin surfaces an actionable signal well before it. maxListeners:10
  // ⇒ warn at floor(10*0.2)=2, error at floor(10*0.5)=5. The resolved
  // warnListeners stays at the default 1000 (> maxListeners), so the core
  // emitter's own onListenerWarn is unreachable — the only log here is the plugin
  // threshold.
  describe("listener count thresholds (#1188)", () => {
    afterEach(() => {
      vi.restoreAllMocks();
    });

    it("warns via router.subscribe when the count reaches the warn threshold", () => {
      router = createRouter([], { limits: { maxListeners: 10 } });
      router.usePlugin(validationPlugin());

      const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

      router.subscribe(() => {}); // count 1 — below warn (2)

      expect(warnSpy).not.toHaveBeenCalled();

      router.subscribe(() => {}); // count 2 — warn

      expect(warnSpy).toHaveBeenCalledWith(
        expect.stringContaining("listeners registered"),
      );
    });

    it("errors via router.subscribe when the count reaches the error threshold", () => {
      router = createRouter([], { limits: { maxListeners: 10 } });
      router.usePlugin(validationPlugin());

      const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

      for (let i = 0; i < 5; i++) {
        router.subscribe(() => {}); // 5th subscribe → count 5 → error
      }

      expect(errorSpy).toHaveBeenCalledWith(
        expect.stringContaining("Hard limit at 10"),
      );
    });

    it("warns via getPluginApi().addEventListener on the same counter", () => {
      router = createRouter([], { limits: { maxListeners: 10 } });
      router.usePlugin(validationPlugin());

      const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
      const api = getPluginApi(router);

      api.addEventListener(events.ROUTER_START, () => {}); // count 1
      api.addEventListener(events.ROUTER_START, () => {}); // count 2 → warn

      expect(warnSpy).toHaveBeenCalledWith(
        expect.stringContaining("listeners registered"),
      );
    });

    it("does not warn when maxListeners = 0 (unlimited)", () => {
      router = createRouter([], { limits: { maxListeners: 0 } });
      router.usePlugin(validationPlugin());

      const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
      const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

      for (let i = 0; i < 20; i++) {
        router.subscribe(() => {});
      }

      expect(warnSpy).not.toHaveBeenCalled();
      expect(errorSpy).not.toHaveBeenCalled();
    });
  });

  // #1225 — a store that legally REACHED maxDependencies (the live limiter
  // `validateDependencyLimit` counts BEFORE the insert, so exactly maxDeps is
  // reachable) must not be rejected by the retrospective pass, which re-runs on
  // every usePlugin AND every cloneRouter() → i.e. on every SSR per-request clone.
  describe("dependency count at exactly maxDependencies (#1225)", () => {
    it("cloneRouter succeeds when the base is at exactly maxDependencies", () => {
      const r = createRouter<NumDeps>([], { limits: { maxDependencies: 3 } });

      r.usePlugin(validationPlugin());

      const deps = getDependenciesApi(r);

      deps.set("d1", 1);
      deps.set("d2", 2);
      deps.set("d3", 3); // live limiter allows reaching exactly 3

      expect(() => cloneRouter(r)).not.toThrow();

      r.stop();
    });

    it("usePlugin passes when the dependency count already equals maxDependencies", () => {
      // deps seeded via the constructor's 3rd arg — no live limiter runs, so the
      // store sits at exactly the limit when the plugin's retrospective fires.
      const r = createRouter<NumDeps>(
        [],
        { limits: { maxDependencies: 3 } },
        { d1: 1, d2: 2, d3: 3 },
      );

      expect(() => r.usePlugin(validationPlugin())).not.toThrow();

      r.stop();
    });
  });
});
