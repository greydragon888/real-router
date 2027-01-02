import { createRouter } from "@real-router/core";
import { afterEach, describe, expect, it } from "vitest";

import { hashPluginFactory } from "@real-router/hash-plugin";

import { routerConfig } from "../helpers/testUtils";

import type { Router } from "@real-router/core";

/**
 * The router path hash-plugin reads off an address — `getLocation()`, what
 * `start()` starts from — and off a URL it is handed — `matchUrl()`. The hash
 * carries the route; the query rides inside it, or outside when it has none.
 */

const routerWith = (hashPrefix = ""): Router => {
  const router = createRouter(routerConfig, { queryParamsMode: "loose" });

  router.usePlugin(hashPluginFactory({ hashPrefix }));

  return router;
};

/** The path the plugin reads at `address`. */
const readAt = (address: string, hashPrefix = ""): string => {
  globalThis.history.replaceState(null, "", address);

  return routerWith(hashPrefix).getLocation();
};

describe("hash-plugin: the path of an address", () => {
  afterEach(() => {
    globalThis.history.replaceState(null, "", "/");
  });

  it("reads '/' from an address with no hash, with the outer query", () => {
    expect({
      bare: readAt("/"),
      query: readAt("/?page=1"),
    }).toStrictEqual({ bare: "/", query: "/?page=1" });
  });

  it("strips the '#' and appends the outer query", () => {
    expect({
      query: readAt("/?page=1#/users"),
      nested: readAt("/#/users/42"),
    }).toStrictEqual({ query: "/users?page=1", nested: "/users/42" });
  });

  it("strips the hash prefix", () => {
    expect({
      bare: readAt("/#!/users", "!"),
      query: readAt("/?sort=asc#!/users", "!"),
    }).toStrictEqual({ bare: "/users", query: "/users?sort=asc" });
  });

  it("escapes a prefix that is a pattern character", () => {
    expect({
      dot: readAt("/#./users", "."),
      star: readAt("/#*/users", "*"),
      plus: readAt("/#+/users", "+"),
    }).toStrictEqual({ dot: "/users", star: "/users", plus: "/users" });
  });

  it("reads '/' when the hash is the prefix alone", () => {
    expect(readAt("/#!", "!")).toBe("/");
  });

  describe("one query, never two", () => {
    it("keeps the hash's own query and drops the outer one", () => {
      expect({
        outer: readAt("/?page=1#/users?sort=asc"),
        none: readAt("/#/users?sort=asc"),
        prefixed: readAt("/?page=1#!/users?sort=asc", "!"),
      }).toStrictEqual({
        outer: "/users?sort=asc",
        none: "/users?sort=asc",
        prefixed: "/users?sort=asc",
      });
    });
  });

  describe("encoding", () => {
    it("keeps the escapes the address carries, and escapes what it does not", () => {
      expect({
        cyrillic: readAt("/#/пользователи"),
        space: readAt("/#/users%20list"),
        truncated: readAt("/#/%E0%A4%A"),
        slash: readAt("/#/files/a%2Fb"),
        braces: readAt("/#/a{b}|c"),
      }).toStrictEqual({
        cyrillic:
          "/%D0%BF%D0%BE%D0%BB%D1%8C%D0%B7%D0%BE%D0%B2%D0%B0%D1%82%D0%B5%D0%BB%D0%B8",
        space: "/users%20list",
        truncated: "/%E0%A4%A",
        slash: "/files/a%2Fb",
        braces: "/a%7Bb%7D%7Cc",
      });
    });
  });
});

describe("hash-plugin: the path of a URL (matchUrl)", () => {
  it("reads back the URL of a page with an empty path, its query included (#3518)", () => {
    const router = createRouter([{ name: "home", path: "?tab" }]);

    router.usePlugin(hashPluginFactory());

    const url = router.buildUrl("home", {}, { tab: "x" });
    const state = router.matchUrl(url);

    expect({
      bare: router.buildUrl("home"),
      url,
      name: state?.name,
      search: state?.search,
    }).toStrictEqual({
      bare: "#/",
      url: "#/?tab=x",
      name: "home",
      search: { tab: "x" },
    });
  });

  it("reads the route and the query from the hash", () => {
    const state = routerWith().matchUrl(
      "https://example.com/?page=1#/users/list?sort=asc",
    );

    expect({ name: state?.name, search: state?.search }).toStrictEqual({
      name: "users.list",
      search: { sort: "asc" },
    });
  });

  it("takes the outer query when the hash has none", () => {
    const state = routerWith().matchUrl(
      "https://example.com/?sort=asc#/users/list",
    );

    expect({ name: state?.name, search: state?.search }).toStrictEqual({
      name: "users.list",
      search: { sort: "asc" },
    });
  });

  // #1921: a '://' in the hash's query emptied the hash, and the route with it.
  it.each([
    ["", "#/users/list?returnTo=https://app.io/dash"],
    ["!", "#!/users/list?returnTo=https://app.io/dash"],
  ])(
    "keeps the route when the hash's query carries '://' (prefix %j)",
    (prefix, url) => {
      const state = routerWith(prefix).matchUrl(url);

      expect({ name: state?.name, search: state?.search }).toStrictEqual({
        name: "users.list",
        search: { returnTo: "https://app.io/dash" },
      });
    },
  );

  it.each(["https://example.com/", "https://example.com/#", "/#"])(
    "reads the index route from %j",
    (url) => {
      expect(routerWith().matchUrl(url)?.name).toBe("index");
    },
  );
});
