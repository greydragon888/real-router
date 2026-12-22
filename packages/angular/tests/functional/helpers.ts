import {
  DOCUMENT,
  REQUEST,
  createPlatformFactory,
  platformCore,
} from "@angular/core";
import { RouterError } from "@real-router/core";
import { vi } from "vitest";

import type { PlatformRef } from "@angular/core";
import type { Router } from "@real-router/core";

/** What a fallback shows for an error: a `RouterError`'s code, another error's name. */
export const labelOf = (error: RouterError | Error): string =>
  error instanceof RouterError ? error.code : error.name;

/**
 * Counts the live router subscriptions: `router.subscribe` adds one, and the
 * first call of the unsubscribe it returned takes it away.
 */
export function countLiveSubscriptions(router: Router): () => number {
  const subscribe = router.subscribe;
  let live = 0;

  vi.spyOn(router, "subscribe").mockImplementation((listener) => {
    const unsubscribe = subscribe(listener);
    let active = true;

    live++;

    return () => {
      if (active) {
        active = false;
        live--;
      }

      unsubscribe();
    };
  });

  return () => live;
}

const platforms = new Set<PlatformRef>();

/**
 * The platform of one server render, as `@angular/ssr` builds it: a document
 * of its own holding `<app-root>`, built when an application asks for it, and
 * the request as `REQUEST` when the render serves one. Angular builds a
 * platform per call only while `ngServerMode` is set; without it the call
 * throws, because TestBed's platform exists.
 */
export function serverPlatform(request: Request | null = null): PlatformRef {
  const platformRef = createPlatformFactory(platformCore, "server-render", [
    {
      provide: DOCUMENT,
      useFactory: () => {
        const page = document.implementation.createHTMLDocument("render");

        page.body.innerHTML = "<app-root></app-root>";

        return page;
      },
    },
  ])(request === null ? [] : [{ provide: REQUEST, useValue: request }]);

  platforms.add(platformRef);
  platformRef.onDestroy(() => {
    platforms.delete(platformRef);
  });

  return platformRef;
}

/** Destroys every platform `serverPlatform` built that is still alive. */
export function destroyServerPlatforms(): void {
  for (const platformRef of platforms) {
    platformRef.destroy();
  }
}
