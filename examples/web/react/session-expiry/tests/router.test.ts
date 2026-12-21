import { events, UNKNOWN_ROUTE } from "@real-router/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { ProductSort } from "../../../../shared/api";
import type { ApiRequest } from "../src/requests";
import type { Router, State } from "@real-router/core";

/** How long the shared API takes to answer. */
const LOAD_MS = 300;

type Api = typeof import("../../../../shared/api");
type Store = typeof import("../../../../shared/store");
type Cache = typeof import("../src/cache");
type Data = typeof import("../src/data");
type Session = typeof import("../src/session");
type SignIn = typeof import("../src/signIn");

// The shared API keeps its sessions, and the example its store and cache, in
// modules: each test imports them again.
let api: Api["api"];
let store: Store["store"];
let cache: Cache["cache"];
let data: Data;
let session: Session;
let signIn: SignIn;
let router: Router;

/** The requests sent, oldest first, as `[label, status]`. */
function requests(): [string, string][] {
  return ((store.get("requests") as ApiRequest[] | undefined) ?? [])
    .map((request): [string, string] => [request.label, request.status])
    .toReversed();
}

/** The names of the products the cache holds for a page of the list. */
function shown(sort: ProductSort, page: number): unknown {
  return (
    cache.get(data.productsKey({ sort, page })) as
      { name: string }[] | undefined
  )?.map((product) => product.name);
}

/** Signs `email` in from the sign-in page, and waits for the page it opens. */
async function signInAs(email: string): Promise<void> {
  const signedIn = api.signIn(email, "secret");

  await vi.advanceTimersByTimeAsync(LOAD_MS);

  const started = await signedIn;

  if (started === null) {
    throw new Error(`No user has ${email}`);
  }

  await signIn.startSession(router, started);
}

/** The token of the current session, which a test ends as the server would. */
function token(): string {
  const current = session.currentSession();

  if (current === null) {
    throw new Error("Not signed in");
  }

  return current.token;
}

/** The state the router is on. */
function onScreen(): State {
  const state = router.getState();

  if (state === undefined) {
    throw new Error("The router is not on a state");
  }

  return state;
}

/** Every `login` the router committed, as the `?returnTo` it carried. */
function trackSignIns(): unknown[] {
  const returnTos: unknown[] = [];

  router.subscribe(({ route }) => {
    if (route.name === "login") {
      returnTos.push(route.search.returnTo);
    }
  });

  return returnTos;
}

