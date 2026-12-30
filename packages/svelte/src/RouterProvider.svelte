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

  import type {
    RouteAnnouncerOptions,
    ScrollRestorationOptions,
    ScrollSpy,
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

  // `announceNavigation` accepts `true` (default announcer) or a
  // `RouteAnnouncerOptions` object (`{ prefix, getAnnouncementText }`) for
  // custom announcement text.
  const anEnabled = $derived(
    announceNavigation !== false && announceNavigation !== undefined,
  );

  $effect(() => {
    if (!anEnabled) {
      return;
    }

    const announcer = createRouteAnnouncer(
      skipPageLoadCommits(router),
      () => latest.announceNavigation,
    );

    return () => {
      announcer.destroy();
    };
  });

  // $derived memoizes by === so inline `{ mode: "restore" }` doesn't thrash:
  // each parent re-render produces a new object ref, but .mode stays "restore"
  // → $derived returns the same primitive → $effect doesn't re-run.
  const srEnabled = $derived(scrollRestoration !== undefined);
  const srMode = $derived(scrollRestoration?.mode);
  const srAnchor = $derived(scrollRestoration?.anchorScrolling);
  const srBehavior = $derived(scrollRestoration?.behavior);
  const srStorageKey = $derived(scrollRestoration?.storageKey);

  $effect(() => {
    if (!srEnabled) {
      return;
    }

    // Pin primitive $derived deps as explicit dependencies of this effect
    // BEFORE constructing the utility. The four `void srX` reads make
    // intent unambiguous: even if `createScrollRestoration` throws after
    // partial argument evaluation (e.g. invalid `mode` rejected), every
    // srMode/srAnchor/srBehavior/srStorageKey is already in this effect's
    // dependency set — the next change to any of them re-runs the effect
    // and the utility gets rebuilt. Without these reads, the dependency
    // tracking would depend on Svelte's argument-evaluation order inside
    // the factory call, which is brittle. `scrollContainer` is no dependency:
    // the utility reads it from `latest` at every use.
    void srMode;
    void srAnchor;
    void srBehavior;
    void srStorageKey;
    const sr = createScrollRestoration(router, {
      mode: srMode,
      anchorScrolling: srAnchor,
      behavior: srBehavior,
      storageKey: srStorageKey,
      get scrollContainer() {
        return latest.srContainer;
      },
    });

    return () => {
      sr.destroy();
    };
  });

  const spyEnabled = $derived(
    scrollSpy !== undefined && scrollSpy.selector !== "",
  );
  const spySelector = $derived(scrollSpy?.selector);
  const spyRootMargin = $derived(scrollSpy?.rootMargin);

  let spy: ScrollSpy | undefined;

  $effect(() => {
    if (!spyEnabled || !spySelector) {
      return;
    }

    const options: ScrollSpyOptions = {
      selector: spySelector,
      rootMargin: spyRootMargin,
      // The spy asks in frames and events of its own, when Svelte has updated the
      // page.
      get scrollContainer() {
        return scrollSpy?.scrollContainer;
      },
    };
    // The spy asks as it is made, too, and a new answer makes no new spy.
    const given = router;
    const made = untrack(() => createScrollSpy(given, options));

    spy = made;

    return () => {
      made.destroy();
      // It would keep the page that it has seen last.
      spy = undefined;
    };
  });

  // Other options may name another container, and so may the same function when
  // the state that it reads changes. It is called here for that state alone.
  $effect(() => {
    if (!spyEnabled) {
      return;
    }

    try {
      scrollSpy?.scrollContainer?.();
    } catch {
      // The spy calls it, too, where an error stops nothing of the app.
    }

    spy?.askContainer();
  });

  $effect(() => {
    if (!viewTransitions) {
      return;
    }

    const vt = createViewTransitions(skipPageLoadCommits(router));

    return () => {
      vt.destroy();
    };
  });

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
  // Connected while the app is mounted, whether or not something reads the
  // route: a source that connected for the page that reads it would miss the
  // navigation that opened the page, and `useRouteEnter` with it.
  $effect.pre(() => source.subscribe(() => {}));
  const reactive = createReactiveSource(source);
  const routeContext = createRouteContext(navigator, reactive);

  // svelte-ignore state_referenced_locally
  // Context exposes the same stable router instance for this provider.
  setContext(ROUTER_KEY, router);
  // Context exposes the navigator derived once from the stable router.
  setContext(NAVIGATOR_KEY, navigator);
  setContext(ROUTE_KEY, routeContext);

  // After the first render, and after the effects above, which hear the
  // commit it makes: the router moves from the server's state to the one the
  // address shows (#3234).
  $effect(() => {
    completeHydration(router);
  });
</script>

{@render children()}
