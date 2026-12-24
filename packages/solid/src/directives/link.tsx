import { createActiveRouteSource } from "@real-router/sources";
import { createEffect, onCleanup, onMount } from "solid-js";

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

type Delegated = HTMLElement & { $$click?: DelegatedHandler | false | null };

/**
 * What opens the route of an element with `use:link`: the last one that the directive
 * was called with. An element that Solid has cleaned up has `null`, unless the browser
 * would load a page for a click on it.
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

// `use:link` value type. Solid's compiler wraps the value into an accessor
// (`use:link={X}` → `link(el, () => X)`), so the value IS the options object —
// hence the OBJECT form `use:link={{ routeName }}` is canonical. The accessor
// form `use:link={() => ({ routeName })}` double-wraps into `() => (() => opts)`,
// so the directive receives a function and silently fails (no href, no nav).
// The augmentation lives HERE (not in a standalone .d.ts) so tsc emits it and
// rollup-plugin-dts bundles it into the published types — consumers get the same
// strict `use:link` typing the package compiles against. See #976.
declare module "solid-js" {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace JSX {
    interface Directives {
      link: LinkDirectiveOptions | undefined;
    }
  }
}

/**
 * Calls `navigate` for a click that opens the link: after the handlers of what is
 * inside it and its own, before those of what is around it.
 */
function takeClicks(element: HTMLElement, navigate: () => void): void {
  // An application can call the directive from an effect, on the same element again.
  if (!links.has(element)) {
    listen(element);
  }

  links.set(element, navigate);
  onCleanup(() => {
    if (!leadsAway(element)) {
      links.set(element, null);
    }
  });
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

  // Solid keeps the `onClick` of an element in its `$$click`, and calls the handlers
  // of a page from one listener at `document`, from the target up. The link takes
  // that place, so its turn comes after the handlers inside it and its own.
  const delegated = element as Delegated;
  let own = delegated.$$click;

  function handleClick(this: HTMLElement, ...args: [...unknown[], MouseEvent]) {
    try {
      if (own) {
        own.apply(this, args);
      }
    } finally {
      take(args.at(-1) as MouseEvent);
    }
  }

  Object.defineProperty(delegated, "$$click", {
    get: () => handleClick,
    set: (handler: Delegated["$$click"]) => {
      own = handler;
    },
  });

  // An `on:click` inside the link that has closed it by now has taken its route away.
  function arrive(evt: Event): void {
    const navigate = links.get(element);

    if (navigate && !activations.has(evt)) {
      activations.set(evt, { element, navigate });
    }
  }

  // After Solid's listener at `document`, for an `onClick` inside the link that throws
  // ends its walk before the link's turn; and where a listener around the link stops
  // the click on its way there. An `onClick` inside that stops the click leaves the
  // link closed, unless the browser would load the page of an `<a href>` instead.
  //
  // `this`, for Solid before 1.9.16 leaves a `currentTarget` of its own on the event.
  function rescue(this: EventTarget, evt: Event): void {
    const isStopped = isPropagationStopped(evt);

    if (this === document ? !isStopped || leadsAway(element) : isStopped) {
      take(evt);
    }
  }

  // The last listener. With no `onClick` to wait for, or a click that goes no further,
  // it is the link's turn.
  function settle(evt: Event): void {
    const path = evt.composedPath();
    const index = path.indexOf(element);
    const inside = path.slice(0, index) as Delegated[];
    const waits = [own, ...inside.map(({ $$click }) => $$click)].some(Boolean);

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
  // An `on:click` written after `use:link` adds its listener after these.
  onMount(() => {
    element.removeEventListener("click", settle);
    element.addEventListener("click", settle);
  });
}

export function link<P extends Params = Params>(
  element: HTMLElement,
  accessor: () => LinkDirectiveOptions<P>,
): void {
  const router = useRouter();
  const options = accessor();

  // Single probe, single EMPTY_PARAMS default (audit-2026-05-17 §8a): the
  // <a>-only branches asked three times and routeParams twice. The directive
  // accessor is read once at init (documented "use:link Options Are Captured
  // Once"), so both lookups are stable and worth hoisting.
  //
  // ⚠ `tagName`, never `instanceof HTMLAnchorElement` — same doctrine as
  // `applyLinkA11y` and `anchorTargetsAnotherContext` (#1834). The constructor
  // belongs to the realm this module loaded in, so a real anchor from an iframe
  // `contentDocument` or a micro-frontend fails the check and the href is never
  // written: measured, `getAttribute("href")` came back `null` where a
  // same-realm anchor got `/about`.
  const isAnchor = element.tagName === "A";
  const resolvedRouteParams = (options.routeParams ?? EMPTY_PARAMS) as P;
  const resolvedRouteOptions = options.routeOptions ?? EMPTY_OPTIONS;

  // Set href on <a> elements. The cast restates what `tagName` just decided —
  // `HTMLAnchorElement` names a constructor, and the check deliberately did not
  // ask about one; the `href` accessor resolves through the element's OWN
  // prototype, so it works whichever realm built it.
  if (isAnchor) {
    const anchor = element as HTMLAnchorElement;
    const href = buildHref(router, options.routeName, resolvedRouteParams);

    if (href === undefined) {
      anchor.removeAttribute("href");
    } else {
      anchor.href = href;
    }
  }

  applyLinkA11y(element);

  // Active class tracking: only `isActive` is reactive (createEffect toggles
  // the class on each emit). The `options` object itself is captured ONCE at
  // init (see gotcha "use:link Options Are Captured Once") — changing
  // `activeClassName` / `routeName` / `routeParams` later has no effect.
  if (options.activeClassName) {
    const activeClassName = options.activeClassName;
    const activeSource = createActiveRouteSource(
      router,
      options.routeName,
      // Pass RAW `options.routeParams` (NOT the EMPTY_PARAMS-defaulted
      // `resolvedRouteParams`). When params are omitted the raw value is
      // `undefined`, which `createActiveRouteSource` keys as the canonical ""
      // (never "{}"), so a no-params `use:link` shares one cached source and one
      // router subscription with every consumer asking the same question, a
      // slow-path `<Link>` among them (`components/Link.tsx` passes raw
      // `props.routeParams` for the same reason) — the #776 contract (#1438). A
      // default-options `<Link>` answers from its `routeSelector` instead.
      // `resolvedRouteParams` stays for buildHref (concrete object) + navigate.
      options.routeParams,
      // Query channel (RFC-4 M2, #1548) — `use:link` has no active search
      // channel yet; the `<Link routeSearch>` prop wires it in a follow-up.
      undefined,
      {
        strict: options.activeStrict ?? false,
        ignoreQueryParams: options.ignoreQueryParams ?? true,
      },
    );
    const isActive = createSignalFromSource(activeSource);

    createEffect(() => {
      element.classList.toggle(activeClassName, isActive());
    });
  }

  takeClicks(element, () => {
    router
      // Slot-shift (RFC-4 M2 / #1548): query channel at position 3 (unused),
      // options at position 4.
      .navigate(
        options.routeName,
        resolvedRouteParams,
        undefined,
        resolvedRouteOptions,
      )
      .catch(() => {});
  });
}
