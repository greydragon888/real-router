<script lang="ts">
  import { RouteView } from "@real-router/svelte";

  import TestRouterProvider from "./TestRouterProvider.svelte";

  import type { Router } from "@real-router/core";

  let { router, slots }: { router: Router; slots: string[] } = $props();
</script>

{#snippet list()}
  <div>UsersList</div>
{/snippet}

{#snippet none()}
  <div>No such user</div>
{/snippet}

<TestRouterProvider {router}>
  <RouteView
    nodeName="users"
    {...slots.includes("self") ? { self: list } : {}}
    {...slots.includes("notFound") ? { notFound: none } : {}}
  >
    {#snippet view()}
      <div>User View</div>
    {/snippet}
  </RouteView>
</TestRouterProvider>
