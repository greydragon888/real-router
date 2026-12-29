import { EMPTY_OPTIONS, EMPTY_PARAMS, NOOP } from "../constants.js";
import { ROUTER_KEY, getContextOrThrow } from "../context.js";
import {
  anchorTargetsAnotherContext,
  isLinkActivation,
  isInHyperlink,
  leadsAway,
  applyLinkA11y,
} from "../dom-utils/index.js";

import type { Router, Params, NavigationOptions } from "@real-router/core";

/** What `link` takes: the route to open and how to open it. */
export interface LinkAttachmentParams {
  name: string;
  params?: Params;
  options?: NavigationOptions;
}

/** Where a link leads and the router that opens it. */
interface Destination {
  router: Router;
  params: LinkAttachmentParams;
}

// Captured at load, as every intrinsic that decides is (#1971).
const objectEntries = Object.entries;

const CAPTURE = { capture: true };
const A11Y = ["role", "tabindex"];

// #1253 — links delegate their events and have no listeners of their own. For each
// event type one listener at `document` hears an event before the handlers of the page
// do, and one after them. They serve every link of the page, whatever its router.
const links = new WeakMap<EventTarget, Destination>();
/** What the link that an event has come to does at its turn. */
const turns = new WeakMap<Event, () => void>();
let count = 0;
/**
 * The elements that have just stopped being links and are still on the page, with the
 * attributes that the link gave them. Svelte makes a link anew when its parameters
 * change, so most of them are links again before the next microtask.
 */
const former = new Map<HTMLElement, string[]>();

function navigate({ router, params }: Destination): void {
  router
    .navigate(
      params.name,
      params.params ?? EMPTY_PARAMS,
      // Query channel at position 3, options at position 4. `LinkAttachmentParams`
      // has no query slot, so nothing is passed here — a link that needs query
      // params uses `<Link routeSearch={…}>`, which carries the channel.
      undefined,
      params.options ?? EMPTY_OPTIONS,
    )
    .catch(NOOP);
}

/** Unlike an assignment, it does not throw on a method that `user-event` has locked. */
function give(evt: Event, methods: Partial<Event>): void {
  for (const [name, method] of objectEntries(methods)) {
    Reflect.set(evt, name, method);
  }
}

/**
 * Whose handler runs now, by its place on the path of the event. Svelte runs the
 * `onclick` handlers of a page from one listener and gives each its `currentTarget`.
 */
function placeOf(evt: Event, path: EventTarget[]): number {
  return path.indexOf(evt.currentTarget as Element);
}

/**
 * Whether a handler has taken what was clicked inside the link out of it, or the link
 * itself off the page. The × of a card does it, and so does the item of a menu whose
 * icon was clicked. Nothing tells the two apart, so the link opens nothing, unless the
 * browser would load the page of an `<a href>` instead.
 */
function isTaken(clicked: Element, node: HTMLElement): boolean {
  return (
    clicked !== node &&
    !(links.has(node) && node.contains(clicked)) &&
    !leadsAway(node)
  );
}

/**
 * Hears an event before the handlers of the page do, and finds the nearest link that
 * it passes. The link watches the handlers and runs none of them: a listener around
 * it can keep the click from them, as a carousel does with the one that ends a drag.
 */
