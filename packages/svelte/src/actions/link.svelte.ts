import { EMPTY_OPTIONS, EMPTY_PARAMS, NOOP } from "../constants";
import { ROUTER_KEY, getContextOrThrow } from "../context";
import {
  anchorTargetsAnotherContext,
  isLinkActivation,
  isInHyperlink,
  leadsAway,
  applyLinkA11y,
} from "../dom-utils";

import type { Router, Params, NavigationOptions } from "@real-router/core";

export interface LinkActionParams {
  name: string;
  params?: Params;
  options?: NavigationOptions;
}

/** What Svelte calls when the parameters change and when the element goes. */
interface LinkActionReturn {
  update?: (params: LinkActionParams) => void;
  destroy?: () => void;
}

type LinkAction = (
  node: HTMLElement,
  params: LinkActionParams,
) => LinkActionReturn;

/** What the action knows of an element. */
interface Link {
  router: Router;
  params: LinkActionParams;
}

// Captured at load, as every intrinsic that decides is (#1971).
const objectEntries = Object.entries;

const CAPTURE = { capture: true };

// #1253 — the action delegates events instead of attaching per-node listeners. For
// each event type one listener at `document` hears an event before the handlers of
// the page do, and one after them. They serve every element with `use:link` on the
// page, whatever its router.
const links = new WeakMap<EventTarget, Link>();
/** What the link that an event has come to does at its turn. */
const turns = new WeakMap<Event, () => void>();
let count = 0;

function navigate({ router, params }: Link): void {
  router
    .navigate(
      params.name,
      params.params ?? EMPTY_PARAMS,
      // Query channel at position 3, options at position 4. The action's
      // value is `{ name, params?, options? }` and has no query slot, so it
      // passes nothing here — a link that needs query params uses `<Link
      // routeSearch={…}>`, which carries the channel.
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
  const link = links.get(node);

  if (!link || !isLinkActivation(evt, node)) {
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
    navigate(links.get(node) ?? link);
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

function detach(): void {
  document.removeEventListener("click", finish);
  document.removeEventListener("keydown", finish);
}

/**
 * Factory function that captures router context during component initialization.
 * Must be called during component init (not inside event handlers or effects).
 *
 * @returns Action function for use with `use:` directive
 * @throws Error if called outside RouterProvider
 *
 * @example
 * ```svelte
 * <script>
 *   import { createLinkAction } from '@real-router/svelte';
 *   const link = createLinkAction();
 * </script>
 *
 * <button use:link={{ name: 'home' }}>Home</button>
 * <a use:link={{ name: 'users', params: { id: '123' } }}>User Profile</a>
 * ```
 */
export function createLinkAction(): LinkAction {
  const router = getContextOrThrow<Router>(ROUTER_KEY, "createLinkAction");

  return function link(
    node: HTMLElement,
    params: LinkActionParams,
  ): LinkActionReturn {
    applyLinkA11y(node);
    links.set(node, { router, params });

    if (count === 0) {
      document.addEventListener("click", arrive, CAPTURE);
      document.addEventListener("keydown", arrive, CAPTURE);
      // Behind the listeners that the page has there by now.
      detach();
      document.addEventListener("click", finish);
      document.addEventListener("keydown", finish);
    }

    count++;

    return {
      update(newParams: LinkActionParams) {
        links.set(node, { router, params: newParams });
      },
      // Svelte calls it exactly once per element, which balances the count.
      destroy() {
        links.delete(node);
        count--;

        if (count === 0) {
          document.removeEventListener("click", arrive, CAPTURE);
          document.removeEventListener("keydown", arrive, CAPTURE);
        }
      },
    };
  };
}
