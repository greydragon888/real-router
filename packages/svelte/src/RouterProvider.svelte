<script lang="ts">
  import { getNavigator } from "@real-router/core";
  import { createRouteSource, primeErrorSource } from "@real-router/sources";
  import { setContext, untrack } from "svelte";

  import { NAVIGATOR_KEY, ROUTE_KEY, ROUTER_KEY } from "./context.js";
  import { createReactiveSource } from "./createReactiveSource.svelte.js";
  import { createRouteContext } from "./createRouteContext.svelte.js";
  import {
    completeHydration,
    createRouteAnnouncer,
    createScrollRestoration,
    createScrollSpy,
    createViewTransitions,
    skipPageLoadCommits,
  } from "./dom-utils/index.js";
  import { setRootPage } from "./page.svelte.js";

  import type {
    RouteAnnouncerOptions,
    ScrollRestorationOptions,
    ScrollSpyOptions,
  } from "./dom-utils/index.js";
  import type { Router } from "@real-router/core";
  import type { Snippet } from "svelte";

  let {
    router,
    children,
    announceNavigation,
    scrollRestoration,
    scrollSpy,
    viewTransitions,
  }: {
    router: Router;
    children: Snippet;
    announceNavigation?: boolean | RouteAnnouncerOptions | undefined;
    scrollRestoration?: ScrollRestorationOptions | undefined;
    scrollSpy?: ScrollSpyOptions | undefined;
    viewTransitions?: boolean | undefined;
  } = $props();

  // What the app gives now, for the helpers below, which ask for it in a later
  // frame or event (#3335). An effect writes it, so it is as old as the page on
  // the screen: a navigation can come when the state has changed and the page
  // has not. A container is kept as its function: an options object in `$state`
  // is ahead of the page too, and an effect of the app that navigates would
  // track the read.
  let latest: {
    announceNavigation: typeof announceNavigation;
    srContainer: ScrollRestorationOptions["scrollContainer"];
  };

  $effect(() => {
    latest = {
      announceNavigation,
      srContainer: scrollRestoration?.scrollContainer,
    };
  });

  // An app may spread its options with the router among them: `$derived` tells another
  // router from another object.
  const currentRouter = $derived(router);

  /**
   * Makes a helper as the provider mounts, and again for another router. No option is
   * a dependency here: a helper made again for a new one has not heard the navigation
   * that the last one was to scroll for, or to announce, in a later frame (#3353).
   */
  function mountHelper(
    create: (given: Router) => { destroy: () => void } | undefined,
  ): void {
    $effect(() => {
      const given = currentRouter;
      const helper = untrack(() => create(given));

      return () => {
        helper?.destroy();
      };
    });
  }

  // `announceNavigation` accepts `true` (default announcer) or a
  // `RouteAnnouncerOptions` object (`{ prefix, getAnnouncementText }`) for
  // custom announcement text.
  mountHelper((given) =>
    announceNavigation
      ? createRouteAnnouncer(
          skipPageLoadCommits(given),
          () => latest.announceNavigation,
        )
      : undefined,
  );

  mountHelper((given) =>
    scrollRestoration
      ? createScrollRestoration(given, {
          mode: scrollRestoration.mode,
          anchorScrolling: scrollRestoration.anchorScrolling,
          behavior: scrollRestoration.behavior,
          storageKey: scrollRestoration.storageKey,
          get scrollContainer() {
            return latest.srContainer;
          },
        })
      : undefined,
  );

  mountHelper((given) => {
    const options = scrollSpy;

    if (!options?.selector) {
      return;
    }

    const spy = createScrollSpy(given, {
      selector: options.selector,
      rootMargin: options.rootMargin,
      // The spy asks in frames and events of its own, when Svelte has updated the
      // page.
      get scrollContainer() {
        return scrollSpy?.scrollContainer;
      },
    });

    // Other options may name another container, and so may the same function when
    // the state that it reads changes. It is called here for that state alone.
    $effect(() => {
      try {
        scrollSpy?.scrollContainer?.();
      } catch {
        // The spy calls it, too, where an error stops nothing of the app.
      }

      spy.askContainer();
    });

    return spy;
  });

  mountHelper((given) =>
    viewTransitions
      ? createViewTransitions(skipPageLoadCommits(given))
      : undefined,
  );

  // svelte-ignore state_referenced_locally
  // The router instance is stable for the provider lifetime.
  const navigator = getNavigator(router);
  // svelte-ignore state_referenced_locally
  // The route source intentionally captures the initial router instance.
  const source = createRouteSource(router);
  // #778 P2: eagerly create the per-router error source so a navigation error
  // that fires BEFORE a RouterErrorBoundary mounts (a lazy app shell, a failed
  // boot navigation) is still captured. The boundary's createDismissableError
  // reuses this cached source and catches up (#765); without it the error source
  // is created lazily on boundary mount — after the error — and never sees it.
  // svelte-ignore state_referenced_locally
  primeErrorSource(router);
  const reactive = createReactiveSource(source);
  const routeContext = createRouteContext(navigator, reactive);

  // svelte-ignore state_referenced_locally
  // Context exposes the same stable router instance for this provider.
  setContext(ROUTER_KEY, router);
  // Context exposes the navigator derived once from the stable router.
  setContext(NAVIGATOR_KEY, navigator);
  setContext(ROUTE_KEY, routeContext);
  // svelte-ignore state_referenced_locally
  // The router instance is stable for the provider lifetime.
  const show = setRootPage(router, routeContext.route);

  // After the first render, and after the effects above, which hear the
  // commit it makes: the router moves from the server's state to the one the
  // address shows (#3234).
  $effect(() => {
    completeHydration(router);
  });
</script>

{@render show(children)()}
