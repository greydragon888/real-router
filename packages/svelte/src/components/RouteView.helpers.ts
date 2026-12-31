import { UNKNOWN_ROUTE } from "@real-router/core";
import { startsWithSegment } from "@real-router/route-utils";

import type { Router, State } from "@real-router/core";

/**
 * Intrinsics captured at module load (#1971).
 *
 * ⚑ These DECIDE — each answers "what is on this object" for a value this module
 * did not build, so read off the live global they are the weakest point of every
 * check built on them. `guards.ts` states the doctrine and its measurement: one
 * naive `Object.hasOwn` polyfill walked straight through five sibling readers
 * while the single captured guard held.
 *
 * ⚠ Capture narrows the window from "any time after boot" to "before this module
 * loads". It does not close it — a shim evaluated ahead of core still wins
 * (#1798), which is the doctrine's own caveat and travels with it.
 */
const objectKeys = Object.keys;

export function getActiveSegment(
  routeName: string,
  node: string,
  snippets: Record<string, unknown>,
): string {
  // No segment is under the 404. A `nodeName` that follows the route is the
  // 404's own name there, and `startsWithSegment` throws for it.
  if (routeName === UNKNOWN_ROUTE || node === UNKNOWN_ROUTE) {
    return "";
  }

  const prefix = node ? `${node}.` : "";

  // Own enumerable keys only: `for...in` also walks inherited members, so an
  // enumerable extension some library left on Object.prototype would be
  // treated as an active slot and matched against route names (#1853).
  for (const segment of objectKeys(snippets)) {
    if (startsWithSegment(routeName, prefix + segment)) {
      return segment;
    }
  }

  return "";
}

/** Far more than an app goes through on its way to a page, and a tenth of what Svelte allows a loop. */
const MAX_REDIRECTS = 100;

/** Pages that open one after another, each as the one before it sends the visitor on. */
interface Row {
  length: number;
  /** Looks that Svelte has yet to draw. */
  looks: number;
  /** Where the last look has found the router, until the blocks begin to run there. */
  found?: State | undefined;
  /** Where the last look has left the router. */
  left?: State | undefined;
  /** The route of the last page. */
  last?: State;
}

const rows = new WeakMap<Router, Row>();

/**
 * Has a view run its blocks once more: `look` marks them.
 *
 * Svelte draws in its own time. Drawn with `flushSync()`, a page that throws would
 * leave a queue behind that nothing empties, and no component on the document would
 * update any more.
 */
export function lookAgain(router: Router, look: () => void): void {
  const state = router.getState();
  let row = rows.get(router);

  // Somebody else has navigated since the look before: a click, or a test.
  if (!row || row.left !== state) {
    row = { length: 0, looks: 0 };
    rows.set(router, row);
  }

  row.looks++;
  row.found = state;
  look();
  // By now Svelte has asked for the microtask that it draws in.
  queueMicrotask(() => {
    row.looks--;
    row.left = router.getState();
  });
}

/** The blocks of a view begin to run. */
export function beginRun(router: Router): void {
  const row = rows.get(router);

  if (row && row.found === router.getState()) {
    row.found = undefined;
  }
}

/**
 * Whether a view is to open no page for `route`.
 *
 * Two pages may send the visitor to each other. Svelte ends a loop that it runs by
 * itself, and looks that follow one another have no end of their own. So the pages
 * are counted from the run of the blocks that a look has asked for until Svelte has
 * drawn it, and at no other time: an ordinary navigation opens its page however many
 * there have been, one that comes between the look and that run too.
 */
export function isOneTooMany(router: Router, route: State): boolean {
  const row = rows.get(router);

  if (!row?.looks || row.found) {
    return false;
  }

  if (row.last !== route) {
    row.last = route;
    row.length++;

    if (row.length === MAX_REDIRECTS + 1) {
      queueMicrotask(() => {
        throw new Error(
          `RouteView has opened more than ${MAX_REDIRECTS} pages in a row that each sent the visitor on, and stopped at "${route.name}". Do two of them send the visitor to each other?`,
        );
      });
    }
  }

  return row.length > MAX_REDIRECTS;
}