describe("a session the API ends under an open page", () => {
  beforeEach(async () => {
    vi.useFakeTimers();
    vi.resetModules();
    ({ api } = await import("../../../../shared/api"));
    ({ store } = await import("../../../../shared/store"));
    ({ cache } = await import("../src/cache"));
    data = await import("../src/data");
    session = await import("../src/session");
    signIn = await import("../src/signIn");

    const { createAppRouter } = await import("../src/router");

    router = createAppRouter();
  });

  afterEach(() => {
    router.stop();
    vi.useRealTimers();
  });

  it("sends a signed-out deep link to sign in, and returns to it with its query", async () => {
    await router.start("/products?sort=price&page=2");
    await vi.advanceTimersByTimeAsync(0);

    expect(router.getState()?.name).toBe("login");
    expect(router.getState()?.search.returnTo).toBe(
      "/products?sort=price&page=2",
    );

    await signInAs("alice@example.com");

    expect(router.getState()?.path).toBe("/products?sort=price&page=2");

    await vi.advanceTimersByTimeAsync(LOAD_MS);

    expect(shown("price", 2)).toStrictEqual(["Laptop"]);
    expect(requests()).toStrictEqual([["products?sort=price&page=2", "done"]]);
  });

  it("signs out on the 401 of the next navigation's load, and returns to that page", async () => {
    await router.start("/login");
    await signInAs("alice@example.com");
    await vi.advanceTimersByTimeAsync(LOAD_MS);

    const signIns = trackSignIns();

    api.endSession(token());
    await router.navigate("products", {}, { sort: "price", page: 2 });
    await vi.advanceTimersByTimeAsync(LOAD_MS);

    expect(signIns).toStrictEqual(["/products?sort=price&page=2"]);
    expect(session.currentSession()).toBeNull();
    expect(store.get(session.EXPIRED_KEY)).toBe(true);
    expect(cache.snapshot()).toStrictEqual({});
    expect(requests()).toStrictEqual([
      ["products?sort=name&page=1", "done"],
      ["products?sort=price&page=2", "401"],
    ]);

    await signInAs("alice@example.com");
    await vi.advanceTimersByTimeAsync(LOAD_MS);

    expect(router.getState()?.path).toBe("/products?sort=price&page=2");
    expect(store.get(session.EXPIRED_KEY)).toBe(false);
    expect(shown("price", 2)).toStrictEqual(["Laptop"]);
  });

  it("signs out when the session ends while the page's load is in flight", async () => {
    await router.start("/login?returnTo=%2Fproducts%3Fsort%3Ddate");
    await signInAs("bob@example.com");
    await vi.advanceTimersByTimeAsync(LOAD_MS / 2);

    const signIns = trackSignIns();

    api.endSession(token());
    await vi.advanceTimersByTimeAsync(LOAD_MS / 2);

    expect(signIns).toStrictEqual(["/products?sort=date"]);
    expect(requests()).toStrictEqual([["products?sort=date&page=1", "401"]]);
    expect(shown("date", 1)).toBeUndefined();
  });

  it("signs out on the 401 of a request outside the router, and keeps the page's query", async () => {
    await router.start("/login?returnTo=%2Fproducts%3Fsort%3Dprice%26page%3D2");
    await signInAs("alice@example.com");
    await vi.advanceTimersByTimeAsync(LOAD_MS);

    const signIns = trackSignIns();

    api.endSession(token());
    data.refreshProducts(router, onScreen());

    // The rows stay on screen until the answer.
    expect(shown("price", 2)).toStrictEqual(["Laptop"]);

    await vi.advanceTimersByTimeAsync(LOAD_MS);

    expect(signIns).toStrictEqual(["/products?sort=price&page=2"]);
    // The ended session leaves nothing behind, its 401 included.
    expect(cache.snapshot()).toStrictEqual({});
  });

  it("aborts the page's load in flight when a 401 signs out", async () => {
    await router.start("/login");
    await signInAs("alice@example.com");
    await vi.advanceTimersByTimeAsync(LOAD_MS);

    data.refreshProducts(router, onScreen());
    api.endSession(token());
    await router.navigate("products", {}, { sort: "name", page: 2 });
    await vi.advanceTimersByTimeAsync(LOAD_MS);

    expect(requests()).toStrictEqual([
      ["products?sort=name&page=1", "done"],
      ["products?sort=name&page=1", "401"],
      ["products?sort=name&page=2", "aborted"],
    ]);
    expect(router.getState()?.search.returnTo).toBe(
      "/products?sort=name&page=2",
    );
  });

  it("signs out once when several requests of the ended session answer 401", async () => {
    await router.start("/login");
    await signInAs("alice@example.com");
    await vi.advanceTimersByTimeAsync(LOAD_MS);

    const first = onScreen();
    const signIns = trackSignIns();

    data.refreshProducts(router, first);
    await router.navigate("products", {}, { sort: "name", page: 2 });
    data.refreshProducts(router, onScreen());
    api.endSession(token());
    await vi.advanceTimersByTimeAsync(LOAD_MS);

    expect(requests()).toStrictEqual([
      ["products?sort=name&page=1", "done"],
      ["products?sort=name&page=1", "401"],
      ["products?sort=name&page=2", "aborted"],
      ["products?sort=name&page=2", "401"],
    ]);
    expect(signIns).toStrictEqual(["/products?sort=name&page=2"]);
    expect(router.getState()?.search.returnTo).toBe(
      "/products?sort=name&page=2",
    );
  });

  it("opens a page the cache holds without a request", async () => {
    await router.start("/login");
    await signInAs("alice@example.com");
    await vi.advanceTimersByTimeAsync(LOAD_MS);
    await router.navigate("products", {}, { sort: "name", page: 2 });
    await vi.advanceTimersByTimeAsync(LOAD_MS);
    await router.navigate("products", {}, { sort: "name", page: 1 });
    await vi.advanceTimersByTimeAsync(LOAD_MS);

    expect(requests()).toStrictEqual([
      ["products?sort=name&page=1", "done"],
      ["products?sort=name&page=2", "done"],
    ]);
  });

  it("leaves a signed-in user on the 404 of an address the private tree does not hold", async () => {
    await router.start("/login");
    await signInAs("alice@example.com");

    const errors: unknown[] = [];
    // The copy of core the router was built by, which `resetModules` renews.
    const { getPluginApi } = await import("@real-router/core/api");

    getPluginApi(router).addEventListener(
      events.TRANSITION_ERROR,
      (_to, _from, error) => {
        errors.push(error);
      },
    );
    router.navigateToNotFound("/nowhere");
    await vi.advanceTimersByTimeAsync(0);

    expect(errors).toStrictEqual([]);

    expect(router.getState()?.name).toBe(UNKNOWN_ROUTE);
    expect(router.getState()?.path).toBe("/nowhere");
  });

  it("signs out on request: home opens, and a later 401 of that session changes nothing", async () => {
    await router.start("/login");
    await signInAs("carol@example.com");
    await vi.advanceTimersByTimeAsync(LOAD_MS);

    data.refreshProducts(router, onScreen());
    await session.signOut(router);
    await vi.advanceTimersByTimeAsync(LOAD_MS);

    expect(router.getState()?.name).toBe("home");
    expect(store.get(session.EXPIRED_KEY)).not.toBe(true);
    expect(requests().at(-1)).toStrictEqual([
      "products?sort=name&page=1",
      "401",
    ]);
  });
});

