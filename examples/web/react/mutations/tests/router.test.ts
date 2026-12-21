import { createRouter } from "@real-router/core";
import { lifecyclePluginFactory } from "@real-router/lifecycle-plugin";
import { memoryPluginFactory } from "@real-router/memory-plugin";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { UserInput } from "../../../../shared/api";
import type { DataRequest } from "../src/data";
import type { Router, State } from "@real-router/core";

/** How long the shared API takes to answer. */
const LOAD_MS = 300;

type Api = typeof import("../../../../shared/api");
type Store = typeof import("../../../../shared/store");
type Data = typeof import("../src/data");

// A save changes the shared API's users, so each test imports the modules
// again: its own users, its own store.
let api: Api["api"];
let store: Store["store"];
let data: Data;
let router: Router;

/** The requests sent, oldest first, as `[label, status]`. */
function requests(): [string, string][] {
  return ((store.get(data.REQUESTS_KEY) as DataRequest[] | undefined) ?? [])
    .map((request): [string, string] => [request.label, request.status])
    .toReversed();
}

function names(): unknown {
  return (store.get(data.USERS_KEY) as { name: string }[] | undefined)?.map(
    (user) => user.name,
  );
}

const bobby: UserInput = {
  name: " Bobby ",
  email: "BOBBY@example.com",
  role: "admin",
};

/** Imports the modules again and creates the router over them. */
async function setUp(): Promise<void> {
  vi.useFakeTimers();
  vi.resetModules();
  ({ api } = await import("../../../../shared/api"));
  ({ store } = await import("../../../../shared/store"));
  data = await import("../src/data");

  const { routerOptions, routes } = await import("../src/routes");

  router = createRouter(routes, routerOptions);
  router.usePlugin(lifecyclePluginFactory());
}

describe("a save refreshes what the screen shows, without a navigation", () => {
  beforeEach(setUp);

  afterEach(() => {
    router.stop();
    vi.useRealTimers();
  });

  it("loads the list and the user on a deep link", async () => {
    await router.start("/users/2");
    await vi.advanceTimersByTimeAsync(LOAD_MS);

    expect(requests()).toStrictEqual([
      ["users", "done"],
      ["user:2", "done"],
    ]);
    expect(store.get(data.userKey("2"))).toMatchObject({ name: "Bob" });
  });

  it("aborts the loads a committed navigation leaves behind", async () => {
    await router.start("/users/1");
    await router.navigate("users.user", { id: "3" });
    await vi.advanceTimersByTimeAsync(LOAD_MS);

    expect(requests()).toStrictEqual([
      ["users", "aborted"],
      ["user:1", "aborted"],
      ["users", "done"],
      ["user:3", "done"],
    ]);
    expect(store.get(data.userKey("1"))).toBeUndefined();
  });

  it("answers the refused fields and changes nothing", async () => {
    await router.start("/users/2");
    await vi.advanceTimersByTimeAsync(LOAD_MS);

    const saving = data.saveUser(router, "2", {
      name: "  ",
      email: "Alice@example.com",
      role: "editor",
    });

    await vi.advanceTimersByTimeAsync(LOAD_MS * 2);

    await expect(saving).resolves.toStrictEqual({
      ok: false,
      errors: {
        name: "Name is required",
        email: "alice@example.com is taken",
      },
    });
    expect(requests()).toStrictEqual([
      ["users", "done"],
      ["user:2", "done"],
      ["save user:2", "refused"],
    ]);
    expect(names()).toStrictEqual(["Alice", "Bob", "Carol"]);
  });

  it("requests the list and the user again, the old values shown meanwhile", async () => {
    await router.start("/users/2");
    await vi.advanceTimersByTimeAsync(LOAD_MS);

    const state = router.getState();
    const saving = data.saveUser(router, "2", bobby);

    await vi.advanceTimersByTimeAsync(LOAD_MS);

    await expect(saving).resolves.toStrictEqual({
      ok: true,
      user: {
        id: "2",
        name: "Bobby",
        email: "bobby@example.com",
        role: "admin",
      },
    });
    expect(requests().slice(2)).toStrictEqual([
      ["save user:2", "done"],
      ["users", "pending"],
      ["user:2", "pending"],
    ]);
    expect(store.get(data.userKey("2"))).toMatchObject({ name: "Bob" });

    await vi.advanceTimersByTimeAsync(LOAD_MS);

    expect(names()).toStrictEqual(["Alice", "Bobby", "Carol"]);
    expect(store.get(data.userKey("2"))).toMatchObject({
      name: "Bobby",
      email: "bobby@example.com",
    });
    expect(router.getState()).toBe(state);
  });

  it("finishes a save the user navigates away from, and drops the user it left", async () => {
    await router.start("/users/2");
    await vi.advanceTimersByTimeAsync(LOAD_MS);

    const saving = data.saveUser(router, "2", bobby);

    await router.navigate("users.user", { id: "3" });
    await vi.advanceTimersByTimeAsync(LOAD_MS);

    await expect(saving).resolves.toMatchObject({ ok: true });
    expect(store.get(data.userKey("2"))).toBeUndefined();

    await vi.advanceTimersByTimeAsync(LOAD_MS);

    expect(names()).toStrictEqual(["Alice", "Bobby", "Carol"]);

    await router.navigate("users.user", { id: "2" });
    await vi.advanceTimersByTimeAsync(LOAD_MS);

    expect(requests().slice(2)).toStrictEqual([
      ["save user:2", "done"],
      ["user:3", "done"],
      ["users", "done"],
      ["user:2", "done"],
    ]);
    expect(store.get(data.userKey("2"))).toMatchObject({ name: "Bobby" });
  });

  it("aborts a load in flight that read the data before the save", async () => {
    const getUsers = api.getUsers;

    // The first list answers a second late, with what it read at the start.
    vi.spyOn(api, "getUsers").mockImplementationOnce(async (signal) => {
      const users = await getUsers(signal);

      await new Promise((resolve, reject) => {
        const timer = setTimeout(resolve, 1000);

        signal?.addEventListener("abort", () => {
          clearTimeout(timer);
          reject(signal.reason as Error);
        });
      });

      return users;
    });

    await router.start("/users/2");
    await vi.advanceTimersByTimeAsync(LOAD_MS);

    const saving = data.saveUser(router, "2", bobby);

    await vi.advanceTimersByTimeAsync(LOAD_MS);
    await saving;
    await vi.advanceTimersByTimeAsync(LOAD_MS);

    expect(names()).toStrictEqual(["Alice", "Bobby", "Carol"]);

    await vi.advanceTimersByTimeAsync(2000);

    expect(names()).toStrictEqual(["Alice", "Bobby", "Carol"]);
    expect(requests()).toStrictEqual([
      ["users", "aborted"],
      ["user:2", "done"],
      ["save user:2", "done"],
      ["users", "done"],
      ["user:2", "done"],
    ]);
  });

  it("rejects the save of a user the API does not know and refreshes nothing", async () => {
    await router.start("/users/2");
    await vi.advanceTimersByTimeAsync(LOAD_MS);

    await expect(data.saveUser(router, "9", bobby)).rejects.toThrow(
      "No user #9",
    );
    expect(requests().slice(2)).toStrictEqual([["save user:9", "failed"]]);
  });
});

