<script lang="ts">
  import { UNKNOWN_ROUTE } from "@real-router/core";

  import { useRouteNode } from "../composables/useRouteNode.svelte.js";
  import { useRouter } from "../composables/useRouter.svelte.js";
  import { getPage, setPage } from "../page.svelte.js";
  import {
    beginRun,
    getActiveSegment,
    isOneTooMany,
    lookAgain,
  } from "./RouteView.helpers.js";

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

    // The 404 is the node of a view whose `nodeName` follows the route, so
    // `self` could fire there as well.
    if (route.name === UNKNOWN_ROUTE && notFound) {
      return notFound;
    }

    return route.name === nodeName ? self : undefined;
  };

  // Svelte does not run a block again for a change made during its first run,
  // and a page makes one when its script shows the 404 at the URL the app opens
  // at (#2946). So the blocks run once more if the router is on another route
  // than the one they have run for.
  let again = $state.raw({});
  let ranFor: State | undefined;
  let drawn: Snippet | undefined;

  const around = getPage(router);

  const page = $derived.by((): Snippet | undefined => {
    void again;

    const route = routeContext.route.current;
    const isOpen = ranFor !== undefined;

    beginRun(router);
    ranFor = route;

    const next = route && pageOf(route);

    if (next === drawn) {
      return drawn;
    }

    drawn = route && isOneTooMany(router, route) ? undefined : next;

    // Not as the view is created: what is around it may be on its way out with the
    // page before.
    if (drawn && isOpen) {
      around.turn();
    }

    return drawn;
  });

  setPage(router, {
    ownExit: (handler) => {
      const onExit = around.ownExit(handler);
      let own: Snippet | undefined;

      // Not as the component is created: the `out:` of its page may be playing then,
      // and the view be on another page. No effect runs until the visitor is back.
      $effect(() => {
        own = drawn;
      });

      // Not by the route that is left. A log-out may have put a 404 in the place of the
      // page's own, and the router asks no handler as it does.
      return (context) => (drawn === own ? onExit(context) : undefined);
    },
    turn: around.turn,
    shown: around.shown,
    keeps: (route) => {
      try {
        return around.keeps(route) && pageOf(route) === drawn;
      } catch {
        // The snippets are expressions of the application, and it may have moved on.
        return true;
      }
    },
  });

  // An effect inside an `$effect.pre` has its turn behind the blocks and ahead of
  // the effects of the page: none runs behind one that throws, and a page that goes
  // on without its record may throw as it mounts. This one does not read `page`: a
  // page computed here is past the count of `isOneTooMany`.
  $effect.pre(() => {
    $effect(() => {
      const route = routeContext.route.current;

      // The two differ once the route has left the node as well. The blocks have closed
      // then, and one more run matters only where Svelte has broken a loop of pages off.
      if (ranFor !== route) {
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
    });
  });
</script>

<!-- The first page opens with the outer block, so it plays no `in:`. Then a block for
     each page. An `{#if page}` around them all would have a page on its way out play
     its `in:` again as the next one opens, and would leave the page that comes after
     one of the server on the screen. -->
{#if routeContext.route.current}
  {#key page}{@render page?.()}{/key}
{/if}
