import { createRouter } from "@real-router/core";
import { cloneRouter, getPluginApi, getRoutesApi } from "@real-router/core/api";
import { describe, expect, it } from "vitest";

import { persistentParamsPluginFactory } from "@real-router/persistent-params-plugin";

import type { PluginFactory, Router, RouteTree } from "@real-router/core";

/**
 * Every root path the router stands under declares the tracked names beside the
 * names the application declares there (#3165). The two share one string, so
 * the order they come in decides nothing: not for a clone, whose source has the
 * names in its root path, and not for a root path set after the plugin or on a
 * running router. The application reads back the root path it set.
 */
type Mode = "loose" | "default" | "strict";

/** `loose` prints an undeclared key after the declared ones, `default` drops it, `strict` opens no page. */
const MODES: readonly Mode[] = ["loose", "default", "strict"];

const bare = (queryParamsMode: Mode = "default"): Router =>
  createRouter(
    [
      { name: "home", path: "/" },
      { name: "list", path: "/list?page" },
    ],
    { queryParamsMode },
  );

const under = (router: Router, rootPath: string): Router => {
  getPluginApi(router).setRootPath(rootPath);

  return router;
};

const tracking = (router: Router): Router => {
  router.usePlugin(persistentParamsPluginFactory(["lang"]));

  return router;
};

/** The names `/list?page` is declared with: the root path's, then its own. */
const namesOf = (router: Router): readonly string[] =>
  getPluginApi(router).getDeclaredQueryNames("list");

const ROUTERS: readonly {
  /** How the root path and the plugin met. */
  readonly label: string;
  readonly make: (mode: Mode) => Router;
  /** The root path the application set. */
  readonly rootPath: string;
  /** What it puts in front of every URL. */
  readonly prefix: string;
  /** The names the root path declares: the application's, then the plugin's. */
  readonly names: readonly string[];
}[] = [
  {
    label: "the plugin on a router with no root path",
    make: (mode) => tracking(bare(mode)),
    rootPath: "",
    prefix: "",
    names: ["lang"],
  },
  {
    label: "a clone of a router with the plugin",
    make: (mode) => cloneRouter(tracking(bare(mode))),
    rootPath: "",
    prefix: "",
    names: ["lang"],
  },
  {
    label: "a root path that declares a name, then the plugin",
    make: (mode) => tracking(under(bare(mode), "/app?debug")),
    rootPath: "/app?debug",
    prefix: "/app",
    names: ["debug", "lang"],
  },
  {
    label: "a root path that declares the key itself, then the plugin",
    make: (mode) => tracking(under(bare(mode), "?debug& lang")),
    rootPath: "?debug& lang",
    prefix: "",
    names: ["debug", "lang"],
  },
  {
    label: "the plugin, then a root path with a prefix",
    make: (mode) => under(tracking(bare(mode)), "/app"),
    rootPath: "/app",
    prefix: "/app",
    names: ["lang"],
  },
  {
    label: "the plugin, then a root path that declares a name",
    make: (mode) => under(tracking(bare(mode)), "?debug"),
    rootPath: "?debug",
    prefix: "",
    names: ["debug", "lang"],
  },
  {
    label: "the plugin, then a root path with a segment named as the key",
    make: (mode) => under(tracking(bare(mode)), "/lang"),
    rootPath: "/lang",
    prefix: "/lang",
    names: ["lang"],
  },
  {
    label: "a clone of a router whose root path came after the plugin",
    make: (mode) => cloneRouter(under(tracking(bare(mode)), "/app?debug")),
    rootPath: "/app?debug",
    prefix: "/app",
    names: ["debug", "lang"],
  },
];

const MATRIX = MODES.flatMap((mode) =>
  ROUTERS.map((row) => ({ ...row, mode })),
);

