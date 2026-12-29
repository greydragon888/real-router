<script lang="ts">
  import { RouteView, useRoute } from "@real-router/svelte";

  let { markers }: { markers: string[] } = $props();

  const { route } = useRoute();

  // The top-level node the router is in.
  const section = $derived(route.current.name.replace(/\..*/, ""));
</script>

{#snippet index()}
  <div data-testid="index">Index</div>
{/snippet}

{#snippet none()}
  <div data-testid="not-found">Not Found</div>
{/snippet}

{#key section}
  <RouteView
    nodeName={section}
    {...markers.includes("self") ? { self: index } : {}}
    {...markers.includes("notFound") ? { notFound: none } : {}}
  >
    {#snippet list()}
      <div data-testid="list">List</div>
    {/snippet}
  </RouteView>
{/key}
