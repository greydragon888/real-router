<script lang="ts">
  import RouteCapture from "./RouteCapture.svelte";
  import TestRouterProvider from "./TestRouterProvider.svelte";

  import type { Router } from "@real-router/core";
  import type { RouteContext } from "@real-router/svelte";

  let { router, onCapture }: { router: Router; onCapture: (result: RouteContext) => void } = $props();
</script>

<TestRouterProvider {router}>
  <RouteCapture {onCapture} />
</TestRouterProvider>
