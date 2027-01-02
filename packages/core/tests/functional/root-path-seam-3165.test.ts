import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createRouter, errorCodes } from "@real-router/core";
import { cloneRouter, getPluginApi, getRoutesApi } from "@real-router/core/api";

import type { Route, Router, TreeChangedEvent } from "@real-router/core";
import type { PluginApi, RoutesApi } from "@real-router/core/api";

/**
 * `setRootPath` is interceptable (#3165): a plugin that adds to the root path
 * adds to every one the application sets. Core keeps the two apart. The routes
 * stand under what the interceptors make of a root path, and `getRootPath()`
 * answers the one that was asked for, so a caller that reads it and sets it
 * again hands no interceptor its own part back.
 */
const ROUTES: readonly Route[] = [
  { name: "a", path: "/a" },
  { name: "b", path: "/b" },
];

interface Rig {
  readonly router: Router;
  readonly api: PluginApi;
  /** Every `rootPath` event, as `previous → next`. */
  readonly moves: readonly string[];
}

const rig = (routes: readonly Route[] = ROUTES): Rig => {
  const router = createRouter([...routes], { queryParamsMode: "default" });
  const moves: string[] = [];

  getRoutesApi(router).subscribeChanges((event: TreeChangedEvent) => {
    if (event.op === "rootPath") {
      moves.push(`${event.previous} → ${event.next}`);
    }
  });

  return { router, api: getPluginApi(router), moves };
};

/** One URL that shows the whole root path in force: under `"default"` it holds `lang` only where the root path declares it. */
const urlOf = (router: Router): string =>
  router.buildPath("a", {}, { lang: "fr" });

/** Calls that build the tree again. `clear()` does too, and leaves no route to ask for a URL. */
const REBUILDS: readonly {
  readonly call: string;
  readonly change: (routes: RoutesApi) => void;
}[] = [
  {
    call: "add",
    change: (routes) => {
      routes.add({ name: "c", path: "/c" });
    },
  },
  {
    call: "remove",
    change: (routes) => {
      routes.remove("b");
    },
  },
  {
    call: "replace",
    change: (routes) => {
      routes.replace([{ name: "a", path: "/a" }]);
    },
  },
];

