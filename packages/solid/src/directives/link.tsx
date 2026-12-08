import { createActiveRouteSource } from "@real-router/sources";
import { createEffect, onCleanup } from "solid-js";

import { EMPTY_PARAMS, EMPTY_OPTIONS } from "../constants";
import { createSignalFromSource } from "../createSignalFromSource";
import {
  shouldNavigate,
  anchorTargetsAnotherContext,
  applyLinkA11y,
  buildHref,
} from "../dom-utils";
import { useRouter } from "../hooks/useRouter";

import type { Params } from "@real-router/core";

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

  // Click handler
  function handleClick(evt: MouseEvent) {
    if (!shouldNavigate(evt)) {
      return;
    }

    // Mini-sprint E.2 (audit-5 §4.2 #2) — respect upstream
    // preventDefault. `<Link>` checks `local.onClick(evt); if
    // (evt.defaultPrevented) return;` because it owns the React-style
    // onClick prop. The directive has no equivalent prop, but the
    // consumer may register their OWN click listener on the same
    // element (DOM event order is "addEventListener queue, in
    // registration order"). If their listener called preventDefault
    // to opt-out of navigation, the directive must honour that.
    if (evt.defaultPrevented) {
      return;
    }

    // Symmetric with <Link> (#P0.6 audit, #1834): an `<a target>` naming any
    // browsing context but this one is the browser's to load. Intercepting it
    // suppresses the new tab / frame break-out and silently keeps the user
    // where they are.
    if (anchorTargetsAnotherContext(element)) {
      return;
    }

    if (isAnchor) {
      evt.preventDefault();
    }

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
  }

  element.addEventListener("click", handleClick);

  onCleanup(() => {
    element.removeEventListener("click", handleClick);
  });
}