describe("every root path declares the tracked names (#3165)", () => {
  it("CONTROL — every meeting registers its cells under every mode", () => {
    expect(MATRIX).toHaveLength(24);
  });

  it.each(MATRIX)(
    "$label, under $mode: the key opens its page and every link carries it",
    async ({ make, mode, prefix }) => {
      const router = make(mode);

      await expect(
        router.start(`${prefix}/list?lang=fr&page=2`),
      ).resolves.toMatchObject({
        name: "list",
        path: `${prefix}/list?lang=fr&page=2`,
        search: { lang: "fr", page: 2 },
      });
      expect(router.buildPath("list", {}, { page: 3 })).toBe(
        `${prefix}/list?lang=fr&page=3`,
      );

      router.dispose();
    },
  );

  it.each(MATRIX)(
    "$label, under $mode: it declares $names, and '$rootPath' is read back",
    ({ make, mode, names, rootPath }) => {
      const router = make(mode);

      expect(namesOf(router)).toStrictEqual([...names, "page"]);
      expect(getPluginApi(router).getRootPath()).toBe(rootPath);

      router.dispose();
    },
  );

  it.each(MODES)(
    "a root path set on a running router, under %s: the next navigation carries the key",
    async (mode) => {
      const router = tracking(bare(mode));

      await router.start("/?lang=fr");

      under(router, "/en");

      await expect(
        router.navigate("list", {}, { page: 2 }),
      ).resolves.toMatchObject({ path: "/en/list?lang=fr&page=2" });

      router.dispose();
    },
  );

  // A rebuild hands out another tree, so the reference is the rebuild signal.
  it("the plugin on a clone rebuilds nothing: the names came with the root path", () => {
    const given: RouteTree[] = [];
    const base = bare();

    base.usePlugin((router) => {
      given.push(getPluginApi(router).getTree());

      return {};
    });

    const clone = cloneRouter(tracking(base));

    expect(given).toHaveLength(2);
    // On the base the names are new, and the plugin does rebuild.
    expect(getPluginApi(base).getTree()).not.toBe(given[0]);
    expect(getPluginApi(clone).getTree()).toBe(given[1]);

    clone.dispose();
    base.dispose();
  });

  it("the caller of setRootPath hears core's answer through the plugin", async () => {
    const router = createRouter(
      [
        { name: "home", path: "/" },
        { name: "list", path: "/list?page" },
      ],
      { logger: { level: "none" } },
    );
    const api = getPluginApi(router);
    const answers: boolean[] = [];

    tracking(router);
    await router.start("/");

    // While a navigation runs, core moves no path (#1755).
    router.subscribeLeave(() => {
      answers.push(api.setRootPath("/app"), api.setRootPath("?debug"));
    });
    await router.navigate("list");

    expect(answers).toStrictEqual([false, true]);

    router.dispose();
  });
});

describe("a slot of the root path named as the key stays the path's (#3165)", () => {
  // Declared as a query name as well, it would refuse every URL of the router.
  const ORDERS: readonly {
    readonly label: string;
    readonly make: (mode: Mode) => Router;
  }[] = [
    {
      label: "the plugin, then the slot",
      make: (mode) => under(tracking(bare(mode)), "/:lang"),
    },
    {
      label: "the slot, then the plugin",
      make: (mode) => tracking(under(bare(mode), "/:lang")),
    },
    {
      label: "the slot with a name after it, then the plugin",
      make: (mode) => tracking(under(bare(mode), "/:lang?debug")),
    },
    {
      label: "a clone of a router with both",
      make: (mode) => cloneRouter(under(tracking(bare(mode)), "/:lang")),
    },
  ];

  const CELLS = MODES.flatMap((mode) =>
    ORDERS.map((row) => ({ ...row, mode })),
  );

  it("CONTROL — every order registers its cell under every mode", () => {
    expect(CELLS).toHaveLength(12);
  });

  it("a slot whose name only begins with the key's leaves the key to the query", () => {
    const router = tracking(under(bare(), "/:language"));

    expect(namesOf(router)).toStrictEqual(["lang", "page"]);

    router.dispose();
  });

  it.each(CELLS)(
    "$label, under $mode: the pages open and the links take the slot",
    async ({ make, mode }) => {
      const router = make(mode);

      await expect(router.start("/en/list?page=2")).resolves.toMatchObject({
        name: "list",
        params: { lang: "en" },
        path: "/en/list?page=2",
      });
      await expect(
        router.navigate("list", { lang: "fr" }, { page: 2 }),
      ).resolves.toMatchObject({ path: "/fr/list?page=2" });

      router.dispose();
    },
  );
});

describe("a root path core refuses is refused under the plugin, in core's words (#3165)", () => {
  // Names added after the last `?` of these would make a root path core takes.
  it.each(["?", "/app?", "/:locale?", "/a?/b", "?<locale>"])(
    "'%s'",
    (rootPath) => {
      const refusal = (router: Router): unknown => {
        try {
          return getPluginApi(router).setRootPath(rootPath);
        } catch (error) {
          return (error as Error).message;
        }
      };
      const router = tracking(bare());

      expect(refusal(router)).toBe(refusal(bare()));
      expect(refusal(router)).toStrictEqual(expect.any(String));
      expect(getPluginApi(router).getRootPath()).toBe("");

      router.dispose();
    },
  );
});

