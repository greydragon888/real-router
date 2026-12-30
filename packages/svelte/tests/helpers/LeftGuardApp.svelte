<script lang="ts">
  import { RouteView } from "@real-router/svelte";

  import LeftGuardPages from "./LeftGuardPages.svelte";
  import LeftPart from "./LeftPart.svelte";
  import TestRouterProvider from "./TestRouterProvider.svelte";

  import type { Hears, LeftPagesProps } from "./index";
  import type { Router } from "@real-router/core";

  let {
    router,
    view,
    at,
    hears,
  }: {
    router: Router;
    view: LeftPagesProps["view"];
    at: (moment: string) => void;
    hears: Hears;
  } = $props();
</script>

<TestRouterProvider {router}>
  <LeftPart name="header" {hears} />
  {#if view === "a <RouteView> in a page of a <RouteView>"}
    <RouteView nodeName="">
      {#snippet site()}<LeftGuardPages {at} />{/snippet}
    </RouteView>
  {:else if view === "a <RouteView> in a provider of its own"}
    <TestRouterProvider {router}><LeftGuardPages {at} /></TestRouterProvider>
  {:else}
    <LeftGuardPages {at} />
  {/if}
  <LeftPart name="footer" {hears} />
</TestRouterProvider>
