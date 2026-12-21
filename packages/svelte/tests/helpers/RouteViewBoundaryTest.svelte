<script lang="ts">
  import { RouteView } from "@real-router/svelte";

  import TestRouterProvider from "./TestRouterProvider.svelte";

  import type { Router } from "@real-router/core";

  let { router }: { router: Router } = $props();
</script>

<!-- `user` comes first: a walk that matched a bare prefix would take it for `users.*`. -->
<TestRouterProvider {router}>
  <RouteView nodeName="">
    {#snippet user()}
      <div data-testid="user">User Page</div>
    {/snippet}
    {#snippet users()}
      <div data-testid="users">Users Page</div>
    {/snippet}
  </RouteView>
</TestRouterProvider>
