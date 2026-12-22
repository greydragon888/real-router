<script lang="ts">
  import { RouterErrorBoundary } from "@real-router/svelte";

  import TestRouterProvider from "./TestRouterProvider.svelte";

  import { labelOf } from ".";

  import type { Router, RouterError } from "@real-router/core";

  let { router }: { router: Router } = $props();
</script>

<TestRouterProvider {router}>
  <RouterErrorBoundary>
    <RouterErrorBoundary>
      <div data-testid="children">App Content</div>
      {#snippet fallback(error: RouterError | Error)}
        <div data-testid="inner-fallback">{labelOf(error)}</div>
      {/snippet}
    </RouterErrorBoundary>
    {#snippet fallback(error: RouterError | Error)}
      <div data-testid="outer-fallback">{labelOf(error)}</div>
    {/snippet}
  </RouterErrorBoundary>
</TestRouterProvider>
