<script lang="ts">
  import { UNKNOWN_ROUTE } from "@real-router/core";

  import { useRouteNode } from "../composables/useRouteNode.svelte";
  import { getActiveSegment } from "./RouteView.helpers";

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

  // svelte-ignore state_referenced_locally
  // The node source is selected once for this mounted RouteView.
  const routeContext = useRouteNode(nodeName);
</script>

{#if routeContext.route.current}
  {@const route = routeContext.route.current}
  {@const segment = getActiveSegment(route.name, nodeName, segmentSnippets)}
  {#if segment}
    {@const snippet = segmentSnippets[segment] as Snippet}
    {@render snippet()}
  {:else if self && route.name === nodeName}
    {@render self()}
  {:else if route.name === UNKNOWN_ROUTE && notFound}
    {@render notFound()}
  {/if}
{/if}
