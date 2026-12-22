// #2141 — `buildUrl` and `replaceHistoryState` read the caller's fragment slot
// once: the tri-state is decided on the value that is then printed.
//
// Two reads of a slot on an object the APPLICATION owns would let a value that
// answers differently between them be gated on one and printed from the other
// — the #1899 ask-then-take shape, on the URL a plugin hands back.
import { createRouter } from "@real-router/core";
import { describe, expect, it, vi } from "vitest";

import { browserPluginFactory } from "@real-router/browser-plugin";

import { createMockedBrowser, routerConfig } from "../../helpers/testUtils";

import type { Browser } from "@real-router/browser-plugin";
import type { Router } from "@real-router/core";

describe("#2141 — the fragment slot is gated and printed from one read", () => {
  const driftingOpts = (counter: { n: number }): { hash?: string } =>
    new Proxy(
      {},
      {
        get(target, key, receiver): unknown {
          if (key === "hash") {
            counter.n += 1;

            return counter.n === 1 ? "FIRST" : "SECOND";
          }

          return Reflect.get(target, key, receiver) as unknown;
        },
      },
    );

  const routerOver = (browser?: Browser): Router => {
    const router = createRouter(routerConfig, {});

    router.usePlugin(browserPluginFactory({}, browser));

    return router;
  };

  it("buildUrl prints the fragment the gate admitted", () => {
    const counter = { n: 0 };
    const url = routerOver().buildUrl(
      "users.list",
      {},
      {},
      driftingOpts(counter),
    );

    expect({ url, reads: counter.n }).toStrictEqual({
      url: "/users/list#FIRST",
      reads: 1,
    });
  });

  it("replaceHistoryState decides the tri-state on the read it uses", async () => {
    // ⚠ The SECOND site, and it needed its own cell: reverting this one alone
    // left the whole browser-plugin suite green. `forwardState` taught the same
    // lesson in #2143 — a sibling call site is not covered by analogy.
    const browser = createMockedBrowser(() => undefined);
    const router = routerOver(browser);

    globalThis.history.replaceState(null, "", "/home#current");
    await router.start();

    const replaceState = vi.spyOn(browser, "replaceState");
    const counter = { n: 0 };

    router.replaceHistoryState("users.list", {}, {}, driftingOpts(counter));

    expect({
      url: replaceState.mock.calls.at(-1)?.[1],
      reads: counter.n,
    }).toStrictEqual({ url: "/users/list#FIRST", reads: 1 });

    router.stop();
    globalThis.history.replaceState(null, "", "/");
  });

  it("CONTROL — an absent slot still prints no fragment, and a real one prints", () => {
    // Without this the row above passes on a `buildUrl` that stopped consulting
    // the slot at all.
    const router = routerOver();

    expect({
      absent: router.buildUrl("users.list", {}, {}, undefined),
      empty: router.buildUrl("users.list", {}, {}, {}),
      real: router.buildUrl("users.list", {}, {}, { hash: "section" }),
    }).toStrictEqual({
      absent: "/users/list",
      empty: "/users/list",
      real: "/users/list#section",
    });
  });
});
