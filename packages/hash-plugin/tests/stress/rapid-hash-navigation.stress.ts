import {
  describe,
  it,
  expect,
  beforeEach,
  afterEach,
  beforeAll,
  afterAll,
  vi,
} from "vitest";

import { createStressRouter, noop } from "./helpers";

import type { Router, Unsubscribe } from "@real-router/core";

let router: Router;
let unsubscribe: Unsubscribe;

describe("Rapid Hash Navigation", () => {
  beforeAll(() => {
    vi.spyOn(console, "warn").mockImplementation(noop);
    vi.spyOn(console, "error").mockImplementation(noop);
  });

  beforeEach(() => {
    globalThis.history.replaceState({}, "", "/");
  });

  afterEach(() => {
    router.stop();
    unsubscribe();
  });

  afterAll(() => {
    vi.restoreAllMocks();
  });

  it("200 sequential navigate() calls: final state correct, the URL and history.state agree with it", async () => {
    const result = createStressRouter();

    router = result.router;
    unsubscribe = result.unsubscribe;

    await router.start();

    for (let i = 0; i < 200; i++) {
      const name = i % 2 === 0 ? "home" : "users.list";

      await router.navigate(name);
    }

    expect(router.getState()?.name).toBe("users.list");
    expect(globalThis.location.hash).toBe("#/users/list");
    expect(globalThis.history.state).toMatchObject({
      name: "users.list",
      path: "/users/list",
    });
  });

  it("200 navigate() calls: pushState called for each", async () => {
    const result = createStressRouter();

    router = result.router;
    unsubscribe = result.unsubscribe;

    const { browser } = result;

    await router.start();

    const pushStateSpy = vi.spyOn(browser, "pushState");

    for (let i = 0; i < 200; i++) {
      const name = i % 2 === 0 ? "home" : "users.list";

      await router.navigate(name);
    }

    // One push per navigation, each with that navigation's URL.
    expect(pushStateSpy.mock.calls.map(([, url]) => url)).toStrictEqual(
      Array.from({ length: 200 }, (_, i) =>
        i % 2 === 0 ? "#/home" : "#/users/list",
      ),
    );
  });

  it("200 navigate with replace: replaceState called for each", async () => {
    const result = createStressRouter();

    router = result.router;
    unsubscribe = result.unsubscribe;

    const { browser } = result;

    await router.start();

    const replaceStateSpy = vi.spyOn(browser, "replaceState");

    for (let i = 0; i < 200; i++) {
      const name = i % 2 === 0 ? "home" : "users.list";

      await router.navigate(name, {}, undefined, { replace: true });
    }

    expect(replaceStateSpy.mock.calls.map(([, url]) => url)).toStrictEqual(
      Array.from({ length: 200 }, (_, i) =>
        i % 2 === 0 ? "#/home" : "#/users/list",
      ),
    );
    expect(router.getState()?.name).toBe("users.list");
  });

  it("100 navigate with params: all URLs use hash format", async () => {
    const result = createStressRouter();

    router = result.router;
    unsubscribe = result.unsubscribe;

    const { browser } = result;

    await router.start();

    const pushStateSpy = vi.spyOn(browser, "pushState");

    for (let i = 0; i < 100; i++) {
      await router.navigate("users.view", { id: String(i) });
    }

    expect(pushStateSpy.mock.calls.map(([, url]) => url)).toStrictEqual(
      Array.from({ length: 100 }, (_, i) => `#/users/view/${i}`),
    );

    expect(router.getState()?.name).toBe("users.view");
    expect(router.getState()?.params).toStrictEqual({ id: "99" });
  });

  it("100 replaceHistoryState calls: state unchanged, each call writes the record and URL it names", async () => {
    const result = createStressRouter();

    router = result.router;
    unsubscribe = result.unsubscribe;

    const { browser } = result;

    await router.start();

    const initialState = router.getState();
    const replaceStateSpy = vi.spyOn(browser, "replaceState");

    for (let i = 0; i < 100; i++) {
      const name = i % 2 === 0 ? "home" : "users.list";

      router.replaceHistoryState(name);
    }

    expect(replaceStateSpy.mock.calls.map(([, url]) => url)).toStrictEqual(
      Array.from({ length: 100 }, (_, i) =>
        i % 2 === 0 ? "#/home" : "#/users/list",
      ),
    );
    expect(globalThis.location.hash).toBe("#/users/list");
    expect(globalThis.history.state).toMatchObject({
      name: "users.list",
      params: {},
      path: "/users/list",
    });
    expect(router.getState()).toBe(initialState);
  });

  it("100 navigate with base path: all URLs prefixed correctly", async () => {
    const result = createStressRouter({ base: "/app" });

    router = result.router;
    unsubscribe = result.unsubscribe;

    const { browser } = result;

    await router.start();

    const pushStateSpy = vi.spyOn(browser, "pushState");

    for (let i = 0; i < 100; i++) {
      const name = i % 2 === 0 ? "home" : "users.list";

      await router.navigate(name);
    }

    expect(pushStateSpy.mock.calls.map(([, url]) => url)).toStrictEqual(
      Array.from({ length: 100 }, (_, i) =>
        i % 2 === 0 ? "/app#/home" : "/app#/users/list",
      ),
    );
  });
});
