import { createRouter, UNKNOWN_ROUTE } from "@real-router/core";
import {
  describe,
  beforeAll,
  beforeEach,
  afterEach,
  afterAll,
  it,
  expect,
} from "vitest";

import { browserPluginFactory } from "@real-router/browser-plugin";

import {
  createMockedBrowser,
  routerConfig,
  queryRouterConfig,
  withoutMeta,
  noop,
} from "../helpers/testUtils";

import type { Browser } from "@real-router/browser-plugin";
import type { Router, State, Unsubscribe } from "@real-router/core";

let router: Router;
let mockedBrowser: Browser;
let unsubscribe: Unsubscribe | undefined;

describe("Browser Plugin — URL", () => {
  beforeAll(() => {
    vi.spyOn(console, "error").mockImplementation(noop);
  });

  beforeEach(async () => {
    mockedBrowser = createMockedBrowser(noop);
    globalThis.history.replaceState({}, "", "/");
    router = createRouter(routerConfig, {
      defaultRoute: "home",
      queryParamsMode: "default",
    });
  });

  afterEach(() => {
    router.stop();
    unsubscribe?.();
    vi.clearAllMocks();
  });

  afterAll(() => {
    (console.error as unknown as { mockRestore?: () => void }).mockRestore?.();
  });

  describe("Core URL Operations", () => {
    describe("buildUrl", () => {
      it("builds URL without hash or base", async () => {
        router.usePlugin(browserPluginFactory({}));

        expect(router.buildUrl("home", {})).toBe("/home");
        expect(router.buildUrl("users.view", { id: "123" })).toBe(
          "/users/view/123",
        );
      });

      it("builds URL with base path", async () => {
        router.usePlugin(browserPluginFactory({ base: "/app" }));

        expect(router.buildUrl("home", {})).toBe("/app/home");
        expect(router.buildUrl("users.list", {})).toBe("/app/users/list");
      });

      it("handles special characters in base (escapeRegExp)", async () => {
        router.usePlugin(browserPluginFactory({ base: "/app.test" }));

        expect(router.buildUrl("home", {})).toBe("/app.test/home");
      });
    });

    // #1921 was verified on the PARSING direction only; these close the loop —
    // what `buildUrl` writes, `matchUrl` must read back.
    //
    // ⚠ #1920 is NOT reachable from here, measured rather than assumed: its
    // mutant leaves every cell below green. `matchUrl` is
    // `matchPath(urlToPath(url, base))`, and `safelyEncodePath` sits in
    // `getLocation` — the reload path — not in this one. The cells that hold
    // #1920 are in "safelyEncodePath on the reload path" further down; the
    // param cell here pins the buildUrl/matchUrl pair itself, nothing more.
    describe("buildUrl → matchUrl round trip (#1921)", () => {
      beforeEach(() => {
        router.usePlugin(browserPluginFactory({}));
      });

      it("survives a '://' inside the fragment", () => {
        // `encodeHashFragment` is `encodeURI` + "#"→%23, and `encodeURI` leaves
        // ":" and "/" alone — so the fragment reaches the URL as a literal
        // "://", making what buildUrl emits the exact shape #1921 mis-parsed.
        const url = router.buildUrl("home", {}, undefined, {
          hash: "back://to/here",
        });

        expect(url).toBe("/home#back://to/here");
        expect(router.matchUrl(url)?.name).toBe("home");
      });

      // ⚠ A CONTROL, not a guard, and the difference is the point: this cell
      // passes on the #1921 defect. `buildPath` percent-encodes query values, so
      // what it emits is `%3A%2F%2F` and never a literal "://" — which is why
      // the fragment above is the ONLY direction `buildUrl` can expose that
      // defect through, and why the real radius is URLs from outside (address
      // bar, a link, `matchUrl` called by hand) rather than ones we built.
      it("never emits a literal '://' in the query to begin with", () => {
        // A declared query name is required, or the mode gate drops the key
        // before it can be printed — which is why this uses `queryRouterConfig`.
        const queryRouter = createRouter(queryRouterConfig, {
          defaultRoute: "home",
          queryParamsMode: "default",
        });

        queryRouter.usePlugin(
          browserPluginFactory({}, createMockedBrowser(noop)),
        );

        const url = queryRouter.buildUrl(
          "users.list",
          {},
          { tab: "https://app.io/x" },
        );

        expect(url).toBe("/users/list?tab=https%3A%2F%2Fapp.io%2Fx");
        expect(url).not.toContain("://");
        expect(queryRouter.matchUrl(url)?.name).toBe("users.list");

        queryRouter.stop();
      });

      it("carries a reserved character in a param both ways", () => {
        const url = router.buildUrl("users.view", { id: "a/b" });

        expect(url).toBe("/users/view/a%2Fb");
        expect(router.matchUrl(url)?.params.id).toBe("a/b");
      });
    });

    // `normalizeBase` runs at factory time, so a trailing slash never reaches
    // `extractPath` — asserted rather than assumed. Of the three assertions
    // below only the last one moves under a mutant (#1921); the first two say
    // that the trailing slash changes nothing, which is the point of the cell.
    describe("a base given with a trailing slash (#1921)", () => {
      it("behaves exactly as the normalised form does", () => {
        router.usePlugin(browserPluginFactory({ base: "/app/" }));

        expect(router.buildUrl("users.view", { id: "a/b" })).toBe(
          "/app/users/view/a%2Fb",
        );
        expect(router.matchUrl("/app/users/view/a%2Fb")?.params.id).toBe("a/b");
        expect(
          router.matchUrl("/app/users/list?returnTo=https://app.io/x")?.name,
        ).toBe("users.list");
      });
    });

    describe("matchUrl (URL API)", () => {
      beforeEach(async () => {
        router.usePlugin(browserPluginFactory({}));
      });

      it("matches standard URL", async () => {
        const state = router.matchUrl("https://example.com/users/list");

        expect(withoutMeta(state!)).toStrictEqual({
          name: "users.list",
          params: {},
          path: "/users/list",
        });
      });

      it("matches a URL with undeclared query params but keeps none of them (#1575)", async () => {
        const state = router.matchUrl(
          "https://example.com/users/list?page=1&sort=asc",
        );

        // `queryParamsMode: "default"` (set on this suite's router) and
        // `users.list` declares no `?page&sort`. The URL still MATCHES — that is
        // what separates `default` from `strict` — but the keys do not become
        // state: the rebuilt `path` prints declared names only, so keeping them
        // in `search` published a state contradicting its own path (#1575).
        expect(withoutMeta(state!)).toStrictEqual({
          name: "users.list",
          params: {},
          path: "/users/list",
        });
        expect(state!.search).toStrictEqual({});
      });

      it("handles IPv6 addresses", async () => {
        const state = router.matchUrl("https://[::1]:8080/users/list");

        expect(withoutMeta(state!)).toStrictEqual({
          name: "users.list",
          params: {},
          path: "/users/list",
        });
      });

      it("handles Unicode domains", async () => {
        const state = router.matchUrl("https://例え.jp/home");

        expect(withoutMeta(state!)).toStrictEqual({
          name: "home",
          params: {},
          path: "/home",
        });
      });

      it("handles double slashes", async () => {
        const state = router.matchUrl("https://example.com//users//list");

        // Double slashes don't match route definition /users/list
        expect(state).toBeUndefined();
      });

      it("parses custom-scheme URLs and returns undefined for non-matching path", async () => {
        const state = router.matchUrl("not-a-valid-url://example.com/bogus");

        expect(state).toBeUndefined();
      });

      it("strips base from URL", async () => {
        router = createRouter(routerConfig, { defaultRoute: "home" });
        router.usePlugin(browserPluginFactory({ base: "/app" }));

        const state = router.matchUrl("https://example.com/app/users/view/42");

        expect(withoutMeta(state!)).toStrictEqual({
          name: "users.view",
          params: { id: "42" },
          path: "/users/view/42",
        });
      });

      it("does not strip base when match is not at segment boundary", async () => {
        router = createRouter(routerConfig, { defaultRoute: "home" });
        router.usePlugin(browserPluginFactory({ base: "/app" }));

        // "/appusers/list" should NOT match base "/app" — not a segment boundary
        const state = router.matchUrl("https://example.com/appusers/list");

        expect(state).toBeUndefined();
      });
    });
  });

  describe("URL Parsing Edge Cases", () => {
    beforeEach(async () => {
      router.usePlugin(browserPluginFactory({}, mockedBrowser));
    });

    it("handles file: protocol — parses path, returns undefined for non-matching route", async () => {
      const state = router.matchUrl("file:///home/user/file.html");

      expect(state).toBeUndefined();
    });

    it("handles encoded special characters in params", async () => {
      const state = router.matchUrl(
        "https://example.com/users/view/John%20Doe",
      );

      expect(state?.params.id).toBe("John Doe");
    });

    it("handles URL with port number", async () => {
      const state = router.matchUrl("http://localhost:3000/users/list");

      expect(withoutMeta(state!)).toStrictEqual({
        name: "users.list",
        params: {},
        path: "/users/list",
      });
    });

    it("handles URL with authentication", async () => {
      const state = router.matchUrl("https://user:pass@example.com/home");

      expect(withoutMeta(state!)).toStrictEqual({
        name: "home",
        params: {},
        path: "/home",
      });
    });

    it("handles relative URL resolution", async () => {
      // matchUrl uses window.location.origin as base
      const state = router.matchUrl("/users/list");

      expect(withoutMeta(state!)).toStrictEqual({
        name: "users.list",
        params: {},
        path: "/users/list",
      });
    });

    it("handles malformed URL gracefully", async () => {
      const state = router.matchUrl("not a valid url at all");

      expect(state).toBeUndefined();
    });
  });

  describe("Base Path Validation", () => {
    /**
     * These tests check whether invalid base paths cause issues.
     * According to the code analysis, base path without leading "/" might be problematic.
     */

    it("handles base path with leading slash (correct format)", async () => {
      router.usePlugin(browserPluginFactory({ base: "/app" }));

      const url = router.buildUrl("home", {});

      expect(url).toBe("/app/home");

      const url2 = router.buildUrl("users.view", { id: "123" });

      expect(url2).toBe("/app/users/view/123");
    });

    it("handles base path WITHOUT leading slash (auto-normalized)", async () => {
      // Base path "app" is automatically normalized to "/app"
      router.usePlugin(browserPluginFactory({ base: "app" }));

      const url = router.buildUrl("home", {});

      // After normalization: leading slash is added automatically
      expect(url).toBe("/app/home");

      // Normalization prevents relative path issues
      // All base paths are converted to absolute format
    });

    it("demonstrates normalization: both formats produce absolute URLs", async () => {
      router = createRouter(routerConfig, { defaultRoute: "home" });

      // Test with absolute base (already correct)
      router.usePlugin(browserPluginFactory({ base: "/app" }));
      const absoluteUrl = router.buildUrl("users.view", { id: "42" });

      expect(absoluteUrl).toBe("/app/users/view/42");

      // Test with relative base (gets normalized to absolute)
      router = createRouter(routerConfig, { defaultRoute: "home" });
      router.usePlugin(browserPluginFactory({ base: "app" }));
      const normalizedUrl = router.buildUrl("users.view", { id: "42" });

      expect(normalizedUrl).toBe("/app/users/view/42"); // Normalized to absolute!

      // After normalization: both produce the same absolute URL
      // No more relative path issues
    });

    it("shows matching behavior with normalized base path", async () => {
      router = createRouter(routerConfig, { defaultRoute: "home" });
      router.usePlugin(browserPluginFactory({ base: "app" }));

      // Try to match a URL - base "app" gets normalized to "/app"
      const state = router.matchUrl("https://example.com/app/users/list");

      // After normalization: "app" → "/app", so matching now works!
      expect(state?.name).toBe("users.list");
    });

    it("handles empty base path", async () => {
      router.usePlugin(browserPluginFactory({ base: "" }));

      const url = router.buildUrl("home", {});

      expect(url).toBe("/home");
    });

    it("handles undefined base path (default)", async () => {
      router.usePlugin(browserPluginFactory({}));

      const url = router.buildUrl("home", {});

      expect(url).toBe("/home");
    });

    it("handles base path with trailing slash (auto-normalized)", async () => {
      router.usePlugin(browserPluginFactory({ base: "/app/" }));

      const url = router.buildUrl("home", {});

      // Trailing slash is automatically removed during normalization
      expect(url).toBe("/app/home"); // No double slash - normalization removes trailing slash!
    });
  });

  describe("URL Security & Special Characters", () => {
    beforeEach(async () => {
      router.usePlugin(browserPluginFactory({}, mockedBrowser));
    });

    /**
     * These tests verify that buildUrl correctly encodes potentially
     * dangerous characters. Note: XSS protection is the responsibility
     * of the UI framework (React/Vue/Angular), NOT the routing library.
     *
     * The router's responsibility is URL encoding for browser APIs.
     */

    it("encodes HTML special characters in path params", async () => {
      // Note: matcher only validates explicit constraints (e.g., :id<\d+>)
      // Use simpler XSS attempt without parentheses
      const url = router.buildUrl("users.view", {
        id: "<script>xss</script>",
      });

      // Route-node should encode these characters for URL safety
      expect(url).not.toContain("<script>");
      expect(url).not.toContain("</script>");
      // URL-encoded version is safe for browser history API
      expect(url).toContain("%3C"); // <
      expect(url).toContain("%3E"); // >
    });

    it("encodes quotes and special chars in path params", async () => {
      const url = router.buildUrl("users.view", {
        id: '"><test>',
      });

      // These should be URL-encoded
      expect(url).not.toContain('"');
      expect(url).toContain("%22"); // "
      expect(url).toContain("%3C"); // <
    });

    it("encodes ampersands in query params", async () => {
      // Create router with query params
      router = createRouter([{ name: "search", path: "/search?q&category" }], {
        queryParamsMode: "default",
      });
      router.usePlugin(browserPluginFactory({}, mockedBrowser));

      const url = router.buildUrl(
        "search",
        {},
        {
          q: "test&debug=true",
          category: "books",
        },
      );

      // Ampersand in param value should be encoded
      expect(url).toContain("test%26debug%3Dtrue");
    });

    it("treats already-percent-encoded input as literal (double-encoding is by design)", async () => {
      // route-node treats param values as literal strings — a `%` in the input gets encoded.
      // If the caller needs the raw byte, they should pass the decoded value.
      const url = router.buildUrl("users.view", {
        id: "already%20encoded",
      });

      expect(url).toContain("already%2520encoded");
    });

    it("matches and decodes special characters correctly", async () => {
      const testId = "user<test>&more";
      const url = router.buildUrl("users.view", { id: testId });

      // Match the built URL
      const fullUrl = `https://example.com${url}`;
      const state = router.matchUrl(fullUrl);

      // Should decode back to original (route-node handles this)
      expect(state?.params.id).toBe(testId);
    });

    /**
     * Documentation test: Show proper usage with UI frameworks
     */
    it("documents safe usage patterns (documentation test)", async () => {
      // ✅ SAFE: Modern frameworks automatically escape HTML
      // React: <Link to={router.buildUrl('users.view', { id: userInput })} />
      // Vue: <router-link :to="router.buildUrl('users.view', { id: userInput })" />
      // Angular: <a [routerLink]="router.buildUrl('users.view', { id: userInput })">

      // ❌ UNSAFE: Don't use innerHTML (developer responsibility)
      // element.innerHTML = `<a href="${router.buildUrl('users.view', params)}">Link</a>`;

      // The router encodes URLs for browser history API
      const simpleParam = "user123";
      const url = router.buildUrl("users.view", { id: simpleParam });

      expect(url).toContain("user123");
    });
  });

  describe("Hash Preservation Through Navigation", () => {
    beforeEach(async () => {
      router.usePlugin(browserPluginFactory({}, mockedBrowser));
    });

    it("preserves hash when reloading the same route (path unchanged)", async () => {
      await router.start("/home");

      const replaceStateSpy = vi.spyOn(mockedBrowser, "replaceState");

      // Simulate an external fragment change (anchor click / location.hash =):
      // it sets location.hash AND fires hashchange, which is how a real browser
      // surfaces it — the plugin caches the hash from that event (#532).
      globalThis.history.replaceState(
        globalThis.history.state,
        "",
        "/home#section",
      );
      globalThis.dispatchEvent(new Event("hashchange"));

      // Reload same route — path stays the same, hash should be preserved
      await router.navigate("home", {}, undefined, { reload: true });

      // Tri-state preserve (#532): opts.hash === undefined ⇒ keep prevHash from fromState.context.url.hash
      expect(replaceStateSpy).toHaveBeenCalled();

      const lastUrl = replaceStateSpy.mock.calls.at(-1)?.[1];

      expect(lastUrl).toContain("#section");
    });

    it("preserves hash when navigating to a different route — cross-path preserve (#532)", async () => {
      // Issue #532 changed cross-path behavior: hash is preserved by default,
      // not stripped. The previous shouldPreserveHash workaround dropped hash
      // on path change — this was the cross-path-stripping bug. Tri-state
      // semantics: opts.hash === undefined ⇒ preserve current browser hash.
      await router.start("/home");

      const pushStateSpy = vi.spyOn(mockedBrowser, "pushState");

      // External fragment change (anchor / location.hash =) fires hashchange.
      globalThis.history.replaceState(
        globalThis.history.state,
        "",
        "/home#section",
      );
      globalThis.dispatchEvent(new Event("hashchange"));

      await router.navigate("users.list");

      expect(pushStateSpy).toHaveBeenCalled();

      const lastUrl = pushStateSpy.mock.calls.at(-1)?.[1];

      expect(lastUrl).toContain("#section");
    });

    it("preserves hash when navigating to same route name with different path (#532)", async () => {
      await router.start("/users/view/1");

      const pushStateSpy = vi.spyOn(mockedBrowser, "pushState");

      // External fragment change (anchor / location.hash =) fires hashchange.
      globalThis.history.replaceState(
        globalThis.history.state,
        "",
        "/users/view/1#section",
      );
      globalThis.dispatchEvent(new Event("hashchange"));

      await router.navigate("users.view", { id: "2" });

      expect(pushStateSpy).toHaveBeenCalled();

      const lastUrl = pushStateSpy.mock.calls.at(-1)?.[1];

      expect(lastUrl).toContain("#section");
    });

    it("clears hash when navigation explicitly passes opts.hash = '' (#532)", async () => {
      await router.start("/home");

      const pushStateSpy = vi.spyOn(mockedBrowser, "pushState");

      globalThis.history.replaceState(
        globalThis.history.state,
        "",
        "/home#section",
      );

      await router.navigate("users.list", {}, undefined, { hash: "" });

      const lastUrl = pushStateSpy.mock.calls.at(-1)?.[1];

      expect(lastUrl).not.toContain("#section");
    });

    it("sets hash when navigation explicitly passes opts.hash = 'value' (#532)", async () => {
      await router.start("/home");

      const pushStateSpy = vi.spyOn(mockedBrowser, "pushState");

      await router.navigate("users.list", {}, undefined, { hash: "footer" });

      const lastUrl = pushStateSpy.mock.calls.at(-1)?.[1];

      expect(lastUrl).toContain("#footer");
    });

    it("publishes state.context.url with hash and hashChanged (#532)", async () => {
      await router.start("/home");

      globalThis.history.replaceState(
        globalThis.history.state,
        "",
        "/home#anchor",
      );
      globalThis.dispatchEvent(new Event("hashchange"));

      await router.navigate("users.list");

      const state = router.getState();
      const url = (
        state!.context as {
          url?: { hash: string; hashChanged: boolean };
        }
      ).url;

      expect(url?.hash).toBe("anchor");
      expect(url?.hashChanged).toBe(true);
    });

    it("router.buildUrl(name, params, search, { hash }) appends fragment (#532)", () => {
      expect(
        router.buildUrl("users.view", { id: "1" }, undefined, {
          hash: "anchor",
        }),
      ).toBe("/users/view/1#anchor");
    });

    it("router.buildUrl returns base URL when hash option is empty string (#532)", () => {
      expect(router.buildUrl("home", {}, undefined, { hash: "" })).toBe(
        "/home",
      );
    });

    it("router.buildUrl strips leading # defensively (#532)", () => {
      expect(router.buildUrl("home", {}, undefined, { hash: "#anchor" })).toBe(
        "/home#anchor",
      );
    });

    it("router.buildUrl treats a percent-literal hash strictly — no interior decode (#1211)", () => {
      // D1=A: `{ hash: "a%20b" }` is the LITERAL fragment `a%20b` (not `a b`), so
      // the `%` is encoded → `#a%2520b`. Before #1211 normalizeHashInput's second
      // decode turned it into `a b` → `#a%20b`, splitting the plugin↔adapter policy.
      expect(router.buildUrl("home", {}, undefined, { hash: "a%20b" })).toBe(
        "/home#a%2520b",
      );
    });

    it("preserves hash on replaceHistoryState", async () => {
      await router.start("/home");

      globalThis.history.replaceState(
        globalThis.history.state,
        "",
        "/home#section",
      );

      const replaceStateSpy = vi.spyOn(mockedBrowser, "replaceState");

      router.replaceHistoryState("users.view", { id: "7" });

      expect(replaceStateSpy).toHaveBeenCalled();

      const lastUrl = replaceStateSpy.mock.calls.at(-1)?.[1];

      expect(lastUrl).toContain("#section");
    });

    it("preserves a hash set via replaceHistoryState({ hash }) through a subsequent navigate (#1212)", async () => {
      await router.start("/home");

      const pushStateSpy = vi.spyOn(mockedBrowser, "pushState");

      // The plugin's OWN replaceHistoryState sets a fragment. replaceState fires
      // NO hashchange, so the currentHash cache is only kept fresh if
      // replaceHistoryState re-syncs it (#1212 — the sibling replaceState writer
      // to the nav-write that #1019 already syncs). Without the sync, a later
      // preserve-navigate reads the stale cache and wipes the fragment.
      router.replaceHistoryState("home", {}, undefined, { hash: "ch1" });

      // A preserve-navigate (opts.hash === undefined) must carry that fragment.
      await router.navigate("users.list");

      expect(pushStateSpy).toHaveBeenCalled();

      const lastUrl = pushStateSpy.mock.calls.at(-1)?.[1];

      expect(lastUrl).toContain("#ch1");
    });

    it("does not read location.hash on the per-navigation hot path (#532 perf)", async () => {
      await router.start("/home");

      // The fragment cache is seeded once in onStart; navigations must use it,
      // not read location.hash — a per-nav location.* read forces a synchronous
      // commit of the pending pushState (the cost this cache eliminates).
      const getHashSpy = vi.spyOn(mockedBrowser, "getHash");

      await router.navigate("users.list");
      await router.navigate("home");
      await router.navigate("users.view", { id: "1" });

      expect(getHashSpy).not.toHaveBeenCalled();
    });
  });

  describe("State persistence through History API", () => {
    let currentHistoryState: State | undefined;

    beforeEach(async () => {
      mockedBrowser = createMockedBrowser((state) => {
        currentHistoryState = state;
      });
      currentHistoryState = undefined;
      router.usePlugin(browserPluginFactory({}, mockedBrowser));
    });

    it("persists name, params, and path through pushState", async () => {
      await router.start("/home");

      await router.navigate("users.view", { id: "42" });

      // history.state should contain the core state fields
      expect(currentHistoryState?.name).toBe("users.view");
      expect(currentHistoryState?.params).toStrictEqual({ id: "42" });
      expect(currentHistoryState?.path).toBe("/users/view/42");
    });

    it("updates history.state on each navigation", async () => {
      await router.start("/home");

      await router.navigate("users.list");

      expect(currentHistoryState!.name).toBe("users.list");
      expect(currentHistoryState!.path).toBe("/users/list");

      await router.navigate("users.view", { id: "99" });

      expect(currentHistoryState!.name).toBe("users.view");
      expect(currentHistoryState!.params.id).toBe("99");
      expect(currentHistoryState!.path).toBe("/users/view/99");
    });
  });

  describe("Nested Parameterized Routes", () => {
    it("buildUrl and matchUrl with /users/:userId/posts/:postId", () => {
      const nestedConfig = [
        {
          name: "users",
          path: "/users/:userId",
          children: [
            {
              name: "posts",
              path: "/posts/:postId",
            },
          ],
        },
        { name: "home", path: "/home" },
      ];
      const nestedRouter = createRouter(nestedConfig, {
        defaultRoute: "home",
      });

      nestedRouter.usePlugin(browserPluginFactory({}, mockedBrowser));

      const url = nestedRouter.buildUrl("users.posts", {
        userId: "42",
        postId: "99",
      });

      expect(url).toBe("/users/42/posts/99");

      const state = nestedRouter.matchUrl(
        "https://example.com/users/42/posts/99",
      );

      expect(state?.name).toBe("users.posts");
      expect(state?.params).toStrictEqual({ userId: "42", postId: "99" });
    });

    it("navigate with two params and verify both in state", async () => {
      const nestedConfig = [
        {
          name: "users",
          path: "/users/:userId",
          children: [
            {
              name: "posts",
              path: "/posts/:postId",
            },
          ],
        },
        { name: "home", path: "/home" },
      ];
      const nestedRouter = createRouter(nestedConfig, {
        defaultRoute: "home",
      });

      nestedRouter.usePlugin(browserPluginFactory({}, mockedBrowser));
      await nestedRouter.start("/home");

      await nestedRouter.navigate("users.posts", {
        userId: "42",
        postId: "99",
      });

      const state = nestedRouter.getState();

      expect(state?.name).toBe("users.posts");
      expect(state?.params.userId).toBe("42");
      expect(state?.params.postId).toBe("99");

      nestedRouter.stop();
    });
  });

  describe("Real Browser (no mock)", () => {
    describe("safelyEncodePath on the reload path (#1920)", () => {
      // `start()` with no argument reads `browser.getLocation()`, so every page
      // reload runs the address bar through `safelyEncodePath`. These two drive
      // the REAL history rather than the mock, because the defect only shows
      // when the path makes that round trip.
      it("keeps a reserved character in a param across a reload", async () => {
        // "a/b" can only travel inside a segment as %2F, which is exactly what
        // buildPath emits — and exactly what the old encodeURI(decodeURI(p))
        // turned into %252F, handing back "a%2Fb" and rewriting the address bar.
        globalThis.history.replaceState({}, "", "/users/view/a%2Fb");

        try {
          const realRouter = createRouter(routerConfig, {
            defaultRoute: "home",
          });

          realRouter.usePlugin(browserPluginFactory({}));

          await realRouter.start();

          expect(realRouter.getState()?.name).toBe("users.view");
          expect(realRouter.getState()?.params.id).toBe("a/b");
          expect(globalThis.location.pathname).toBe("/users/view/a%2Fb");

          realRouter.stop();
        } finally {
          globalThis.history.replaceState({}, "", "/");
        }
      });

      it("carries a truncated escape through without warning", async () => {
        const warnSpy = vi.spyOn(console, "warn").mockImplementation(noop);

        // This used to throw out of decodeURI and reach the catch. Nothing
        // decodes any more, so it is simply carried; the route still does not
        // exist, which is why the fallback below is unchanged.
        globalThis.history.replaceState({}, "", "/%E0%A4%A");

        try {
          const realRouter = createRouter(routerConfig, {
            defaultRoute: "home",
          });

          realRouter.usePlugin(browserPluginFactory({}));

          await realRouter.start();

          expect(realRouter.getState()?.name).toBe(UNKNOWN_ROUTE);
          expect(warnSpy).not.toHaveBeenCalled();

          realRouter.stop();
        } finally {
          globalThis.history.replaceState({}, "", "/");
          warnSpy.mockRestore();
        }
      });
    });
  });

  describe("The fragment of the address", () => {
    it.each([
      ["decoded", "/home#sec%20one", "sec one"],
      [
        "as the address carries it when it does not decode",
        "/home#%E0%A4%A",
        "%E0%A4%A",
      ],
    ])("start() takes the fragment %s", async (_name, address, hash) => {
      globalThis.history.replaceState({}, "", address);
      router.usePlugin(browserPluginFactory({}));

      await router.start();

      expect(router.getState()?.context.url?.hash).toBe(hash);
    });

    it("start() takes a custom browser's fragment that comes without its '#'", async () => {
      router.usePlugin(
        browserPluginFactory(
          {},
          { ...mockedBrowser, getHash: () => "sec%20one" },
        ),
      );

      await router.start("/home");

      expect(router.getState()?.context.url?.hash).toBe("sec one");
    });
  });

  describe("A not-found path the application names", () => {
    it.each([
      ["", "/app/users/list", "", "/app/users/list"],
      ["", "/users/list", "abc", "/abc"],
      ["/app", "/app/users/list", "abc", "/app/abc"],
      ["/app", "/app/users/list", "", "/app"],
    ])(
      "under base %j at %s, navigateToNotFound(%j) writes %s",
      async (base, from, path, written) => {
        globalThis.history.replaceState({}, "", from);
        router = createRouter(routerConfig, {
          defaultRoute: "home",
          allowNotFound: true,
        });
        router.usePlugin(browserPluginFactory({ base }));
        await router.start();

        router.navigateToNotFound(path);

        expect(globalThis.location.pathname).toBe(written);
      },
    );
  });

  describe("A page at the top of the table with an empty path (#3518)", () => {
    const table = [
      { name: "home", path: "" },
      { name: "users", path: "/users" },
    ];

    it("navigate() writes '/' into the address, and a reload opens the page", async () => {
      globalThis.history.replaceState({}, "", "/users");
      router = createRouter(table);
      router.usePlugin(browserPluginFactory({}));
      await router.start();
      await router.navigate("home");
      router.stop();

      const address = globalThis.location.pathname;

      router = createRouter(table);
      router.usePlugin(browserPluginFactory({}));
      await router.start();

      expect({ address, opens: router.getState()?.name }).toStrictEqual({
        address: "/",
        opens: "home",
      });
    });
  });

  describe("replaceHistoryState: the fragment it is given", () => {
    beforeEach(async () => {
      router.usePlugin(browserPluginFactory({}, mockedBrowser));
      await router.start("/home");
      globalThis.history.replaceState(
        globalThis.history.state,
        "",
        "/home#section",
      );
    });

    it.each(["", "#", "##"])("clears the fragment for %j", (hash) => {
      const replaceStateSpy = vi.spyOn(mockedBrowser, "replaceState");

      router.replaceHistoryState("users.view", { id: "7" }, undefined, {
        hash,
      });

      expect(replaceStateSpy.mock.calls.at(-1)?.[1]).toBe("/users/view/7");
    });

    it("strips the leading '#' of a fragment, and escapes the rest", () => {
      const replaceStateSpy = vi.spyOn(mockedBrowser, "replaceState");

      router.replaceHistoryState("users.view", { id: "7" }, undefined, {
        hash: "##a b#c",
      });

      expect(replaceStateSpy.mock.calls.at(-1)?.[1]).toBe(
        "/users/view/7#a%20b%23c",
      );
    });
  });

  describe("matchUrl of a URL other than a path from the root", () => {
    it.each([
      ["a query alone", "?tab=1", "index"],
      ["a fragment alone", "#top", "index"],
      ["the empty string", "", "index"],
      ["a path without its leading '/'", "users/list", "users.list"],
      ["a scheme in capitals", "HTTPS://EXAMPLE.COM/users/list", "users.list"],
    ])("%s (%j) matches %s", (_name, url, route) => {
      router.usePlugin(browserPluginFactory({}));

      expect(router.matchUrl(url)?.name).toBe(route);
    });
  });
});
