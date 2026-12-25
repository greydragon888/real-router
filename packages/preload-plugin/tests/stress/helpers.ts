import { createRouter } from "@real-router/core";
import { getPluginApi } from "@real-router/core/api";

import type { Route, Router } from "@real-router/core";

// =============================================================================
// Router helpers
// =============================================================================

export function createStressRouter(routes: Route[]): Router {
  const router = createRouter(routes, { defaultRoute: routes[0].name });

  getPluginApi(router).extendRouter({
    urlToPath: (url: string): string => new URL(url).pathname,
  });

  return router;
}

// =============================================================================
// DOM helpers
// =============================================================================

export function createAnchor(href: string): HTMLAnchorElement {
  const anchor = document.createElement("a");

  anchor.href = href;
  document.body.append(anchor);

  return anchor;
}

export function createAnchors(hrefs: string[]): HTMLAnchorElement[] {
  return hrefs.map((href) => createAnchor(href));
}

export function cleanupDOM(): void {
  document.body.innerHTML = "";
}

// =============================================================================
// Event helpers
// =============================================================================

export function fireMouseOver(target: Element): void {
  target.dispatchEvent(
    new MouseEvent("mouseover", { bubbles: true, cancelable: true }),
  );
}

export function fireTouchStart(target: Element, clientY = 0): void {
  const touch = new Touch({ identifier: 1, target, clientY, clientX: 0 });

  target.dispatchEvent(
    new TouchEvent("touchstart", {
      touches: [touch],
      bubbles: true,
      cancelable: true,
    }),
  );
}

export function fireTouchMove(target: Element, clientY = 0): void {
  const touch = new Touch({ identifier: 1, target, clientY, clientX: 0 });

  target.dispatchEvent(
    new TouchEvent("touchmove", {
      touches: [touch],
      bubbles: true,
      cancelable: true,
    }),
  );
}

export const noop = (): void => undefined;
