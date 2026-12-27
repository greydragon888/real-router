import { createActiveRouteSource } from "@real-router/sources";
import { createEffect, onCleanup, onSettled } from "solid-js";

import { EMPTY_PARAMS, EMPTY_OPTIONS } from "../constants";
import { createSignalFromSource } from "../createSignalFromSource";
import {
  isLinkActivation,
  isInHyperlink,
  isPropagationStopped,
  leadsAway,
  applyLinkA11y,
  buildHref,
} from "../dom-utils";
import { useRouter } from "../hooks/useRouter";

import type { Params } from "@real-router/core";

/** Solid calls it with the event, after the data of `onClick={[handler, data]}`. */
type DelegatedHandler = (
  this: HTMLElement,
  ...args: [...unknown[], MouseEvent]
) => void;

type Delegated = HTMLElement & { _$$click?: DelegatedHandler | false | null };

/**
 * What opens the route of an element with `ref={link(…)}`: the last link that was put
 * on it. An element that Solid has cleaned up has `null`, unless the browser would load
 * a page for a click on it.
 */
const links = new WeakMap<HTMLElement, (() => void) | null>();

/** What a click opens: the route of the link nearest to it, `null` once it has. */
const activations = new WeakMap<
  Event,
  { element: HTMLElement; navigate: () => void } | null
>();

export interface LinkDirectiveOptions<P extends Params = Params> {
  routeName: string;
  routeParams?: P;
  routeOptions?: Record<string, unknown>;
  activeClassName?: string;
  activeStrict?: boolean;
  ignoreQueryParams?: boolean;
}

/**
 * Calls `navigate` for a click that opens the link: after the handlers of what is
 * inside it and its own, before those of what is around it.
 */
function takeClicks(element: HTMLElement, navigate: () => void): void {
  // An application can apply two links to one element.
  if (!links.has(element)) {
    listen(element);
  }

  links.set(element, navigate);
}

/** What puts the last listener of a link last again. */
const settlers = new WeakMap<HTMLElement, () => void>();

/** Whether Solid has called the handlers it keeps on elements for this event. */
function hasWalked(evt: Event): boolean {
  return "_$SOLID_EVENT_OWNER" in evt;
}

function listen(element: HTMLElement): void {
  function take(evt: Event): void {
    const activation = activations.get(evt);

    if (activation?.element !== element || !isLinkActivation(evt, element)) {
      return;
    }

    activations.set(evt, null);

    // Off a link the click has a default of its own: it submits a form, checks a box.
    if (isInHyperlink(evt, element)) {
      evt.preventDefault();
    }

    activation.navigate();
  }

  // Solid keeps the `onClick` of an element in its `_$$click`, and calls the handlers
  // of a page from one listener at the element it renders into, from the target up. The
  // link takes that place, so its turn comes after the handlers inside it and its own.
  const delegated = element as Delegated;
  let own = delegated._$$click;

  function handleClick(this: HTMLElement, ...args: [...unknown[], MouseEvent]) {
    try {
      if (own) {
        own.apply(this, args);
      }
    } finally {
      take(args.at(-1) as MouseEvent);
    }
  }

  Object.defineProperty(delegated, "_$$click", {
    get: () => handleClick,
    set: (handler: Delegated["_$$click"]) => {
      own = handler;
    },
  });

  // A listener inside the link that has closed it by now has taken its route away.
  function arrive(evt: Event): void {
    const navigate = links.get(element);

    if (navigate && !activations.has(evt)) {
      activations.set(evt, { element, navigate });
    }
  }

  // After Solid's listener, for an `onClick` inside the link that throws ends its walk
  // before the link's turn; and where a listener around the link stops the click on its
  // way there. An `onClick` inside that stops the click leaves the link closed, unless
  // the browser would load the page of an `<a href>` instead.
  function rescue(evt: Event): void {
    const isStopped = isPropagationStopped(evt);

    if (hasWalked(evt) ? !isStopped || leadsAway(element) : isStopped) {
      take(evt);
    }
  }

  // The last listener. With no `onClick` to wait for, or a click that goes no further,
  // it is the link's turn.
  function settle(evt: Event): void {
    const path = evt.composedPath();
    const index = path.indexOf(element);
    const inside = path.slice(0, index) as Delegated[];
    const waits = [own, ...inside.map(({ _$$click }) => _$$click)].some(
      Boolean,
    );

    if (isPropagationStopped(evt) || !waits) {
      take(evt);
    } else {
      // A path that happy-dom gives now ends at what a handler has taken off the page.
      const around = [...path.slice(index + 1), document];

      for (const passed of around) {
        passed.addEventListener("click", rescue);
      }

      setTimeout(() => {
        for (const passed of around) {
          passed.removeEventListener("click", rescue);
        }
      });
    }
  }

  element.addEventListener("click", arrive);
  element.addEventListener("click", settle);
  // A ref written after the link can add a listener after these.
  settlers.set(element, () => {
    element.removeEventListener("click", settle);
    element.addEventListener("click", settle);
  });
}

/**
 * `ref={link({ routeName })}`: the options are read once, where the factory is
 * called, and the callback it returns takes the element.
 */
export function link<P extends Params = Params>(
  options: LinkDirectiveOptions<P>,
): (element: HTMLElement) => void {
  const router = useRouter();
  const { routeName, routeParams, activeClassName } = options;
  const resolvedRouteParams = (routeParams ?? EMPTY_PARAMS) as P;
  const resolvedRouteOptions = options.routeOptions ?? EMPTY_OPTIONS;
  let element: HTMLElement | undefined;

  if (activeClassName) {
    const isActive = createSignalFromSource(
      createActiveRouteSource(
        router,
        routeName,
        // RAW `routeParams`: `undefined` keys the source "" (#776, #1438).
        routeParams,
        undefined,
        {
          strict: options.activeStrict ?? false,
          ignoreQueryParams: options.ignoreQueryParams ?? true,
        },
      ),
    );

    createEffect(isActive, (active) => {
      element?.classList.toggle(activeClassName, active);
    });
  }

  onSettled(() => {
    if (element) {
      settlers.get(element)?.();
    }
  });
  onCleanup(() => {
    if (element && !leadsAway(element)) {
      links.set(element, null);
    }
  });

  return (given) => {
    element = given;

    // ⚠ `tagName`, never `instanceof HTMLAnchorElement` — same doctrine as
    // `applyLinkA11y` and `anchorTargetsAnotherContext` (#1834).
    if (given.tagName === "A") {
      const anchor = given as HTMLAnchorElement;
      const href = buildHref(router, routeName, resolvedRouteParams);

      if (href === undefined) {
        anchor.removeAttribute("href");
      } else {
        anchor.href = href;
      }
    }

    applyLinkA11y(given);

    takeClicks(given, () => {
      router
        .navigate(
          routeName,
          resolvedRouteParams,
          undefined,
          resolvedRouteOptions,
        )
        .catch(() => {});
    });
  };
}
