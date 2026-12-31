import { primeErrorSource } from "@real-router/sources";
import {
  defineComponent,
  getCurrentInstance,
  inject,
  onBeforeMount,
  onMounted,
  onScopeDispose,
  provide,
  queuePostFlushCb,
  watch,
} from "vue";

import { NavigatorKey, NO_PAGE, PageKey, RouteKey, RouterKey } from "./context";
import { pushDirectiveRouter } from "./directives/vLink";
import {
  completeHydration,
  createRouteAnnouncer,
  createScrollRestoration,
  createScrollSpy,
  createViewTransitions,
  skipPageLoadCommits,
} from "./dom-utils";
import { setupRouteProvision } from "./setupRouteProvision";

import type {
  RouteAnnouncerOptions,
  ScrollRestorationOptions,
  ScrollSpy,
  ScrollSpyOptions,
} from "./dom-utils";
import type { Router } from "@real-router/core";
import type { PropType } from "vue";

interface Disposable {
  destroy: () => void;
}

/**
 * Create a toggleable utility (announcer / scroll-restorer / scroll-spy /
 * view-transitions), and create it again when one of its sources changes. The
 * factory returns `undefined` to mean "feature disabled" — no utility is
 * created and no cleanup is wired. When a utility IS returned, its `destroy()`
 * is registered via `onCleanup`, so flipping any source (incl. the feature
 * flag) tears down the previous instance before constructing the next.
 *
 * One source per value, never one getter for them all: Vue compares each source
 * of a list with its last value, but a tuple is a new array each time a getter
 * returns it. An app that writes its options inline can give a new object at
 * each render, and a utility created again for it has not heard the navigation
 * that the last one was to announce or to scroll in a later frame.
 */
function watchToggleableUtility<V extends unknown[]>(
  sources: { [K in keyof V]: () => V[K] },
  factory: (current: V) => Disposable | undefined,
): void {
  watch(
    sources,
    (current, _prev, onCleanup) => {
      const utility = factory(current as V);

      if (utility) {
        onCleanup(() => {
          utility.destroy();
        });
      }
    },
    { immediate: true },
  );
}

export const RouterProvider = defineComponent({
  name: "RouterProvider",
  props: {
    router: {
      type: Object as PropType<Router>,
      required: true,
    },
    announceNavigation: {
      type: [Boolean, Object] as PropType<boolean | RouteAnnouncerOptions>,
      default: false,
    },
    scrollRestoration: {
      type: Object as PropType<ScrollRestorationOptions>,
    },
    scrollSpy: {
      type: Object as PropType<ScrollSpyOptions>,
    },
    viewTransitions: {
      type: Boolean,
      default: false,
    },
  },
  setup(props, { slots }) {
    // Reactive announceNavigation: setting prop true/false at runtime
    // creates/destroys the announcer accordingly.
    // `announceNavigation` accepts `true` (default announcer) or a
    // `RouteAnnouncerOptions` object (`{ prefix, getAnnouncementText }`) for
    // custom announcement text. `false` / `undefined` disables it. The utility
    // asks for the options at each announcement (#3335).
    watchToggleableUtility(
      [() => props.router, () => props.announceNavigation !== false],
      ([router, enabled]) =>
        enabled
          ? createRouteAnnouncer(
              skipPageLoadCommits(router),
              () => props.announceNavigation,
            )
          : undefined,
    );

    // The container's function: the first one as the utility is created, and a
    // later one once Vue has patched the page for it. The utility asks for it
    // inside `navigate()` too, to save the position of the page that leaves. By
    // then the app can have written the function of the next page, and an effect
    // of the app that navigates would track a read of the prop.
    let srContainer: ScrollRestorationOptions["scrollContainer"];

    watch(
      () => props.scrollRestoration?.scrollContainer,
      (container) => {
        // Not `flush: "post"`: a `<Suspense>` above that waits holds such a
        // callback, and drops it when the user comes back before it has loaded.
        queuePostFlushCb(() => {
          srContainer = container;
        });
      },
    );

    watchToggleableUtility(
      [
        () => props.router,
        () => props.scrollRestoration !== undefined,
        () => props.scrollRestoration?.mode,
        () => props.scrollRestoration?.anchorScrolling,
        () => props.scrollRestoration?.behavior,
        () => props.scrollRestoration?.storageKey,
      ],
      ([router, enabled, mode, anchorScrolling, behavior, storageKey]) => {
        if (!enabled) {
          return;
        }

        srContainer ??= props.scrollRestoration?.scrollContainer;

        return createScrollRestoration(router, {
          mode,
          anchorScrolling,
          behavior,
          storageKey,
          get scrollContainer() {
            return srContainer;
          },
        });
      },
    );

    let spy: ScrollSpy | undefined;

    watchToggleableUtility(
      [
        () => props.router,
        () => props.scrollSpy?.selector,
        () => props.scrollSpy?.rootMargin,
      ],
      ([router, selector, rootMargin]) => {
        // The one before would keep the page that it has seen last.
        spy = undefined;

        if (!selector) {
          return;
        }

        spy = createScrollSpy(router, {
          selector,
          rootMargin,
          // The spy asks in frames and events of its own, when Vue has patched the
          // page.
          get scrollContainer() {
            return props.scrollSpy?.scrollContainer;
          },
        });

        return spy;
      },
    );

    // Other options may name another container, with the same function too.
    watch(
      [() => props.scrollSpy, () => props.scrollSpy?.scrollContainer],
      () => {
        spy?.askContainer();
      },
    );

    // Reactive viewTransitions: toggling prop creates/destroys the utility.
    watchToggleableUtility(
      [() => props.router, () => props.viewTransitions],
      ([router, enabled]) =>
        enabled
          ? createViewTransitions(skipPageLoadCommits(router))
          : undefined,
    );

    // Vue calls the hook before a `v-link` below mounts, and never on a server.
    onBeforeMount(() => {
      onScopeDispose(pushDirectiveRouter(props.router, getCurrentInstance()));
    });

    // #778 P2: eagerly create the per-router error source at Provider mount so a
    // navigation error that fires BEFORE a RouterErrorBoundary mounts (a lazy app
    // shell, a failed boot navigation) is still captured. The boundary's
    // createDismissableError reuses this cached source and catches up (#765);
    // without it the error source is created lazily on boundary mount — after the
    // error — and never sees it.
    primeErrorSource(props.router);

    const { navigator, route, previousRoute, page, unsubscribe } =
      setupRouteProvision(props.router, inject(PageKey, NO_PAGE));

    onScopeDispose(unsubscribe);

    provide(RouterKey, props.router);
    provide(NavigatorKey, navigator);
    provide(RouteKey, { navigator, route, previousRoute });
    provide(PageKey, page);

    // After the first render; the features above, created in setup, hear the
    // commit it makes: the router moves from the server's state to the one the
    // address shows (#3234).
    onMounted(() => {
      completeHydration(props.router);
    });

    return () => slots.default?.();
  },
});