describe("Back and Forward show what the store holds after a save", () => {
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
    await setUp();
    router.usePlugin(memoryPluginFactory());
  });

  afterEach(() => {
    router.stop();
    vi.useRealTimers();
  });

  it("requests nothing again on Back and Forward between users it holds", async () => {
    await router.start("/users/1");
    await vi.advanceTimersByTimeAsync(LOAD_MS);
    await router.navigate("users.user", { id: "2" });
    await vi.advanceTimersByTimeAsync(LOAD_MS);

    let commit = nextCommit();

    router.back();

    await expect(commit).resolves.toMatchObject({ path: "/users/1" });
    expect(store.get(data.userKey("1"))).toMatchObject({ name: "Alice" });

    commit = nextCommit();
    router.forward();

    await expect(commit).resolves.toMatchObject({ path: "/users/2" });
    expect(store.get(data.userKey("2"))).toMatchObject({ name: "Bob" });
    expect(requests()).toStrictEqual([
      ["users", "done"],
      ["user:1", "done"],
      ["user:2", "done"],
    ]);
  });

  it("drops the user a save left on Back, and loads the saved one on Forward", async () => {
    await router.start("/users/1");
    await vi.advanceTimersByTimeAsync(LOAD_MS);
    await router.navigate("users.user", { id: "2" });
    await vi.advanceTimersByTimeAsync(LOAD_MS);

    const saving = data.saveUser(router, "2", bobby);
    let commit = nextCommit();

    router.back();

    await expect(commit).resolves.toMatchObject({ path: "/users/1" });

    await vi.advanceTimersByTimeAsync(LOAD_MS);

    await expect(saving).resolves.toMatchObject({ ok: true });
    expect(store.get(data.userKey("2"))).toBeUndefined();

    await vi.advanceTimersByTimeAsync(LOAD_MS);

    expect(names()).toStrictEqual(["Alice", "Bobby", "Carol"]);

    commit = nextCommit();
    router.forward();

    await expect(commit).resolves.toMatchObject({ path: "/users/2" });

    await vi.advanceTimersByTimeAsync(LOAD_MS);

    expect(store.get(data.userKey("2"))).toMatchObject({ name: "Bobby" });
    expect(requests()).toStrictEqual([
      ["users", "done"],
      ["user:1", "done"],
      ["user:2", "done"],
      ["save user:2", "done"],
      ["users", "done"],
      ["user:2", "done"],
    ]);
  });
});
