<script lang="ts">
  import RouteViewSection from "./RouteViewSection.svelte";
  import TestRouterProvider from "./TestRouterProvider.svelte";

  import type { Router } from "@real-router/core";

  let { router }: { router: Router } = $props();
</script>

<TestRouterProvider {router}>
  <RouteViewSection />
</TestRouterProvider>