describe("the routes stand under what the interceptors make of the root path (#3165)", () => {
  it("and the event carries it, while getRootPath() answers the one asked for", () => {
    const { router, api, moves } = rig();

    api.addInterceptor("setRootPath", (next, rootPath) =>
      next(`${rootPath}?lang`),
    );

    expect(api.setRootPath("/app")).toBe(true);
    expect(urlOf(router)).toBe("/app/a?lang=fr");
    expect(moves).toStrictEqual([" → /app?lang"]);
    expect(api.getRootPath()).toBe("/app");

    router.dispose();
  });

  it("an interceptor acts on a call: one that comes or goes moves nothing until the next", () => {
    const { router, api } = rig();
    const urls: string[] = [];
    const remove = api.addInterceptor("setRootPath", (next, rootPath) =>
      next(`${rootPath}?lang`),
    );

    urls.push(urlOf(router));
    api.setRootPath(api.getRootPath());
    urls.push(urlOf(router));
    remove();
    urls.push(urlOf(router));
    api.setRootPath(api.getRootPath());
    urls.push(urlOf(router));

    expect(urls).toStrictEqual(["/a", "/a?lang=fr", "/a?lang=fr", "/a"]);

    router.dispose();
  });

  it("a root path read and set again takes each part once", () => {
    const { router, api } = rig();

    api.addInterceptor("setRootPath", (next, rootPath) =>
      next(`/t${rootPath}`),
    );
    api.setRootPath("/app");
    api.setRootPath(api.getRootPath());

    expect(urlOf(router)).toBe("/t/app/a");

    api.setRootPath(`${api.getRootPath()}/v2`);

    expect(urlOf(router)).toBe("/t/app/v2/a");

    router.dispose();
  });

  it("the last registered interceptor runs first", () => {
    const { router, api } = rig();

    api.addInterceptor("setRootPath", (next, rootPath) =>
      next(`${rootPath}/inner`),
    );
    api.addInterceptor("setRootPath", (next, rootPath) =>
      next(`${rootPath}/outer`),
    );
    api.setRootPath("/app");

    expect(urlOf(router)).toBe("/app/outer/inner/a");

    router.dispose();
  });

  it("a root path that leaves them where they stand keeps the tree and announces nothing", () => {
    const { router, api, moves } = rig();

    api.addInterceptor("setRootPath", (next) => next("/app"));
    api.setRootPath("/one");

    const tree = api.getTree();

    expect(api.setRootPath("/two")).toBe(true);
    expect(api.getTree()).toBe(tree);
    expect(moves).toStrictEqual([" → /app"]);
    expect(api.getRootPath()).toBe("/two");

    router.dispose();
  });

  it("a listener of the event finds the router under the new one", () => {
    const { router, api } = rig();
    const read: string[] = [];

    api.addInterceptor("setRootPath", (next, rootPath) =>
      next(`${rootPath}?lang`),
    );
    getRoutesApi(router).subscribeChanges(() => {
      read.push(api.getRootPath(), urlOf(router));
    });
    api.setRootPath("/app");

    expect(read).toStrictEqual(["/app", "/app/a?lang=fr"]);

    router.dispose();
  });

  it("CONTROL — every mutation registers its cell", () => {
    expect(REBUILDS).toHaveLength(3);
  });

  it.each(REBUILDS)("$call() builds the tree under it again", ({ change }) => {
    const { router, api } = rig();

    api.addInterceptor("setRootPath", (next, rootPath) =>
      next(`${rootPath}?lang`),
    );
    api.setRootPath("/app");

    const tree = api.getTree();

    change(getRoutesApi(router));

    expect(api.getTree()).not.toBe(tree);
    expect(urlOf(router)).toBe("/app/a?lang=fr");

    router.dispose();
  });

  it("an interceptor that passes nothing on changes nothing", () => {
    const { router, api, moves } = rig();

    api.addInterceptor("setRootPath", () => false);

    expect(api.setRootPath("/app")).toBe(false);
    expect(urlOf(router)).toBe("/a");
    expect(moves).toStrictEqual([]);
    expect(api.getRootPath()).toBe("");

    router.dispose();
  });

  it("a root path they cannot stand under is refused, whoever wrote it, and changes nothing", () => {
    const { router, api, moves } = rig([
      { name: "a", path: "/a", defaultParams: { lang: "en" } },
    ]);

    api.addInterceptor("setRootPath", (next, rootPath) =>
      next(`${rootPath}?lang`),
    );

    const ask = (): boolean => api.setRootPath("/app");

    expect(ask).toThrow(TypeError);
    // A call for the root path in force judges nothing, so the second refusal
    // says that the first one left the root path in force alone.
    expect(ask).toThrow(TypeError);
    expect(urlOf(router)).toBe("/a");
    expect(moves).toStrictEqual([]);
    expect(api.getRootPath()).toBe("");

    router.dispose();
  });

  it("a clone stands where its source does and answers the same root path, with no run of the chain", () => {
    const asked: string[] = [];
    const source = createRouter([...ROUTES], { queryParamsMode: "default" });

    source.usePlugin((router) => {
      getPluginApi(router).addInterceptor("setRootPath", (next, rootPath) => {
        asked.push(rootPath);

        return next(`${rootPath}?lang`);
      });

      return {};
    });
    getPluginApi(source).setRootPath("/app");

    const clone = cloneRouter(source);

    expect(urlOf(clone)).toBe("/app/a?lang=fr");
    expect(getPluginApi(clone).getRootPath()).toBe("/app");
    expect(asked).toStrictEqual(["/app"]);

    // The clone has the plugin, so a call made on it goes through the chain.
    getPluginApi(clone).setRootPath("/v2");

    expect(urlOf(clone)).toBe("/v2/a?lang=fr");
    expect(urlOf(source)).toBe("/app/a?lang=fr");

    clone.dispose();
    source.dispose();
  });

  it("the guard factories of a clone read the root path asked for", () => {
    const read: string[] = [];
    const source = createRouter([
      {
        name: "a",
        path: "/a",
        canActivate: (router) => {
          read.push(getPluginApi(router).getRootPath());

          return () => true;
        },
      },
    ]);

    getPluginApi(source).setRootPath("/app");

    const clone = cloneRouter(source);

    // The source compiled its guard before it had a root path.
    expect(read).toStrictEqual(["", "/app"]);

    clone.dispose();
    source.dispose();
  });
});

/** Calls made while a navigation runs, on a router that stands under `/app`. */
const IN_FLIGHT: readonly {
  readonly label: string;
  readonly asked: string;
  readonly pass: (rootPath: string) => string;
  readonly answer: boolean;
  readonly url: string;
  readonly answers: string;
}[] = [
  {
    label: "a query name added to the root path in force",
    asked: "/app",
    pass: (rootPath) => `${rootPath}?lang`,
    answer: true,
    url: "/app/a?lang=fr",
    answers: "/app",
  },
  {
    label: "another prefix, which the interceptor takes off again",
    asked: "/app/v2",
    pass: () => "/app",
    answer: true,
    url: "/app/a",
    answers: "/app/v2",
  },
  {
    label: "a query name alone, to which the interceptor adds a prefix",
    asked: "/app?debug",
    pass: (rootPath) => `/t${rootPath}`,
    answer: false,
    url: "/app/a",
    answers: "/app",
  },
];

