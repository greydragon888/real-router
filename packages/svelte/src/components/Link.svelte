<script lang="ts">
  import { useIsActiveRoute } from "../composables/useIsActiveRoute.svelte";
  import { useRouter } from "../composables/useRouter.svelte";
  import { EMPTY_OPTIONS, EMPTY_PARAMS, NOOP } from "../constants";
  import {
    shouldNavigate,
    targetsAnotherContext,
    buildHref,
    buildActiveClassName,
    navigateWithHash,
    resolveLinkTarget,
  } from "../dom-utils";

  import type {
    NavigationOptions,
    NavigationTarget,
    Params,
    SearchParams,
  } from "@real-router/core";
  import type { Snippet } from "svelte";

  let {
    routeName,
    routeParams,
    routeSearch,
    to,
    routeOptions = EMPTY_OPTIONS,
    class: className,
    activeClassName = "active",
    activeStrict = false,
    ignoreQueryParams = true,
    hash,
    target,
    children,
    onclick: userOnClick,
    ...restProps
  }: {
    [key: string]: unknown;
    routeName?: string;
    routeParams?: Params;
    routeSearch?: SearchParams;
    to?: NavigationTarget;
    routeOptions?: NavigationOptions;
    class?: string;
    activeClassName?: string;
    activeStrict?: boolean;
    ignoreQueryParams?: boolean;
    /**
     * URL fragment (decoded form, no leading "#") (#532).
     * - omitted/`undefined` → preserve current fragment on same-route navigation
     * - `""` → clear fragment
     * - non-empty → set fragment
     */
    hash?: string;
    target?: string;
    children?: Snippet;
    onclick?: (evt: MouseEvent) => void;
  } = $props();

  const router = useRouter();
  // Pass `routeParams` straight through (possibly `undefined`) — do NOT default
  // to EMPTY_PARAMS before the active-route call. With `undefined`, a
  // default-options `<Link>` takes `createActiveSource`'s fast path and shares
  // the per-router name selector with every such link; off that path,
  // `createActiveRouteSource` keys `undefined` as "" and serves every consumer
  // asking the same question from one entry. EMPTY_PARAMS ({}) would miss the
  // fast path and key "{}", splitting this link from the router subscription it
  // shares (#776).
  //
  // Hash-aware active (#532): tab links sharing routeName but differing in
  // hash should only light up the matching variant.
  // Resolve the two prop forms into one channel triple (RFC-4 M2 B2, #1548): a
  // `to` descriptor supersedes the channel props (dev-warn on conflict). Captured
  // at mount for the active source (mirrors the routeName/params capture above).
  // svelte-ignore state_referenced_locally
  const mountTarget = resolveLinkTarget(
    to,
    routeName ?? "",
    routeParams,
    routeSearch,
  );

  // svelte-ignore state_referenced_locally
  // Active-route state is captured at mount; href remains reactive separately.
  const activeState = useIsActiveRoute(
    mountTarget.name,
    mountTarget.params,
    mountTarget.search,
    activeStrict,
    ignoreQueryParams,
    hash,
  );

  // Navigation/href building need a concrete params object — default here only.
  // `search` stays raw (`undefined` when unset). Reactive resolve for href.
  const href = $derived.by(() => {
    const resolved = resolveLinkTarget(to, routeName ?? "", routeParams, routeSearch);

    return buildHref(router, resolved.name, resolved.params ?? EMPTY_PARAMS, resolved.search, hash);
  });

  const finalClassName = $derived(
    buildActiveClassName(activeState.current, activeClassName, className),
  );

  function handleClick(evt: MouseEvent) {
    if (userOnClick) {
      // Isolate a throwing user handler (#1436): native <a> logs a throwing
      // click listener and still performs the default action. Without this the
      // throw escapes before navigateWithHash, silently aborting navigation.
      // The user's own preventDefault() runs before any throw, so the
      // defaultPrevented contract below is unchanged. Mirrors vue's #1352.
      try {
        userOnClick(evt);
      } catch (error) {
        console.error(
          "[real-router] A <Link> onclick handler threw; navigation is unaffected.",
          error,
        );
      }

      if (evt.defaultPrevented) {
        return;
      }
    }

    if (!shouldNavigate(evt) || targetsAnotherContext(target)) {
      return;
    }

    evt.preventDefault();

    const resolved = resolveLinkTarget(to, routeName ?? "", routeParams, routeSearch);

    navigateWithHash(
      router,
      resolved.name,
      resolved.params ?? EMPTY_PARAMS,
      resolved.search,
      hash,
      routeOptions,
    ).catch(NOOP);
  }
</script>

<a {href} class={finalClassName} {target} onclick={handleClick} {...restProps}>
  {@render children?.()}
</a>
