<script lang="ts">
  import { RouteView } from "@real-router/svelte";

  import LeftPages from "./LeftPages.svelte";
  import LeftPart from "./LeftPart.svelte";
  import TestRouterProvider from "./TestRouterProvider.svelte";

  import type { Hears, LeftPagesProps } from "./index";
  import type { Router } from "@real-router/core";

  let {
    router,
    opens,
    ...pages
  }: LeftPagesProps & {
    router: Router;
    /** The route that an `$effect` of the app opens. */
    opens?: string;
    hears: Hears;
  } = $props();

  $effect(() => {
    if (opens !== undefined) {
      void router.navigate(opens);
    }
  });
</script>

<TestRouterProvider {router}>
  <LeftPart name="header" hears={pages.hears} />
  {#if pages.view.endsWith("in a page of a <RouteView>")}
    <RouteView nodeName="">
      {#snippet site()}
        <LeftPart name="site" hears={pages.hears} />
        <LeftPages {...pages} />
      {/snippet}
      {#snippet notFound()}not found{/snippet}
    </RouteView>
  {:else if pages.view === "a <RouteView> in a provider of its own"}
    <TestRouterProvider {router}><LeftPages {...pages} /></TestRouterProvider>
  {:else}
    <LeftPages {...pages} />
  {/if}
  <LeftPart name="footer" hears={pages.hears} />
</TestRouterProvider>
