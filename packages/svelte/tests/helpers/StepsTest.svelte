<script lang="ts">
  import { RouteView } from "@real-router/svelte";

  import StepsPage from "./StepsPage.svelte";
  import TestRouterProvider from "./TestRouterProvider.svelte";

  import type { Router } from "@real-router/core";

  let { router, last }: { router: Router; last: number } = $props();
</script>

<TestRouterProvider {router}>
  <RouteView nodeName="">
    {#snippet home()}home{/snippet}
    {#snippet users()}
      <RouteView nodeName="users">
        {#snippet view()}<StepsPage {last} />{/snippet}
      </RouteView>
    {/snippet}
  </RouteView>
</TestRouterProvider>
