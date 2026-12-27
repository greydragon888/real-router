import { createActiveRouteSource } from "@real-router/sources";
import { createMemo, omit, untrack } from "solid-js";

import { EMPTY_PARAMS, EMPTY_OPTIONS } from "../constants";
import { useRequiredRouterContext } from "../context";
import { createSignalFromSource } from "../createSignalFromSource";
import {
  shouldNavigate,
  targetsAnotherContext,
  buildHref,
  navigateWithHash,
  resolveLinkTarget,
} from "../dom-utils";

import type { LinkProps } from "../types";
import type { Params } from "@real-router/core";
import type { JSX } from "@solidjs/web";

export function Link<P extends Params = Params>(
  props: Readonly<LinkProps<P>>,
): JSX.Element {
  const rest = omit(
    props,
    "routeName",
    "routeParams",
    "routeSearch",
    "to",
    "routeOptions",
    "activeClassName",
    "activeStrict",
    "ignoreQueryParams",
    "hash",
    "onClick",
    "target",
    "class",
    "children",
  );

  // Read one by one: `merge` gives an explicit `undefined` over a default.
  const target = () =>
    resolveLinkTarget(
      props.to,
      props.routeName ?? "",
      props.routeParams,
      props.routeSearch,
    );

  const ctx = useRequiredRouterContext("Link");
  const router = ctx.router;

  // Hash-aware active state (#532). `routeSelector` asks core without a hash —
  // when `hash` prop is set, fall back to the slow path so the source's hash
  // comparison kicks in. Tab-style UI is opt-in via the prop, so the fast path
  // stays open for the typical Link case.
  //
  // Any `routeParams` of the app, an empty object included, closes it.
  const useFastPath = untrack(
    () =>
      props.to === undefined &&
      props.hash === undefined &&
      !props.activeStrict &&
      (props.ignoreQueryParams ?? true) &&
      props.routeParams === undefined &&
      // A `routeSearch` (or a `to` descriptor) link forces the slow path (RFC-4 M2,
      // #1548) — the routeSelector asks core with no search, exactly like `hash`.
      props.routeSearch === undefined,
  );

  // The slow path takes its props once, at init, and the RAW params: an
  // omitted-params Link keys the active source "", as a manual
  // `createActiveRouteSource(router, name, undefined, …)` does (#776).
  const createSlowPathSource = () => {
    const { name, params, search } = target();

    return createActiveRouteSource(router, name, params, search, {
      strict: props.activeStrict ?? false,
      ignoreQueryParams: props.ignoreQueryParams ?? true,
      ...(props.hash !== undefined && { hash: props.hash }),
    });
  };

  const isActive = useFastPath
    ? () => {
        // An empty or absent name matches no route (#1427), as
        // `router.isActiveRoute("")` answers in every router state. It is
        // answered here, where the name is read on every change, so an absent
        // name from a JS caller never reaches the routeSelector.
        const name = props.routeName;

        if (!name) {
          return false;
        }

        return ctx.routeSelector(name);
      }
    : createSignalFromSource(untrack(createSlowPathSource));

  const href = createMemo(() => {
    const { name, params, search } = target();

    return buildHref(router, name, params ?? EMPTY_PARAMS, search, props.hash);
  });

  const handleClick = (evt: MouseEvent) => {
    if (props.onClick) {
      // Isolate a throwing user handler (#1436): native <a> logs a throwing
      // click listener and still performs the default action. Without this the
      // throw escapes before navigateWithHash, silently aborting navigation.
      // The user's own preventDefault() runs before any throw, so the
      // defaultPrevented contract below is unchanged. Mirrors vue's #1352.
      try {
        props.onClick(evt);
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
      targetsAnotherContext(props.target)
    ) {
      return;
    }

    evt.preventDefault();

    const { name, params, search } = target();

    navigateWithHash(
      router,
      name,
      params ?? EMPTY_PARAMS,
      search,
      props.hash,
      props.routeOptions ?? EMPTY_OPTIONS,
    ).catch(() => {});
  };

  return (
    <a
      {...rest}
      target={props.target}
      href={href()}
      class={
        isActive()
          ? [props.class, props.activeClassName ?? "active"]
          : props.class
      }
      onClick={handleClick}
    >
      {props.children}
    </a>
  );
}
