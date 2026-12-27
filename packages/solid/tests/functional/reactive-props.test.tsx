// Solid's development build warns of a reactive value that a component reads outside
// JSX, a memo and an effect. An application may give the adapter reactive props, and
// what the adapter reads once must not fill its console.

import { createRouter } from "@real-router/core";
import { getPluginApi } from "@real-router/core/api";
import { fireEvent, render } from "@solidjs/testing-library";
import { createSignal, flush } from "solid-js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  Link,
  RouterErrorBoundary,
  RouterProvider,
  RouteView,
  useRoute,
  useRouteEnter,
  useRouteExit,
  useRouteNode,
  useRouteNodeStore,
  useRouterTransition,
  useRouteStore,
} from "@real-router/solid";
import {
  Await,
  createHttpStatusSink,
  HttpStatusCode,
  HttpStatusProvider,
  Streamed,
} from "@real-router/solid/ssr";

import type { Router } from "@real-router/core";
import type { JSX } from "@solidjs/web";

const sink = createHttpStatusSink();
const [changed, setChanged] = createSignal(false);

/** A reactive value: `first`, and `second` once the page has changed. */
const pick = <T,>(first: T, second: T): T => (changed() ? second : first);

function Hooks(): JSX.Element {
  useRoute();
  useRouteNode("users");
  useRouteStore();
  useRouteNodeStore("users");
  useRouterTransition();
  useRouteEnter(() => {});
  useRouteExit(() => {});

  return "hooks";
}

describe("a reactive value on its way into the adapter", () => {
  let router: Router;

  beforeEach(async () => {
    router = createRouter([
      { name: "home", path: "/" },
      { name: "users", path: "/users?sort" },
    ]);

    const claim = getPluginApi(router).claimContextNamespace("ssrDataDeferred");

    router.usePlugin(() => ({
      onTransitionSuccess: (toState) => {
        claim.write(toState, {
          first: Promise.resolve("first"),
          second: Promise.resolve("second"),
        });
      },
    }));
    await router.start("/users");
  });

  afterEach(() => {
    router.stop();
    setChanged(false);
    flush();
  });

  it.each<[name: string, Page: () => JSX.Element]>([
    ["the hooks", Hooks],
    [
      "<Link>",
      () => (
        <Link
          routeName={pick("home", "users")}
          class={pick("first", "second")}
          activeClassName={pick("on", "lit")}
        >
          {pick("first", "second")}
        </Link>
      ),
    ],
    [
      "<Link> with a query, a hash and options",
      () => (
        <Link
          routeName={pick("home", "users")}
          routeParams={pick({}, {})}
          routeSearch={pick({}, { sort: "name" })}
          routeOptions={pick({}, { replace: true })}
          activeStrict={pick(false, true)}
          ignoreQueryParams={pick(false, true)}
          hash={pick("first", "second")}
          onClick={pick(
            () => {},
            () => {},
          )}
        >
          Link
        </Link>
      ),
    ],
    [
      "<Link to>",
      () => <Link to={pick({ name: "home" }, { name: "users" })}>Link</Link>,
    ],
    [
      "<RouteView>",
      () => (
        <RouteView nodeName={pick("", "users")}>
          <RouteView.Match
            segment={pick("users", "home")}
            exact={pick(false, true)}
            fallback={pick("first", "second")}
          >
            {pick("first", "second")}
          </RouteView.Match>
          <RouteView.Self fallback={pick("first", "second")}>
            {pick("first", "second")}
          </RouteView.Self>
          <RouteView.NotFound>{pick("first", "second")}</RouteView.NotFound>
        </RouteView>
      ),
    ],
    [
      "<RouterErrorBoundary>",
      () => (
        <RouterErrorBoundary
          fallback={pick(
            () => "first",
            () => "second",
          )}
          onError={pick(
            () => {},
            () => {},
          )}
        >
          {pick("first", "second")}
        </RouterErrorBoundary>
      ),
    ],
    [
      "<Await>",
      () => (
        <Streamed fallback={pick("first", "second")}>
          <Await<string> name={pick("first", "second")}>
            {pick(
              (value) => value,
              (value) => value,
            )}
          </Await>
        </Streamed>
      ),
    ],
    [
      "<HttpStatusCode>",
      () => (
        <HttpStatusProvider sink={sink}>
          <HttpStatusCode code={pick(404, 410)} />
        </HttpStatusProvider>
      ),
    ],
  ])("%s leaves the console empty", async (_, Page) => {
    const warnings = vi.spyOn(console, "warn");
    const errors = vi.spyOn(console, "error");

    const { container } = render(() => (
      <RouterProvider
        router={pick(router, router)}
        announceNavigation={pick(true, false)}
        scrollRestoration={pick({ mode: "restore" }, { mode: "top" })}
        scrollSpy={pick({ selector: "h1[id]" }, { selector: "h2[id]" })}
        viewTransitions={pick(true, false)}
      >
        <Page />
      </RouterProvider>
    ));

    const live = async (): Promise<void> => {
      for (const anchor of container.querySelectorAll("a")) {
        fireEvent.click(anchor);
      }

      await router.navigate("missing").catch(() => {});
      await router.navigate("home").catch(() => {});
      flush();
    };

    await live();
    setChanged(true);
    flush();
    await live();

    expect(warnings.mock.calls).toStrictEqual([]);
    expect(errors.mock.calls).toStrictEqual([]);
  });
});
