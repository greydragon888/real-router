<script lang="ts">
  import { RouteView, useRoute } from "@real-router/svelte";

  const { route } = useRoute();

  // The top-level node the router is in.
  const section = $derived(route.current.name.replace(/\..*/, ""));
</script>

{#key section}
  <RouteView nodeName={section}>
    {#snippet list()}
      <div data-testid="list">List</div>
    {/snippet}
    {#snippet notFound()}
      <div data-testid="not-found">Not Found</div>
    {/snippet}
  </RouteView>
{/key}
