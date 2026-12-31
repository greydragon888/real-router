<script lang="ts">
  import { RouteView } from "@real-router/svelte";

  import LeftPart from "./LeftPart.svelte";
  import TestRouterProvider from "./TestRouterProvider.svelte";

  import type { Hears } from "./index";
  import type { Router } from "@real-router/core";

  let { router, hears }: { router: Router; hears: Hears } = $props();
</script>

<!-- Each page has a sidebar of its own, with one form for both routes. -->
{#snippet form()}<LeftPart name="form" {hears} />{/snippet}

<TestRouterProvider {router}>
  <RouteView nodeName="site">
    {#snippet home()}
      home <RouteView nodeName="site" home={form} account={form} />
    {/snippet}
    {#snippet account()}
      account <RouteView nodeName="site" home={form} account={form} />
    {/snippet}
    {#snippet login()}login{/snippet}
  </RouteView>
</TestRouterProvider>
