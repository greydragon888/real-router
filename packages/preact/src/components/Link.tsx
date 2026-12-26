import { memo } from "preact/compat";

import { EMPTY_PARAMS, EMPTY_OPTIONS } from "../constants";
import {
  areLinkPropsEqual,
  shouldNavigate,
  targetsAnotherContext,
  buildHref,
  buildActiveClassName,
  navigateWithHash,
  resolveLinkTarget,
} from "../dom-utils";
import { useIsActiveRoute } from "../hooks/useIsActiveRoute";
import { useRouter } from "../hooks/useRouter";

import type { LinkProps } from "../types";
import type { FunctionComponent, JSX, TargetedMouseEvent } from "preact";

export const Link: FunctionComponent<LinkProps> = memo<LinkProps>(
  ({
    routeName,
    routeParams,
    routeSearch,
    to,
    routeOptions = EMPTY_OPTIONS,
    className,
    activeClassName = "active",
    activeStrict = false,
    ignoreQueryParams = true,
    hash,
    onClick,
    target,
    children,
    ...props
  }) => {
    const router = useRouter();

    // Resolve the two prop forms into one channel triple (RFC-4 M2 B2, #1548):
    // a `to` descriptor supersedes the channel props (dev-warn on conflict).
    const { name, params, search } = resolveLinkTarget(
      to,
      routeName ?? "",
      routeParams,
      routeSearch,
    );

    // Pass `routeParams` straight through (possibly `undefined`) — do NOT default
    // to EMPTY_PARAMS before the active-route call. With `undefined`, a
    // default-options `<Link>` takes `createActiveSource`'s fast path and shares
    // the per-router name selector with every such link; off that path,
    // `createActiveRouteSource` keys `undefined` as "" and serves every consumer
    // asking the same question from one entry. EMPTY_PARAMS ({}) would miss the
    // fast path and key "{}", splitting this link from the router subscription it
    // shares (#776).
    //
    // Hash-aware active (#532) — see useIsActiveRoute for the contract.
    const isActive = useIsActiveRoute(
      name,
      params,
      search,
      activeStrict,
      ignoreQueryParams,
      hash,
    );

    // Navigation/href building need a concrete params object — default here only.
    // `search` stays raw (`undefined` when unset).
    const paramsForNav = params ?? EMPTY_PARAMS;

    // `buildHref` is a cheap synchronous call (route-tree lookup + string
    // concat), so it is not memoized. Same for `buildActiveClassName` and
    // `handleClick` below.
    const href = buildHref(router, name, paramsForNav, search, hash);

    const handleClick = (evt: TargetedMouseEvent<HTMLAnchorElement>): void => {
      if (onClick) {
        // Isolate a throwing user handler (#1436): native <a> logs a throwing
        // click listener and still performs the default action. Without this
        // the throw escapes before navigateWithHash, silently aborting
        // navigation. The user's own preventDefault() runs before any throw, so
        // the defaultPrevented contract below is unchanged. Mirrors vue's #1352.
        try {
          onClick(evt);
        } catch (error) {
          console.error(
            "[real-router] A <Link> onClick handler threw; navigation is unaffected.",
            error,
          );
        }
      }

      if (
        evt.defaultPrevented ||
        !shouldNavigate(evt) ||
        targetsAnotherContext(target)
      ) {
        return;
      }

      evt.preventDefault();
      navigateWithHash(
        router,
        name,
        paramsForNav,
        search,
        hash,
        routeOptions,
      ).catch(() => {});
    };

    const finalClassName = buildActiveClassName(
      isActive,
      activeClassName,
      className,
    );

    // Preact 11 types an `<a>` with an `href` apart from one without, each with
    // its own roles. A link can be either: `buildHref` returns `undefined` for a
    // route it cannot print, and `role` comes from the app.
    return (
      <a
        {...({
          ...props,
          target,
          href,
          className: finalClassName,
          onClick: handleClick,
        } as JSX.IntrinsicElements["a"])}
      >
        {children}
      </a>
    );
  },
  areLinkPropsEqual,
);

Link.displayName = "Link";
