<script lang="ts">
  import RouteViewLayouts from "./RouteViewLayouts.svelte";
  import TestRouterProvider from "./TestRouterProvider.svelte";

  import type { Router } from "@real-router/core";

  let { router, at }: { router: Router; at: (moment: string) => void } =
    $props();
</script>

<TestRouterProvider {router}>
  <RouteViewLayouts {at} />
</TestRouterProvider>
