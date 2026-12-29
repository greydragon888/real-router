<script lang="ts">
  import { RouteView } from "@real-router/svelte";

  import RouteViewPage from "./RouteViewPage.svelte";
  import TestRouterProvider from "./TestRouterProvider.svelte";

  import type { Router } from "@real-router/core";

  let { router, at }: { router: Router; at: (moment: string) => void } =
    $props();
</script>

<!-- Two views of two nodes, neither in a page of the other. -->
<TestRouterProvider {router}>
  <RouteView nodeName="users">
    {#snippet self()}<RouteViewPage name="users" {at} />{/snippet}
    {#snippet list()}<RouteViewPage name="list" {at} />{/snippet}
  </RouteView>
  <RouteView nodeName="items">
    {#snippet self()}<RouteViewPage name="items" {at} />{/snippet}
    {#snippet item()}<RouteViewPage name="item" {at} />{/snippet}
  </RouteView>
</TestRouterProvider>
