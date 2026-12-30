<script lang="ts">
  import { RouteView } from "@real-router/svelte";

  import LeftAccount from "./LeftAccount.svelte";
  import LeftHome from "./LeftHome.svelte";
  import TestRouterProvider from "./TestRouterProvider.svelte";

  import type { Hears } from "./index";
  import type { Router } from "@real-router/core";

  let {
    router,
    at,
    hears,
  }: { router: Router; at: (moment: string) => void; hears: Hears } = $props();
</script>

<TestRouterProvider {router}>
  <!-- It has a page for one route alone. -->
  <RouteView nodeName="site">
    {#snippet home()}<LeftHome {hears} duration={1} />{/snippet}
  </RouteView>
  <RouteView nodeName="site">
    {#snippet home()}home{/snippet}
    {#snippet account()}<LeftAccount {at} {hears} />{/snippet}
  </RouteView>
</TestRouterProvider>
