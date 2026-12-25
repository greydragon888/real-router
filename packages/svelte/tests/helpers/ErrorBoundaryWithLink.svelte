<script lang="ts">
  import { Link } from "@real-router/svelte";
  import { RouterErrorBoundary } from "@real-router/svelte";

  import TestRouterProvider from "./TestRouterProvider.svelte";

  import { labelOf } from ".";

  import type { Router, RouterError } from "@real-router/core";

  let { router }: { router: Router } = $props();
</script>

<TestRouterProvider {router}>
  <RouterErrorBoundary>
    <Link routeName="dashboard" data-testid="link-dashboard">Dashboard</Link>
    <Link routeName="settings" data-testid="link-settings">Settings</Link>
    {#snippet fallback(error: RouterError | Error)}
      <div data-testid="fallback">{labelOf(error)}</div>
    {/snippet}
  </RouterErrorBoundary>
</TestRouterProvider>