describe("the navigation-in-flight gate judges the root path passed on (#1755, #3165)", () => {
  beforeEach(() => {
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("CONTROL — every call registers its cell", () => {
    expect(IN_FLIGHT).toHaveLength(3);
  });

  it.each(IN_FLIGHT)(
    "$label: $answer",
    async ({ asked, pass, answer, url, answers }) => {
      const { router, api } = rig();
      const heard: boolean[] = [];

      api.setRootPath("/app");
      await router.start("/app/a");

      api.addInterceptor("setRootPath", (next, rootPath) => {
        const applied = next(pass(rootPath));

        heard.push(applied);

        return applied;
      });
      router.subscribeLeave(() => {
        heard.push(api.setRootPath(asked));
      });
      await router.navigate("b");

      // The interceptor hears the answer first, then the caller.
      expect(heard).toStrictEqual([answer, answer]);
      expect(urlOf(router)).toBe(url);
      expect(api.getRootPath()).toBe(answers);

      router.dispose();
    },
  );

  // Here the root path in force is not the one asked for before the navigation.
  it("against the root path in force, and not the one asked for", async () => {
    const { router, api } = rig();
    const applied: boolean[] = [];

    api.addInterceptor("setRootPath", (next, rootPath) =>
      next(`/t${rootPath}`),
    );
    api.setRootPath("/app");
    await router.start("/t/app/a");

    router.subscribeLeave(() => {
      applied.push(api.setRootPath("/app?lang"), api.setRootPath("/v2"));
    });
    await router.navigate("b");

    expect(applied).toStrictEqual([true, false]);
    expect(urlOf(router)).toBe("/t/app/a?lang=fr");

    router.dispose();
  });
});

describe("an interceptor of setRootPath meets no call the door refuses (#3165)", () => {
  /** A rig whose interceptor keeps the root paths it was asked about. */
  const asking = (): Rig & { readonly asked: readonly string[] } => {
    const base = rig();
    const asked: string[] = [];

    base.api.addInterceptor("setRootPath", (next, rootPath) => {
      asked.push(rootPath);

      return next(rootPath);
    });

    return { ...base, asked };
  };

  it("CONTROL — a call the door takes", () => {
    const { router, api, asked } = asking();

    api.setRootPath("/app");

    expect(asked).toStrictEqual(["/app"]);

    router.dispose();
  });

  it("a call on a disposed router", () => {
    const { router, api, asked } = asking();

    router.dispose();

    expect(() => api.setRootPath("/app")).toThrow(
      expect.objectContaining({ code: errorCodes.ROUTER_DISPOSED }),
    );
    expect(asked).toStrictEqual([]);
  });

  it("a call from a tree-change listener", () => {
    const { router, api, asked } = asking();
    const thrown: unknown[] = [];

    getRoutesApi(router).subscribeChanges(() => {
      try {
        api.setRootPath("/app");
      } catch (error) {
        thrown.push(error);
      }
    });
    getRoutesApi(router).add([{ name: "c", path: "/c" }]);

    expect(thrown).toStrictEqual([
      expect.objectContaining({ code: errorCodes.REENTRANT_TREE_MUTATION }),
    ]);
    expect(asked).toStrictEqual([]);

    router.dispose();
  });

  it("a call a check refuses: the check gets the caller's argument, and gets it first", () => {
    const { router, api, asked } = asking();
    const checked: unknown[] = [];

    api.addCheck("setRootPath:entry", (rootPath) => {
      checked.push(rootPath);

      throw new TypeError("refused by the check");
    });

    expect(() => api.setRootPath("/app")).toThrow("refused by the check");
    expect(checked).toStrictEqual(["/app"]);
    expect(asked).toStrictEqual([]);

    router.dispose();
  });

  it("the same call during a navigation: the check is asked before the gate", async () => {
    const { router, api, asked } = asking();
    const thrown: unknown[] = [];

    api.addCheck("setRootPath:entry", () => {
      throw new TypeError("refused by the check");
    });
    await router.start("/a");
    router.subscribeLeave(() => {
      try {
        api.setRootPath("/app");
      } catch (error) {
        thrown.push(error);
      }
    });
    await router.navigate("b");

    expect(thrown).toStrictEqual([new TypeError("refused by the check")]);
    expect(asked).toStrictEqual([]);

    router.dispose();
  });
});
