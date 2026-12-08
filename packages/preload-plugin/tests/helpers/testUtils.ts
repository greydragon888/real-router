import { runInNewContext } from "node:vm";

import { createRouter } from "@real-router/core";
import { getPluginApi } from "@real-router/core/api";

import type { Route, State } from "@real-router/core";

// Its promise is another realm's, so `instanceof Promise` answers false.
export const rejectInAnotherRealm = runInNewContext(
  "(reason) => Promise.reject(reason)",
) as (reason: unknown) => PromiseLike<never>;

export const thenableWith = (
  settle: (resolve: unknown, reject: (reason: unknown) => void) => void,
): PromiseLike<never> =>
  // eslint-disable-next-line unicorn/no-thenable -- a thenable that is not a Promise is the answer under test
  ({ then: settle }) as unknown as PromiseLike<never>;

export const wait = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Runs `action` and lets it settle with Node's process-level fault listeners
 * — vitest's among them — swapped for a recorder.
 */
export async function watchProcess(
  action: () => Promise<void>,
): Promise<{ unhandled: unknown[]; uncaught: unknown[] }> {
  const seen = { unhandled: [] as unknown[], uncaught: [] as unknown[] };
  const previousUnhandled = process.listeners("unhandledRejection");
  const previousUncaught = process.listeners("uncaughtException");
  const onUnhandled = (reason: unknown): void => {
    seen.unhandled.push(reason);
  };
  const onUncaught = (error: unknown): void => {
    seen.uncaught.push(error);
  };

  process.removeAllListeners("unhandledRejection");
  process.removeAllListeners("uncaughtException");
  process.on("unhandledRejection", onUnhandled);
  process.on("uncaughtException", onUncaught);

  try {
    await action();
  } finally {
    // Waited for even when `action` throws, so no rejection outlives the cell.
    await wait(20);
    process.off("unhandledRejection", onUnhandled);
    process.off("uncaughtException", onUncaught);

    for (const listener of previousUnhandled) {
      process.on("unhandledRejection", listener);
    }

    for (const listener of previousUncaught) {
      process.on("uncaughtException", listener);
    }
  }

  return seen;
}

export function createTestRouter(routes?: Route[]): {
  router: ReturnType<typeof createRouter>;
} {
  const defaultRoutes: Route[] = routes ?? [
    { name: "home", path: "/" },
    { name: "about", path: "/about" },
    {
      name: "users",
      path: "/users",
      children: [{ name: "view", path: "/:id" }],
    },
  ];

  const router = createRouter(defaultRoutes, { defaultRoute: "home" });

  return { router };
}

export function setupMatchUrl(router: ReturnType<typeof createRouter>): void {
  const api = getPluginApi(router);

  api.extendRouter({
    matchUrl: (url: string): State | undefined => {
      try {
        const { pathname } = new URL(url);

        return api.matchPath(pathname);
      } catch {
        return undefined;
      }
    },
  });
}

export function createAnchor(
  href: string,
  dataset?: Record<string, string>,
): HTMLAnchorElement {
  const anchor = document.createElement("a");

  anchor.href = href;

  if (dataset) {
    for (const [key, value] of Object.entries(dataset)) {
      anchor.dataset[key] = value;
    }
  }

  document.body.append(anchor);

  return anchor;
}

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

export async function waitForTimer(ms = 0): Promise<void> {
  await vi.advanceTimersByTimeAsync(ms);
}
