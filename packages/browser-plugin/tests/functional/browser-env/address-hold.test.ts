import { createRouter, UNKNOWN_ROUTE } from "@real-router/core";
import { getPluginApi } from "@real-router/core/api";
import { describe, expect, it, vi } from "vitest";

import { createAddressHold } from "../../../src/browser-env";

import type { SearchParams, State } from "@real-router/core";

/**
 * #3234 — the hold behind `holdAddress()`. A URL plugin asks `verdict` before
 * a commit writes its entry; navigation-plugin asks `peek` when a transition
 * starts, which changes nothing.
 */

const router = createRouter([
  { name: "home", path: "/" },
  { name: "products", path: "/products?page" },
]);
const api = getPluginApi(router);

const state = (name: string, search: SearchParams = {}): State =>
  api.makeState(name, {}, search);
const notFound = (path: string): State =>
  api.makeState(UNKNOWN_ROUTE, {}, {}, path);

describe("createAddressHold (#3234)", () => {
  it("holds nothing before holdAddress()", () => {
    const hold = createAddressHold(router);

    expect({
      peek: hold.peek(state("home")),
      verdict: hold.verdict(state("home")),
    }).toStrictEqual({ peek: undefined, verdict: undefined });
  });

  it("holds the first commit, then each commit of that state", () => {
    const hold = createAddressHold(router);

    hold.holdAddress();

    expect([
      hold.verdict(state("products")),
      hold.verdict(state("products")),
    ]).toStrictEqual(["hold", "hold"]);
  });

  it("ends at a commit of another state, after which nothing is held", () => {
    const hold = createAddressHold(router);

    hold.holdAddress();
    hold.verdict(state("products"));

    expect([
      hold.verdict(state("products", { page: "2" })),
      hold.verdict(state("products")),
    ]).toStrictEqual(["end", undefined]);
  });

  it("answers peek() without changing what verdict() answers", () => {
    const hold = createAddressHold(router);

    hold.holdAddress();

    const beforeCommit = hold.peek(state("home"));

    hold.verdict(state("products"));

    expect({
      beforeCommit,
      same: hold.peek(state("products")),
      other: hold.peek(state("home")),
      verdict: hold.verdict(state("products")),
    }).toStrictEqual({
      beforeCommit: "hold",
      same: "hold",
      other: "end",
      verdict: "hold",
    });
  });

  it("tells two not-found states apart by their paths", () => {
    const hold = createAddressHold(router);

    hold.holdAddress();
    hold.verdict(notFound("/a"));

    expect([
      hold.verdict(notFound("/a")),
      hold.verdict(notFound("/b")),
    ]).toStrictEqual(["hold", "end"]);
  });

  it("ends a not-found hold at a commit of a route", () => {
    const hold = createAddressHold(router);

    hold.holdAddress();
    hold.verdict(notFound("/a"));

    expect(hold.verdict(state("home"))).toBe("end");
  });

  it("ends at its release, and calls onRelease when it held a commit", () => {
    const onRelease = vi.fn();
    const hold = createAddressHold(router, onRelease);
    const release = hold.holdAddress();

    hold.verdict(state("products"));
    release();

    expect({
      verdict: hold.verdict(state("products")),
      released: onRelease.mock.calls.length,
    }).toStrictEqual({ verdict: undefined, released: 1 });
  });

  it("calls onRelease for a hold released before it held a commit", () => {
    const onRelease = vi.fn();
    const hold = createAddressHold(router, onRelease);

    hold.holdAddress()();

    expect(onRelease).toHaveBeenCalledTimes(1);
  });

  it("changes nothing when released after a commit of another state ended it", () => {
    const onRelease = vi.fn();
    const hold = createAddressHold(router, onRelease);
    const release = hold.holdAddress();

    hold.verdict(state("products"));
    hold.verdict(state("home"));
    release();

    expect(onRelease).not.toHaveBeenCalled();
  });

  it("replaces an earlier hold, whose release then changes nothing", () => {
    const onRelease = vi.fn();
    const hold = createAddressHold(router, onRelease);
    const first = hold.holdAddress();

    hold.holdAddress();
    first();

    expect({
      verdict: hold.verdict(state("home")),
      released: onRelease.mock.calls.length,
    }).toStrictEqual({ verdict: "hold", released: 0 });
  });

  it("a release with no onRelease ends the hold", () => {
    const hold = createAddressHold(router);
    const release = hold.holdAddress();
    const first = hold.verdict(state("products"));

    release();

    expect({
      first,
      after: hold.verdict(state("products")),
    }).toStrictEqual({ first: "hold", after: undefined });
  });
});
