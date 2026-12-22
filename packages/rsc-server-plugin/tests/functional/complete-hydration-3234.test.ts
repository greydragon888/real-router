// @vitest-environment jsdom
import { browserPluginFactory } from "@real-router/browser-plugin";
import { createRouter } from "@real-router/core";
import { hydrateRouter, serializeRouterState } from "@real-router/ssr-utils";
import { afterEach, describe, expect, it, vi } from "vitest";

import { rscServerPluginFactory } from "@real-router/rsc-server-plugin";

import type { Route, Router } from "@real-router/core";
import type { RscLoaderFn } from "@real-router/rsc-server-plugin";
import type { ReactNode } from "react";

/**
 * #3234 — `completeHydration()` moves the router to the state the address
 * shows, and that state takes the payload's `rsc` answer when the payload
 * answers for it, and its loader's otherwise. The answers are plain objects,
 * so they survive the JSON round trip.
 */

const routes = (): Route[] => [
  { name: "home", path: "/" },
  { name: "profile", path: "/users/:id" },
];

const profile: RscLoaderFn = ({ params }) =>
  ({ kind: "profile", id: params.id }) as unknown as ReactNode;

const loadProfile = vi.fn(profile);

/** The payload a server that rendered `path` ships, without `excluded`. */
async function payloadFor(
  path: string,
  excluded: string[] = [],
): Promise<string> {
  const server = createRouter(routes());

  server.usePlugin(rscServerPluginFactory({ profile: () => profile }));

  const state = await server.start(path);

  server.dispose();

  return serializeRouterState(state, { excludeContext: excluded });
}

let router: Router | undefined;

/** What the plugin warns, in order. */
const warnings: string[] = [];

/** A client router with browser-plugin and the loader, opened at `opened`. */
function clientAt(opened: string): Router {
  history.replaceState(null, "", opened);
  router = createRouter(routes(), {
    logger: {
      level: "none",
      callbackIgnoresLevel: true,
      callback: (level: string, context: string, message: string) => {
        if (level === "warn" && context === "rsc-server-plugin") {
          warnings.push(message);
        }
      },
    },
  });
  router.usePlugin(
    browserPluginFactory(),
    rscServerPluginFactory({ profile: () => loadProfile }),
  );

  return router;
}

describe("completeHydration takes the payload's rsc answer or the loader's (#3234)", () => {
  afterEach(() => {
    router?.dispose();
    router = undefined;
    loadProfile.mockClear();
    warnings.length = 0;
    history.replaceState(null, "", "/");
  });

  it("keeps the payload's answer for a query key the route does not declare", async () => {
    const client = clientAt("/users/42?utm_source=mail");

    await hydrateRouter(client, await payloadFor("/users/42"));
    await client.completeHydration?.();

    const state = client.getState();

    expect({
      search: state?.search,
      rsc: state?.context.rsc,
      loads: loadProfile.mock.calls.length,
      warnings,
    }).toStrictEqual({
      search: { utm_source: "mail" },
      rsc: { kind: "profile", id: "42" },
      loads: 0,
      warnings: [],
    });
  });

  it("loads the profile when the payload carries no answer", async () => {
    const client = clientAt("/users/42?utm_source=mail");

    await hydrateRouter(client, await payloadFor("/users/42", ["rsc"]));
    await client.completeHydration?.();

    expect({
      rsc: client.getState()?.context.rsc,
      loads: loadProfile.mock.calls.length,
    }).toStrictEqual({
      rsc: { kind: "profile", id: "42" },
      loads: 2,
    });
  });

  it("loads another profile the address shows", async () => {
    const client = clientAt("/users/7");

    await hydrateRouter(client, await payloadFor("/users/42"));
    await client.completeHydration?.();

    expect({
      rsc: client.getState()?.context.rsc,
      loads: loadProfile.mock.calls.length,
      warnings,
    }).toStrictEqual({
      rsc: { kind: "profile", id: "7" },
      loads: 1,
      warnings: [],
    });
  });
});
