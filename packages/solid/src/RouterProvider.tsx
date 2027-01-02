import { getNavigator } from "@real-router/core";
import { primeErrorSource } from "@real-router/sources";
import { createEffect, createSignal, onSettled, untrack } from "solid-js";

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
import { createRootPage, PageContext } from "./page";

import type {
  RouteAnnouncerOptions,
  ScrollRestorationOptions,
  ScrollSpyOptions,
} from "./dom-utils";
import type { Router } from "@real-router/core";
import type { SubscribeState } from "@real-router/core/types";
import type { JSX } from "@solidjs/web";
import type { ParentProps } from "solid-js";

export interface RouterProviderProps {
  router: Router;
  announceNavigation?: boolean | RouteAnnouncerOptions;
  scrollRestoration?: ScrollRestorationOptions;
  scrollSpy?: ScrollSpyOptions;
  viewTransitions?: boolean;
}

/** Makes the helper of an option once the page is there, for as long as the provider. */
function mountFeature<Given>(
  given: Given | false | undefined,
  create: (given: Given) => { destroy: () => void },
): void {
  if (!given) {
    return;
  }

  onSettled(() => {
    const handle = create(given);

    return () => {
      handle.destroy();
    };
  });
}

/**
 * Runs what a commit of the router asks for once Solid has shown its page: data
 * that a page reads outside a `<Loading>` keeps the page before it on screen
 * until it comes, while the router has moved on.
 */
function createPageQueue(): (run: () => void) => void {
  const waiting: (() => void)[] = [];
  let ran = 0;
  const [asked, setAsked] = createSignal(0, { ownedWrite: true });

  createEffect(asked, (count) => {
    const shown = waiting.splice(0, count - ran);

    ran = count;

    for (const run of shown) {
      run();
    }
  });

  return (run) => {
    waiting.push(run);
    setAsked(ran + waiting.length);
  };
}

// A copy, for the fields of the app's object can be reactive, as `omit` and a
// store make them. By name: the object can hold more, such as the `children`
// of a component that hands over its own props.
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
  props: ParentProps<RouterProviderProps>,
): JSX.Element {
  const router = untrack(() => props.router);
  const navigator = getNavigator(router);

  // Before a RouterErrorBoundary mounts, so an error that comes first is kept
  // (#778).
  primeErrorSource(router);

  const { routeSignal, routeSelector } = createRouteSelector(router);
  const page = createRootPage(router, routeSignal);
  const whenShown = createPageQueue();
  // In a frame of its own: the helpers call functions of the app, and an error of
  // one inside an effect would stop every signal on the page.
  const inShownFrame = (run: () => void): void => {
    whenShown(() => {
      requestAnimationFrame(run);
    });
  };

  // What the app gives now: the announcer asks for it in a later frame
  // (#3335). The effect is made here, for nothing reactive can be created in
  // `onSettled`.
  const readAnnouncer = (): RouterProviderProps["announceNavigation"] => {
    const given = props.announceNavigation;

    return !given || given === true ? given : copyAnnouncerOptions(given);
  };

  let announcerOptions = untrack(readAnnouncer);

  if (announcerOptions) {
    createEffect(readAnnouncer, {
      effect: (given) => {
        announcerOptions = given;
      },
      error: () => {
        // Options that can answer no more, as ones over a user who has signed
        // out, leave their last answer.
      },
    });
  }

  mountFeature(announcerOptions, () => {
    const announced = skipPageLoadCommits(router);
    const shown = Object.create(announced, {
      subscribe: {
        value: (announce: (commit: SubscribeState) => void) =>
          announced.subscribe((commit) => {
            whenShown(() => {
              announce(commit);
            });
          }),
      },
    }) as Router;

    return createRouteAnnouncer(shown, () => announcerOptions);
  });

  // A copy: the options stay the ones of the mount, and the fields of the app's
  // object can be reactive here as well.
  const scrollRestoration = untrack(() => {
    const given = props.scrollRestoration;

    return (
      given && {
        mode: given.mode,
        anchorScrolling: given.anchorScrolling,
        behavior: given.behavior,
        storageKey: given.storageKey,
        scrollContainer: given.scrollContainer,
      }
    );
  });

  mountFeature(scrollRestoration, (options) =>
    createScrollRestoration(router, options, inShownFrame),
  );

  const scrollSpy = untrack(() => {
    const given = props.scrollSpy;

    return (
      !!given?.selector && {
        selector: given.selector,
        rootMargin: given.rootMargin,
        scrollContainer: given.scrollContainer,
      }
    );
  });

  mountFeature(scrollSpy, (options) =>
    createScrollSpy(router, options, inShownFrame),
  );
  mountFeature(
    untrack(() => props.viewTransitions),
    () => createViewTransitions(skipPageLoadCommits(router)),
  );

  // After the first render, and after the features above, which hear the
  // commit it makes: the router moves from the server's state to the one the
  // address shows (#3234).
  onSettled(() => {
    completeHydration(router);
  });

  return (
    <RouterContext value={{ router, navigator, routeSelector }}>
      <RouteContext value={routeSignal}>
        <PageContext value={page}>{props.children}</PageContext>
      </RouteContext>
    </RouterContext>
  );
}