function arrive(evt: Event): void {
  const path = evt.composedPath();
  const index = path.findIndex((passed) => links.has(passed));
  const node = path[index] as HTMLElement;
  const destination = links.get(node);

  if (!destination || !isLinkActivation(evt, node)) {
    return;
  }

  // The link itself for a click in its shadow root, as the page sees it.
  const clicked = path.find((passed) =>
    node.contains(passed as Node),
  ) as Element;
  const { preventDefault, stopPropagation, stopImmediatePropagation } = evt;
  let isCaptured = false;
  let isStopped = false;
  // Unset on an event that is prevented: a handler has done it by `return false`.
  let preventedBy: "link" | "around" | undefined;

  const endCapture = (): void => {
    node.removeEventListener(evt.type, endCapture, CAPTURE);
    isCaptured = true;
  };

  // Below `index`: one that comes before the link's own. Above it: one around the link.
  const placeOfHandler = (): number => (isCaptured ? placeOf(evt, path) : -1);

  const prevent = (): void => {
    // Firefox clicks the `<a href>` around a focused element for Enter.
    if (evt.type === "click" || isInHyperlink(evt, node)) {
      preventDefault.call(evt);
      preventedBy ??= "link";
    }
  };

  /** Gives the event its own methods back. The link has no turn after that. */
  const leave = (): boolean => {
    endCapture();
    give(evt, { preventDefault, stopPropagation, stopImmediatePropagation });

    return turns.delete(evt);
  };

  const turn = (): void => {
    // A stopped event is prevented by now, so the browser cannot open a new tab for it.
    const isRefused = isStopped
      ? preventedBy === "around"
      : (evt.defaultPrevented && !preventedBy) ||
        anchorTargetsAnotherContext(node);

    if (!leave() || isRefused || isTaken(clicked, node)) {
      return;
    }

    prevent();
    navigate(links.get(node) ?? destination);
  };

  const stop = (): void => {
    const place = placeOfHandler();

    if (place < index) {
      leave();
    } else if (path[place] !== document) {
      // The event does not get to `document`. The turn waits for the other listeners
      // of the element that has stopped it, and the browser does not wait for the turn.
      isStopped = true;
      give(evt, { stopPropagation, stopImmediatePropagation });
      prevent();
      setTimeout(turn);
    }
  };

  // The last listener of the capture phase at the link.
  node.addEventListener(evt.type, endCapture, CAPTURE);
  turns.set(evt, turn);

  // A `<Link>` around it would take the event first.
  if (isInHyperlink(evt, path[index + 1] as Element)) {
    prevent();
  }

  give(evt, {
    preventDefault: () => {
      preventDefault.call(evt);

      if (placeOfHandler() > index) {
        preventedBy = "around";
      } else {
        leave();
      }
    },
    stopPropagation: () => {
      stopPropagation.call(evt);
      stop();
    },
    stopImmediatePropagation: () => {
      stopImmediatePropagation.call(evt);
      stop();
    },
  });
}

function finish(evt: Event): void {
  turns.get(evt)?.();

  // The last link may go during its own event, as one in a menu that closes.
  if (count === 0) {
    detach();
  }
}

function listen(): void {
  document.addEventListener("click", arrive, CAPTURE);
  document.addEventListener("keydown", arrive, CAPTURE);
  document.addEventListener("click", finish);
  document.addEventListener("keydown", finish);
}

function detach(): void {
  document.removeEventListener("click", arrive, CAPTURE);
  document.removeEventListener("keydown", arrive, CAPTURE);
  document.removeEventListener("click", finish);
  document.removeEventListener("keydown", finish);
}

/** Returns the names of the attributes that it has added. */
function giveA11y(node: HTMLElement): string[] {
  const missing = A11Y.filter((name) => !node.hasAttribute(name));

  applyLinkA11y(node);

  return missing.filter((name) => node.hasAttribute(name));
}

/** Takes the attributes of a link off the elements that are links no more. */
function takeA11y(): void {
  for (const [node, names] of former) {
    // The page may have given the element a role of its own by now.
    if (!names.includes("role") || node.getAttribute("role") === "link") {
      for (const name of names) {
        node.removeAttribute(name);
      }
    }
  }

  former.clear();
}

/**
 * Makes an element of the page a link to a route: `{@attach link({ name: "home" })}`.
 *
 * It opens the route in the router of the nearest `RouterProvider` above the tag, as
 * `<Link>` does. Svelte calls it anew when the state that its parameters read changes.
 * Pass them as they are: a function that returns them has a `name` too, so it
 * type-checks, and the link opens nothing.
 *
 * @throws Error if called outside RouterProvider
 *
 * @example
 * ```svelte
 * <script>
 *   import { link } from "@real-router/svelte";
 * </script>
 *
 * <button {@attach link({ name: "home" })}>Home</button>
 * <div {@attach canOpen && link({ name: "users.view", params: { id } })}>…</div>
 * ```
 */
export function link(
  params: LinkAttachmentParams,
): (node: HTMLElement) => () => void {
  const router = getContextOrThrow<Router>(ROUTER_KEY, "link");

  return (node) => {
    if (count === 0) {
      // Behind the listeners that the page has there by now. They stay where they are
      // while links only change: a click may be on its way to `document`.
      if (former.size === 0) {
        detach();
      }

      listen();
    }

    count++;

    const names = former.get(node) ?? giveA11y(node);

    former.delete(node);
    links.set(node, { router, params });

    // Svelte calls it exactly once, which balances the count.
    return () => {
      links.delete(node);
      count--;

      // Not at once: Chromium takes the focus from an element that loses its
      // `tabindex`, though the link is back at the end of the same update.
      if (node.isConnected) {
        former.set(node, names);
        queueMicrotask(takeA11y);
      }
    };
  };
}
