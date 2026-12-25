import { createRouter, errorCodes } from "@real-router/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { api } from "../../../../shared/api";
import { store } from "../../../../shared/store";
import { connectData, REQUESTS_KEY, userKey, usersKey } from "../src/data";
import { routerOptions, routes } from "../src/routes";
import {
  connectStreams,
  EVENTS_KEY,
  PENDING_KEY,
  REFUSAL_KEY,
} from "../src/streams";

import type { User } from "../../../../shared/api";
import type { DataRequest, Loaded } from "../src/data";
import type { LoggedEvent } from "../src/streams";
import type { Router } from "@real-router/core";

/** How long the shared API takes to answer. */
const API_MS = 300;

/** The requests sent, newest first, as `[key, status]`. */
function requests(): [string, string][] {
  return ((store.get(REQUESTS_KEY) as DataRequest[] | undefined) ?? []).map(
    (request) => [request.key, request.status],
  );
}

/** The events logged, newest first, as `type detail`. */
function events(): string[] {
  return ((store.get(EVENTS_KEY) as LoggedEvent[] | undefined) ?? []).map(
    (event) => `${event.type} ${event.detail}`.trim(),
  );
}

function loaded(key: string): Loaded<unknown> | undefined {
  return store.get(key) as Loaded<unknown> | undefined;
}

function namesUnder(key: string): string[] | undefined {
  const entry = loaded(key);

  return entry?.status === "done"
    ? (entry.value as User[]).map((user) => user.name)
    : undefined;
}

