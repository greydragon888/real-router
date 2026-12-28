<script lang="ts">
  import { UNKNOWN_ROUTE } from "@real-router/core";

  import { useRouteNode } from "../composables/useRouteNode.svelte";
  import { useRouter } from "../composables/useRouter.svelte";
  import {
    beginRun,
    getActiveSegment,
    isOneTooMany,
    lookAgain,
  } from "./RouteView.helpers";

  import type { State } from "@real-router/core";
  import type { Snippet } from "svelte";

  // `self` and `notFound` are named props, so the rest — the segment
  // snippets the walk reads — never holds them: a route literally named
  // either never selects its snippet as a segment.
  let {
    nodeName,
    self,
    notFound,
    ...segmentSnippets
  }: {
    [key: string]: Snippet | string | undefined;
    nodeName: string;
    self?: Snippet;
    notFound?: Snippet;
  } = $props();

  const router = useRouter();

  // svelte-ignore state_referenced_locally
  // The node source is selected once for this mounted RouteView.
  const routeContext = useRouteNode(nodeName);

  const pageOf = (route: State): Snippet | undefined => {
    const segment = getActiveSegment(route.name, nodeName, segmentSnippets);

    if (segment) {
      return segmentSnippets[segment] as Snippet;
    }

    if (self && route.name === nodeName) {
      return self;
    }

    return route.name === UNKNOWN_ROUTE ? notFound : undefined;
  };

  // Svelte does not run a block again for a change made during its first run,
  // and a page makes one when its script shows the 404 at the URL the app opens
  // at (#2946). So the blocks run once more if the router is on another route
  // than the one they began with.
  let again = $state.raw({});
  let began: State | undefined;
  let drawn: Snippet | undefined;

  const page = $derived.by((): Snippet | undefined => {
    void again;

    const route = routeContext.route.current;

    beginRun(router);
    began ??= route;

    const next = route && pageOf(route);

    drawn =
      route && next !== drawn && isOneTooMany(router, route) ? undefined : next;

    return drawn;
  });

  // An effect inside an `$effect.pre` has its turn behind the blocks and ahead of
  // the effects of the page: none runs behind one that throws, and a page that goes
  // on without its record may throw as it mounts. This one does not read `page`: a
  // page computed here is past the count of `isOneTooMany`.
  $effect.pre(() => {
    $effect(() => {
      // A look is to run this effect too: on Svelte 5.58 to 5.60 it does not reach
      // the outer block otherwise, which reads the route alone.
      void again;

      const route = routeContext.route.current;

      if (began !== route) {
        // In a microtask. Svelte runs a block that an effect marks right after
        // that effect, ahead of the app's own blocks around the view, and the next
        // page would open in a layout that is about to go.
        queueMicrotask(() => {
          // Otherwise the router has gone on, and this effect runs once more.
          if (routeContext.route.current === route) {
            lookAgain(router, () => {
              again = {};
            });
          }
        });
      }

      began = undefined;
    });
  });
</script>

<!-- The first page opens with the outer block, so it plays no `in:`. -->
{#if routeContext.route.current}
  {#if page}
    <!-- workaround: revisit:2027-06-28 -->
    <!-- A branch that begins with a `{@render}` takes the server's page for its
         start, and once another page has taken that one's place, it closes without
         the page on screen. The empty block is a start of its own. -->
    {#key null}{/key}{@render page()}
  {/if}
{/if}
