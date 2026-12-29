import {
  assertInInjectionContext,
  ChangeDetectorRef,
  computed,
  DestroyRef,
  inject,
  signal,
} from "@angular/core";
import { getNavigator } from "@real-router/core";
import { createLiveRouteNodeSource } from "@real-router/sources";

import { createRender, injectPage, injectPages } from "../internal/pages";
import { injectRouter } from "./injectRouter";

import type { RouteSignals } from "../types";
import type { RouteSnapshot } from "@real-router/sources";

export function injectRouteNode(nodeName: string): RouteSignals {
  assertInInjectionContext(injectRouteNode);

  const router = injectRouter();
  const source = createLiveRouteNodeSource(router, nodeName);
  const pages = injectPages();
  const page = injectPage(pages);
  const destroyRef = inject(DestroyRef);
  const live = signal<RouteSnapshot>(source.getSnapshot());

  // In a page that is left it answers for the route the page was shown for (#2946).
  const routeState = computed(() => {
    const left = page?.left();

    return left ? nodeOf(left, nodeName) : live();
  });

  const catchUp = (): void => {
    live.set(source.getSnapshot());
  };

  const follow = (): void => {
    pages?.pause();
    catchUp();
  };

  destroyRef.onDestroy(source.subscribe(follow));
  destroyRef.onDestroy(() => {
    // An answer that comes after the component is gone asks whether its route
    // is still shown. The rest of the cleanup reads its own: a page that is
    // left answers with that one until it is gone.
    if (page?.left()) {
      catchUp();
    } else {
      queueMicrotask(catchUp);
    }
  });

  // #1466: sync-commit node-state displays in the click task — the node source
  // notifies synchronously (outside Angular CD), so a local `detectChanges()`
  // commits the consumer in-task instead of on the deferred zoneless flush.
  // Mirrors `injectRoute`. Optional CDR keeps environment-context usage
  // deferred.
  const cdr = inject(ChangeDetectorRef, { optional: true });

  if (cdr) {
    destroyRef.onDestroy(source.subscribe(createRender(cdr, pages, page)));
  }

  return {
    routeState,
    navigator: getNavigator(router),
  };
}

/** The part of a route that a node shows. */
function nodeOf(
  { route, previousRoute }: RouteSnapshot,
  nodeName: string,
): RouteSnapshot {
  const isShown =
    nodeName === "" ||
    route?.name === nodeName ||
    route?.name.startsWith(`${nodeName}.`);

  return { route: isShown ? route : undefined, previousRoute };
}