describe("Back and Forward inside a session", () => {
  /** The state the next navigation commits: `back()` and `forward()` return nothing. */
  function nextCommit(): Promise<State> {
    return new Promise((resolve) => {
      const unsubscribe = router.subscribe(({ route }) => {
        unsubscribe();
        resolve(route);
      });
    });
  }

  beforeEach(async () => {
    vi.useFakeTimers();
    vi.resetModules();
    ({ api } = await import("../../../../shared/api"));
    ({ store } = await import("../../../../shared/store"));
    ({ cache } = await import("../src/cache"));
    data = await import("../src/data");
    session = await import("../src/session");
    signIn = await import("../src/signIn");

    const { createAppRouter } = await import("../src/router");
    // Imported after the reset, as the router is: the plugin reads the copy
    // of core the router was built by.
    const { memoryPluginFactory } = await import("@real-router/memory-plugin");

    router = createAppRouter();
    router.usePlugin(memoryPluginFactory());
    await router.start("/login");
    await signInAs("alice@example.com");
    await vi.advanceTimersByTimeAsync(LOAD_MS);
  });

  afterEach(() => {
    router.stop();
    vi.useRealTimers();
  });

  it("shows each page from the cache, without a request", async () => {
    await router.navigate("products", {}, { sort: "name", page: 2 });
    await vi.advanceTimersByTimeAsync(LOAD_MS);

    let commit = nextCommit();

    router.back();

    await expect(commit).resolves.toMatchObject({ path: "/products" });
    expect(shown("name", 1)).toStrictEqual(["Keyboard", "Laptop"]);

    commit = nextCommit();
    router.forward();

    await expect(commit).resolves.toMatchObject({
      path: "/products?sort=name&page=2",
    });
    expect(shown("name", 2)).toStrictEqual(["Monitor"]);
    expect(requests()).toStrictEqual([
      ["products?sort=name&page=1", "done"],
      ["products?sort=name&page=2", "done"],
    ]);
  });

  it("aborts the page it leaves on Back, and signs out to it on the 401 of Forward", async () => {
    await router.navigate("products", {}, { sort: "name", page: 2 });

    let commit = nextCommit();

    router.back();
    await commit;
    await vi.advanceTimersByTimeAsync(LOAD_MS);

    expect(shown("name", 2)).toBeUndefined();

    const signIns = trackSignIns();

    api.endSession(token());
    commit = nextCommit();
    router.forward();

    await expect(commit).resolves.toMatchObject({
      path: "/products?sort=name&page=2",
    });

    await vi.advanceTimersByTimeAsync(LOAD_MS);

    expect(signIns).toStrictEqual(["/products?sort=name&page=2"]);
    expect(requests()).toStrictEqual([
      ["products?sort=name&page=1", "done"],
      ["products?sort=name&page=2", "aborted"],
      ["products?sort=name&page=2", "401"],
    ]);
  });
});
