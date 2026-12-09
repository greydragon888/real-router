// @vitest-environment jsdom
import { browserPluginFactory } from "@real-router/browser-plugin";
import { createRouter } from "@real-router/core";
import { hashPluginFactory } from "@real-router/hash-plugin";
import { memoryPluginFactory } from "@real-router/memory-plugin";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { persistentParamsPluginFactory } from "@real-router/persistent-params-plugin";

import type { PluginFactory, Router } from "@real-router/core";
import type { PersistentParamsConfig } from "@real-router/persistent-params-plugin";

/**
 * The plugin under the history engines that commit a step through history by
 * restoring the entry's recorded state (#3158): browser-, hash- and
 * memory-plugin. A step restores the entry as recorded, the plugin stores what
 * committed, and a tracked key stays tracked whatever made it absent.
 *
 * The same steps onto an entry recorded with a bare key (`?lang`) or a
 * repeated key (`?lang=a&lang=b`) restore it, and the plugin stores the value
 * as the URL carries it (#3159); so does a URL typed under hash-plugin.
 *
 * navigation-plugin matches the entry's URL again on a traversal, so the
 * `forwardState` seam runs there. Its cells live in its own package, beside the
 * Navigation API mock: `persistent-params-traversal-3158.test.ts`.
 */

const routes = [
  { name: "home", path: "/" },
  { name: "list", path: "/list" },
  { name: "about", path: "/about" },
];

interface Engine {
  readonly plugin: () => PluginFactory;
  readonly start: (router: Router) => Promise<unknown>;
  /** Moves `delta` entries and resolves once the step has committed and the engine has settled. */
  readonly go: (router: Router, delta: number) => Promise<void>;
}

function committed(router: Router): Promise<void> {
  return new Promise<void>((resolve) => {
    const unsubscribe = router.subscribe(() => {
      unsubscribe();
      resolve();
    });
  });
}

function fired(type: string): Promise<void> {
  return new Promise<void>((resolve) => {
    globalThis.addEventListener(
      type,
      () => {
        resolve();
      },
      { once: true },
    );
  });
}

const HASH_ENGINE: Engine = {
  plugin: () => hashPluginFactory(),
  start: (router) => {
    history.replaceState(null, "", "/#/");

    return router.start();
  },
  // A traversal between fragments fires `popstate` and then `hashchange`;
  // the plugin drops the second, and the step is over once both arrived.
  go: async (router, delta) => {
    const step = Promise.all([committed(router), fired("hashchange")]);

    history.go(delta);
    await step;
  },
};

const ENGINES: readonly (readonly [string, Engine])[] = [
  [
    "memory-plugin",
    {
      plugin: () => memoryPluginFactory(),
      start: (router) => router.start("/"),
      go: async (router, delta) => {
        const step = committed(router);

        router.go(delta);
        await step;
      },
    },
  ],
  [
    "browser-plugin",
    {
      plugin: () => browserPluginFactory(),
      start: (router) => {
        history.replaceState(null, "", "/");

        return router.start();
      },
      go: async (router, delta) => {
        const step = committed(router);

        history.go(delta);
        await step;
      },
    },
  ],
  ["hash-plugin", HASH_ENGINE],
];

async function mount(
  engine: Engine,
  config: PersistentParamsConfig,
): Promise<Router> {
  const router = createRouter(routes);

  router.usePlugin(engine.plugin());
  router.usePlugin(persistentParamsPluginFactory(config));
  await engine.start(router);

  return router;
}

describe.each(ENGINES)(
  "persistent-params under %s: a step restores the entry as recorded, and the key stays tracked (#3158)",
  (_engineName, engine) => {
    let router: Router;

    beforeEach(async () => {
      router = await mount(engine, ["lang"]);
    });

    afterEach(() => {
      router.dispose();
    });

    it("a Back onto an entry recorded before the value restores it without the value", async () => {
      await router.navigate("list", {}, { lang: "fr" });
      await engine.go(router, -1);

      expect(router.getState()?.path).toBe("/");
      expect(router.getState()?.context.persistentParams).toStrictEqual({});
    });

    it("after that Back, a navigation that sets the key stores it again", async () => {
      await router.navigate("list", {}, { lang: "fr" });
      await engine.go(router, -1);
      await router.navigate("home", {}, { lang: "y" });

      const next = await router.navigate("list");

      expect(next.path).toBe("/list?lang=y");
    });

    it("a Forward onto the entry that carries the value stores it again", async () => {
      await router.navigate("list", {}, { lang: "fr" });
      await engine.go(router, -1);
      await engine.go(router, 1);

      const next = await router.navigate("about");

      expect(next.path).toBe("/about?lang=fr");
    });

    it("a Back onto an entry that recorded another value restores that value", async () => {
      await router.navigate("about", {}, { lang: "es" });
      await router.navigate("home", {}, { lang: "fr" });
      await router.navigate("list", {}, { lang: "de" });
      await engine.go(router, -1);

      const next = await router.navigate("about");

      expect(next.path).toBe("/about?lang=fr");
    });

    it("a Back onto the entry before an explicit removal stores the value again", async () => {
      await router.navigate("list", {}, { lang: "fr" });
      await router.navigate("about", {}, { lang: undefined });
      await engine.go(router, -1);

      const next = await router.navigate("home");

      expect(next.path).toBe("/?lang=fr");
    });

    it("with an initial value, a Back onto the first entry restores that value", async () => {
      router.dispose();
      router = await mount(engine, { lang: "en" });

      await router.navigate("list", {}, { lang: "fr" });
      await engine.go(router, -1);

      const next = await router.navigate("about");

      expect(next.path).toBe("/about?lang=en");
    });
  },
);

describe.each(ENGINES)(
  "persistent-params under %s: a step onto an entry recorded with a bare or a repeated key restores and stores it (#3159)",
  (_engineName, engine) => {
    let router: Router;

    beforeEach(async () => {
      router = await mount(engine, ["lang"]);
    });

    afterEach(() => {
      router.dispose();
    });

    it.each([
      ["a bare key", null, "/list?lang", "/?lang"],
      ["a repeated key", ["a", "b"], "/list?lang=a&lang=b", "/?lang=a&lang=b"],
    ])(
      "a Back onto an entry recorded with %s restores it, and the next navigation carries the key",
      async (_form, value, path, next) => {
        await router.navigate("list", {}, { lang: value });
        await router.navigate("about", {}, { lang: "fr" });
        await engine.go(router, -1);

        expect(router.getState()?.path).toBe(path);
        expect(router.getState()?.context.persistentParams).toStrictEqual({
          lang: value,
        });

        const after = await router.navigate("home");

        expect(after.path).toBe(next);
      },
    );
  },
);

describe("persistent-params under hash-plugin: a typed URL with a bare or a repeated key (#3159)", () => {
  let router: Router;

  beforeEach(async () => {
    router = await mount(HASH_ENGINE, ["lang"]);
  });

  afterEach(() => {
    router.dispose();
  });

  it.each([
    ["#/list?lang", "/list?lang", "/about?lang"],
    ["#/list?lang=a&lang=b", "/list?lang=a&lang=b", "/about?lang=a&lang=b"],
  ])(
    "typing %s lands on it, and the next navigation carries the key",
    async (hash, path, next) => {
      const settled = fired("hashchange");

      location.hash = hash;
      await settled;
      await new Promise((resolve) => setTimeout(resolve, 0));

      expect(router.getState()?.path).toBe(path);
      expect(location.hash).toBe(hash);

      const after = await router.navigate("about");

      expect(after.path).toBe(next);
    },
  );
});
