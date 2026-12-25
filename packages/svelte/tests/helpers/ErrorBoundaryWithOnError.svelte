<script lang="ts">
  import { RouterErrorBoundary } from "@real-router/svelte";

  import TestRouterProvider from "./TestRouterProvider.svelte";

  import { labelOf } from ".";

  import type { Router, RouterError, State } from "@real-router/core";

  let {
    router,
    onError,
  }: {
    router: Router;
    onError: (
      error: RouterError | Error,
      toRoute: State | null,
      fromRoute: State | null,
    ) => void;
  } = $props();
</script>

<TestRouterProvider {router}>
  <RouterErrorBoundary {onError}>
    <div data-testid="children">App Content</div>
    {#snippet fallback(error: RouterError | Error)}
      <div data-testid="fallback">{labelOf(error)}</div>
    {/snippet}
  </RouterErrorBoundary>
</TestRouterProvider>