describe("the rx example's streams", () => {
  let router: Router;
  let titles: string[];
  const doc = {
    get title(): string {
      return titles.at(-1) ?? "";
    },
    set title(value: string) {
      titles.push(value);
    },
  };

  beforeEach(() => {
    vi.useFakeTimers();
    titles = [];
    router = createRouter(routes, routerOptions);
    connectStreams(router, doc);
    connectData(router);
  });

  afterEach(() => {
    router.stop();
    store.clear();
    vi.useRealTimers();
  });

  describe("events$ drives the navigation status", () => {
    it("shows a navigation pending while its guard waits for the API", async () => {
      await router.start("/");

      const navigation = router.navigate("reports");

      expect(store.get(PENDING_KEY)).toBe(true);

      await vi.advanceTimersByTimeAsync(API_MS);
      await navigation;

      expect(store.get(PENDING_KEY)).toBe(false);
      expect(router.getState()?.name).toBe("reports");
    });

    it("keeps it pending when another navigation overtakes it", async () => {
      await router.start("/");

      const reports = router.navigate("reports");
      const admin = router.navigate("admin");

      await expect(reports).rejects.toMatchObject({
        code: errorCodes.TRANSITION_CANCELLED,
      });
      expect(store.get(PENDING_KEY)).toBe(true);
      expect(events().slice(0, 3)).toStrictEqual([
        "TRANSITION_LEAVE_APPROVE /admin",
        "TRANSITION_START /admin",
        "TRANSITION_CANCEL /reports",
      ]);

      await vi.advanceTimersByTimeAsync(API_MS);

      await expect(admin).rejects.toMatchObject({
        code: errorCodes.CANNOT_ACTIVATE,
      });

      expect(store.get(PENDING_KEY)).toBe(false);
    });

    it("leaves the notice of a refusal until the next navigation starts", async () => {
      await router.start("/");

      const admin = router.navigate("admin");

      await vi.advanceTimersByTimeAsync(API_MS);

      await expect(admin).rejects.toMatchObject({
        code: errorCodes.CANNOT_ACTIVATE,
      });

      expect(store.get(REFUSAL_KEY)).toStrictEqual({
        path: "/admin",
        code: errorCodes.CANNOT_ACTIVATE,
      });
      expect(router.getState()?.name).toBe("home");

      await router.navigate("users");

      expect(store.get(REFUSAL_KEY)).toBeNull();
    });

    it("names the error of a guard whose request failed", async () => {
      const failure = new TypeError("Failed to fetch");

      vi.spyOn(api, "getUser").mockRejectedValueOnce(failure);
      await router.start("/");

      await expect(router.navigate("admin")).rejects.toBe(failure);

      expect(store.get(REFUSAL_KEY)).toStrictEqual({
        path: "/admin",
        code: "TypeError",
      });
      expect(events()[0]).toBe("TRANSITION_ERROR /admin TypeError");
    });

    it("takes no navigation to the page on screen for a refusal", async () => {
      await router.start("/");

      await expect(router.navigate("home")).rejects.toMatchObject({
        code: errorCodes.SAME_STATES,
      });

      expect(store.get(REFUSAL_KEY)).toBeNull();
      expect(events()[0]).toBe(`TRANSITION_ERROR / ${errorCodes.SAME_STATES}`);
    });

    it("logs the start and each event after it, newest first, eight at most", async () => {
      await router.start("/");

      expect(events()).toStrictEqual([
        "TRANSITION_SUCCESS /",
        "TRANSITION_LEAVE_APPROVE /",
        "TRANSITION_START /",
        "ROUTER_START",
      ]);

      await router.navigate("users");

      expect(events()).toHaveLength(7);
      expect(events()[0]).toBe("TRANSITION_SUCCESS /users");

      await router.navigate("home");

      expect(events()).toHaveLength(8);
      expect(events().at(-1)).toBe("TRANSITION_LEAVE_APPROVE /");
    });
  });

  describe("state$ writes the tab's title", () => {
    it("names the page, a user's by its id", async () => {
      await router.start("/users/2");

      expect(doc.title).toBe("User #2 — Rx Streams");

      const reports = router.navigate("reports");

      await vi.advanceTimersByTimeAsync(API_MS);
      await reports;

      expect(doc.title).toBe("Reports — Rx Streams");
    });

    it("does not write it again for a change of the query alone", async () => {
      await router.start("/users");
      await router.navigate("users", {}, { q: "a" });
      await router.navigate("users", {}, { q: "al" });

      expect(titles).toStrictEqual(["Users — Rx Streams"]);
    });

    it("names a page no route matches", async () => {
      await router.start("/nowhere");

      expect(doc.title).toBe("Page not found — Rx Streams");
    });
  });

  describe("observable(router) loads the page's data through RxJS", () => {
    it("loads the users the query names", async () => {
      await router.start("/users?q=al");

      expect(requests()).toStrictEqual([[usersKey("al"), "loading"]]);

      await vi.advanceTimersByTimeAsync(API_MS);

      expect(namesUnder(usersKey("al"))).toStrictEqual(["Alice"]);
      expect(requests()).toStrictEqual([[usersKey("al"), "done"]]);
    });

    it("finds a user by role as well as by name", async () => {
      await router.start("/users?q=EDIT");
      await vi.advanceTimersByTimeAsync(API_MS);

      expect(namesUnder(usersKey("EDIT"))).toStrictEqual(["Bob"]);
    });

    it("sends nothing for another tab of the same user", async () => {
      await router.start("/users/2");
      await vi.advanceTimersByTimeAsync(API_MS);
      await router.navigate("user", { id: "2" }, { tab: "contact" });
      await vi.advanceTimersByTimeAsync(API_MS);

      expect(requests()).toStrictEqual([[userKey("2"), "done"]]);
    });

    it("aborts the request of a user the page has left", async () => {
      await router.start("/users/1");
      await router.navigate("user", { id: "2" });
      await vi.advanceTimersByTimeAsync(API_MS);

      expect(requests()).toStrictEqual([
        [userKey("2"), "done"],
        [userKey("1"), "aborted"],
      ]);
      expect(loaded(userKey("1"))).toBeUndefined();
      expect(loaded(userKey("2"))).toMatchObject({
        status: "done",
        value: { name: "Bob" },
      });
    });

    it("aborts it when the user leaves for a page that needs nothing", async () => {
      await router.start("/users");
      await router.navigate("home");
      await vi.advanceTimersByTimeAsync(API_MS);

      expect(requests()).toStrictEqual([[usersKey(""), "aborted"]]);
      expect(loaded(usersKey(""))).toBeUndefined();
    });

    it("keeps what a page loaded while it loads again", async () => {
      await router.start("/users/1");
      await vi.advanceTimersByTimeAsync(API_MS);
      await router.navigate("user", { id: "2" });
      await vi.advanceTimersByTimeAsync(API_MS);
      await router.navigate("user", { id: "1" });

      expect(loaded(userKey("1"))).toMatchObject({ status: "done" });
      expect(requests()[0]).toStrictEqual([userKey("1"), "loading"]);
    });

    it("leaves a failure in the store, and the next navigation still loads", async () => {
      vi.spyOn(api, "getUser").mockRejectedValueOnce(new Error("Server error"));

      await router.start("/users/1");
      await vi.advanceTimersByTimeAsync(0);

      expect(loaded(userKey("1"))).toStrictEqual({
        status: "failed",
        error: "Server error",
      });

      await router.navigate("user", { id: "2" });
      await vi.advanceTimersByTimeAsync(API_MS);

      expect(loaded(userKey("2"))).toMatchObject({ status: "done" });
      expect(requests()).toStrictEqual([
        [userKey("2"), "done"],
        [userKey("1"), "failed"],
      ]);
    });
  });

  it("ends every stream when the router stops, the request in flight aborted", async () => {
    await router.start("/users");
    router.stop();
    await vi.advanceTimersByTimeAsync(API_MS);

    expect(requests()).toStrictEqual([[usersKey(""), "aborted"]]);

    store.clear();
    titles = [];

    await router.start("/users/1");
    await vi.advanceTimersByTimeAsync(API_MS);

    expect(store.snapshot()).toStrictEqual({});
    expect(titles).toStrictEqual([]);
  });
});
