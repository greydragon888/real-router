<script lang="ts">
  import { RouteView } from "@real-router/svelte";

  import LeftPart from "./LeftPart.svelte";
  import TestRouterProvider from "./TestRouterProvider.svelte";

  import type { Hears } from "./index";
  import type { Router } from "@real-router/core";

  let {
    router,
    chunk,
    hears,
  }: { router: Router; chunk: Promise<void>; hears: Hears } = $props();

  const stay = (_node: Element) => ({ duration: 1 });
</script>

<TestRouterProvider {router}>
  <RouteView nodeName="site">
    {#snippet home()}
      <p out:stay>
        {#await chunk}loading{:then}<LeftPart name="home" {hears} />{/await}
      </p>
    {/snippet}
    {#snippet login()}login{/snippet}
  </RouteView>
</TestRouterProvider>
