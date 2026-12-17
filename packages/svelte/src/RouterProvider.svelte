<script lang="ts">
  import { getNavigator } from "@real-router/core";
  import { createRouteSource, primeErrorSource } from "@real-router/sources";
  import { setContext, untrack } from "svelte";

  import { NAVIGATOR_KEY, ROUTE_KEY, ROUTER_KEY } from "./context";
  import { createReactiveSource } from "./createReactiveSource.svelte";
  import { createRouteContext } from "./createRouteContext.svelte";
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

  // `announceNavigation` accepts `true` (default announcer) or a
  // `RouteAnnouncerOptions` object (`{ prefix, getAnnouncementText }`) for
  // custom announcement text. Derive primitives (enabled + prefix) so inline
  // `{ getAnnouncementText }` identity churn (new object ref, same prefix)
  // doesn't re-create the announcer — mirrors the scrollRestoration pattern
  // below. getAnnouncementText is read once via `untrack`, captured by the
  // utility (same rationale as scrollContainer).
  const anEnabled = $derived(
    announceNavigation !== false && announceNavigation !== undefined,
  );
  const anPrefix = $derived(
    typeof announceNavigation === "object"
      ? announceNavigation.prefix
      : undefined,
  );

  $effect(() => {
    if (!anEnabled) {
      return;
    }

    void anPrefix;
    const options = untrack(() =>
      typeof announceNavigation === "object" ? announceNavigation : undefined,
    );
    const announcer = createRouteAnnouncer(
      skipPageLoadCommits(router),
      options,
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
    // the factory call, which is brittle. Non-primitive refs (like
    // `scrollContainer` — a DOM element that changes ref every render but
    // is identity-equal in practice) are deliberately read via `untrack`
    // to keep this effect from re-running on every parent re-render.
    void srMode;
    void srAnchor;
    void srBehavior;
    void srStorageKey;
    const sr = createScrollRestoration(router, {
      mode: srMode,
      anchorScrolling: srAnchor,
      behavior: srBehavior,
      storageKey: srStorageKey,
      scrollContainer: untrack(() => scrollRestoration?.scrollContainer),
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

  $effect(() => {
    if (!spyEnabled || !spySelector) {
      return;
    }

    void spyRootMargin;
    const spy = createScrollSpy(router, {
      selector: spySelector,
      rootMargin: spyRootMargin,
      scrollContainer: untrack(() => scrollSpy?.scrollContainer),
    });

    return () => {
      spy.destroy();
    };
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
