import { getNavigator } from "@real-router/core";
import { primeErrorSource } from "@real-router/sources";
import { createEffect, onCleanup, onMount } from "solid-js";

import { RouterContext, RouteContext } from "./context";
import { createRouteSelector } from "./createRouteSelector";
import {
  completeHydration,
  createRouteAnnouncer,
  createScrollRestoration,
  createScrollSpy,
  createViewTransitions,
  skipPageLoadCommits,
} from "./dom-utils";

import type {
  RouteAnnouncerOptions,
  ScrollRestorationOptions,
  ScrollSpyOptions,
} from "./dom-utils";
import type { Router } from "@real-router/core";
import type { ParentProps, JSX } from "solid-js";

export interface RouteProviderProps {
  router: Router;
  announceNavigation?: boolean | RouteAnnouncerOptions;
  scrollRestoration?: ScrollRestorationOptions;
  scrollSpy?: ScrollSpyOptions;
  viewTransitions?: boolean;
}

// §8.1 audit fix (LOW) — collapse three identical onMount lifecycle blocks
// into a single helper. Each opt-in feature has the same shape:
//   `if (!enabled) return; const handle = create(...); onCleanup(handle.destroy)`.
// Routing setup through this helper keeps the props.<feature> check + mount
// side-effect + cleanup wiring in one place.
function mountFeature(
  enabled: unknown,
  factory: () => { destroy: () => void },
): void {
  onMount(() => {
    if (!enabled) {
      return;
    }

    const handle = factory();

    onCleanup(() => {
      handle.destroy();
    });
  });
}

// A copy, for the fields of the app's object can be reactive, as `splitProps`
// and a store make them. By name: the object can hold more, such as the
// `children` of a component that hands over its own props.
function copyAnnouncerOptions({
  prefix,
  getAnnouncementText,
}: RouteAnnouncerOptions): RouteAnnouncerOptions {
  return {
    ...(prefix !== undefined && { prefix }),
    ...(getAnnouncementText !== undefined && { getAnnouncementText }),
  };
}

export function RouterProvider(
  props: ParentProps<RouteProviderProps>,
): JSX.Element {
  // Setup vars FIRST (§8.1 audit fix LOW #2 — semantic ordering): the router
  // subscription wiring is the core of the provider, the opt-in features
  // below ride on top of it.
  const navigator = getNavigator(props.router);

  // #778 P2: eagerly create the per-router error source so a navigation error
  // that fires BEFORE a RouterErrorBoundary mounts (a lazy app shell, a failed
  // boot navigation) is still captured. The boundary's createDismissableError
  // reuses this cached source and catches up (#765); without it the error source
  // is created lazily on boundary mount — after the error — and never sees it.
  primeErrorSource(props.router);

  const { routeSignal, routeSelector } = createRouteSelector(props.router);

  // Opt-in features wired through the shared mountFeature helper.
  mountFeature(props.announceNavigation, () => {
    // What the app gives now: the announcer asks for it in a later frame
    // (#3335).
    const read = (): RouteProviderProps["announceNavigation"] => {
      const given = props.announceNavigation;

      return !given || given === true ? given : copyAnnouncerOptions(given);
    };

    let latest = read();

    createEffect(() => {
      try {
        latest = read();
      } catch {
        // Options that can answer no more, as ones over a user who has signed
        // out, leave their last answer.
      }
    });

    return createRouteAnnouncer(
      skipPageLoadCommits(props.router),
      () => latest,
    );
  });
  // A copy: the options stay the ones of the mount. The signals of the app are
  // ahead of the listener that saves a position, so a `scrollContainer` read
  // there would be the one of the next page.
  mountFeature(props.scrollRestoration, () => {
    const given = props.scrollRestoration;

    return createScrollRestoration(props.router, {
      mode: given?.mode,
      anchorScrolling: given?.anchorScrolling,
      behavior: given?.behavior,
      storageKey: given?.storageKey,
      scrollContainer: given?.scrollContainer,
    });
  });
  onMount(() => {
    const spyOpts = props.scrollSpy;

    if (spyOpts === undefined || spyOpts.selector === "") {
      return;
    }

    const spy = createScrollSpy(props.router, spyOpts);

    onCleanup(() => {
      spy.destroy();
    });
  });
  mountFeature(props.viewTransitions, () =>
    createViewTransitions(skipPageLoadCommits(props.router)),
  );

  // After the first render, and after the features above, which hear the
  // commit it makes: the router moves from the server's state to the one the
  // address shows (#3234).
  onMount(() => {
    completeHydration(props.router);
  });

  return (
    <RouterContext.Provider
      value={{ router: props.router, navigator, routeSelector }}
    >
      <RouteContext.Provider value={routeSignal}>
        {props.children}
      </RouteContext.Provider>
    </RouterContext.Provider>
  );
}