describe("removing the plugin leaves the application's root path alone (#3165)", () => {
  it.each([
    { before: "", after: [], left: "", names: [], url: "/list" },
    {
      before: "/app?debug",
      after: [],
      left: "/app?debug",
      names: ["debug"],
      url: "/app/list",
    },
    {
      before: "?lang",
      after: [],
      left: "?lang",
      names: ["lang"],
      url: "/list",
    },
    { before: "", after: ["/app"], left: "/app", names: [], url: "/app/list" },
    {
      before: "",
      after: ["?lang"],
      left: "?lang",
      names: ["lang"],
      url: "/list",
    },
    {
      before: "/app?debug",
      after: ["/en", "/de"],
      left: "/de",
      names: [],
      url: "/de/list",
    },
    { before: "/app?debug", after: [""], left: "", names: [], url: "/list" },
  ])(
    "set to '$before', then the plugin, then $after: '$left' stays",
    ({ before, after, left, names, url }) => {
      const router = under(bare(), before);
      const removePlugin = router.usePlugin(
        persistentParamsPluginFactory(["lang"]),
      );

      for (const rootPath of after) {
        under(router, rootPath);
      }

      removePlugin();

      expect(namesOf(router)).toStrictEqual([...names, "page"]);
      expect(getPluginApi(router).getRootPath()).toBe(left);
      expect(router.buildPath("list")).toBe(url);

      router.dispose();
    },
  );
});

describe("a removal core cannot carry out is silent (#3165)", () => {
  /** A router with the plugin, and every line it logs. */
  const logging = (): {
    readonly router: Router;
    readonly removePlugin: () => void;
    readonly logged: readonly string[];
  } => {
    const logged: string[] = [];
    const router = createRouter([{ name: "list", path: "/list?page" }], {
      logger: {
        level: "none",
        callbackIgnoresLevel: true,
        callback: (_level, _context, message) => {
          logged.push(message);
        },
      },
    });

    return {
      router,
      removePlugin: router.usePlugin(persistentParamsPluginFactory(["lang"])),
      logged,
    };
  };

  it("CONTROL — what a teardown throws on dispose() is logged", () => {
    const { router, logged } = logging();

    router.usePlugin(() => ({
      teardown: () => {
        throw new Error("another plugin's");
      },
    }));
    router.dispose();

    expect(logged).toHaveLength(1);
  });

  it("dispose(): nobody reads the root path of a disposed router", () => {
    const { router, logged } = logging();

    router.dispose();

    expect(logged).toStrictEqual([]);
  });

  it("a tree-change listener: the names stay until the next root path", () => {
    const { router, removePlugin, logged } = logging();
    const stop = getRoutesApi(router).subscribeChanges(() => {
      stop();
      removePlugin();
    });

    getRoutesApi(router).add([{ name: "more", path: "/more" }]);

    expect(namesOf(router)).toStrictEqual(["lang", "page"]);

    under(router, getPluginApi(router).getRootPath());

    expect(namesOf(router)).toStrictEqual(["page"]);
    expect(logged).toStrictEqual([]);

    router.dispose();
  });
});

describe("another plugin with a part in the root path: no order loses a part (#3165)", () => {
  /** A prefix in front of every root path, as the wiki's `setRootPath` page writes such a plugin. */
  const prefixing: PluginFactory = (router) => {
    const api = getPluginApi(router);
    const removeInterceptor = api.addInterceptor(
      "setRootPath",
      (next, rootPath) => next(`/t${rootPath}`),
    );

    api.setRootPath(api.getRootPath());

    return {
      teardown: () => {
        removeInterceptor();
        api.setRootPath(api.getRootPath());
      },
    };
  };
  const PLUGINS = {
    lang: () => persistentParamsPluginFactory(["lang"]),
    prefix: () => prefixing,
  };
  const KEYS = ["lang", "prefix"] as const;
  const other = (key: (typeof KEYS)[number]): (typeof KEYS)[number] =>
    key === "lang" ? "prefix" : "lang";

  /** Under `"default"` a URL holds `lang` only where the root path declares it. */
  const urlOf = (router: Router): string =>
    router.buildPath("list", {}, { lang: "fr" });

  const CELLS = KEYS.flatMap((first) =>
    KEYS.flatMap((gone) =>
      ["", "/app"].map((asked) => ({ first, gone, asked })),
    ),
  );

  it("CONTROL — every order registers its cell", () => {
    expect(CELLS).toHaveLength(8);
  });

  it.each(CELLS)(
    "$first registered first, '$asked' set under both, $gone removed first",
    ({ first, gone, asked }) => {
      const router = bare();
      const second = other(first);
      const remove = new Map([
        [first, router.usePlugin(PLUGINS[first]())],
        [second, router.usePlugin(PLUGINS[second]())],
      ]);
      const urls = [urlOf(router)];

      under(router, asked);
      urls.push(urlOf(router));
      remove.get(gone)?.();
      urls.push(urlOf(router));
      remove.get(other(gone))?.();
      urls.push(urlOf(router));

      expect(urls).toStrictEqual([
        "/t/list?lang=fr",
        `/t${asked}/list?lang=fr`,
        gone === "lang" ? `/t${asked}/list` : `${asked}/list?lang=fr`,
        `${asked}/list`,
      ]);

      router.dispose();
    },
  );
});
