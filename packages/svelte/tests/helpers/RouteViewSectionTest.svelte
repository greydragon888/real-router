<script lang="ts">
  import RouteViewSection from "./RouteViewSection.svelte";
  import TestRouterProvider from "./TestRouterProvider.svelte";

  import type { Router } from "@real-router/core";

  let {
    router,
    markers = ["notFound"],
  }: { router: Router; markers?: string[] } = $props();
</script>

<TestRouterProvider {router}>
  <RouteViewSection {markers} />
</TestRouterProvider>
