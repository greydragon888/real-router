<script lang="ts">
  import { RouteView } from "@real-router/svelte";

  import LayoutEffect from "./LayoutEffect.svelte";
  import TestRouterProvider from "./TestRouterProvider.svelte";

  import type { Router } from "@real-router/core";

  let {
    router,
    onRoute,
  }: { router: Router; onRoute: (name: string) => void } = $props();
</script>

<TestRouterProvider {router}>
  <LayoutEffect {onRoute} />
  <RouteView nodeName="">
    {#snippet home()}home{/snippet}
    {#snippet about()}about{/snippet}
  </RouteView>
</TestRouterProvider>
