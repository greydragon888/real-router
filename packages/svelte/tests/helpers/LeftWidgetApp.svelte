<script lang="ts">
  import { RouteView } from "@real-router/svelte";

  import ExitPage from "./ExitPage.svelte";
  import LeftOwnProvider from "./LeftOwnProvider.svelte";
  import LeftPart from "./LeftPart.svelte";
  import TestRouterProvider from "./TestRouterProvider.svelte";

  import type { Hears } from "./index";
  import type { Router } from "@real-router/core";

  let {
    router,
    widgetRouter,
    providerOf,
    duration = 0,
    at,
    hears,
  }: {
    router: Router;
    widgetRouter: Router;
    providerOf: "the adapter" | "the app";
    duration?: number;
    at: (moment: string) => void;
    hears: Hears;
  } = $props();

  let Provider = $derived(
    providerOf === "the app" ? LeftOwnProvider : TestRouterProvider,
  );

  const stay = (_node: Element, forLong: number): { duration: number } => ({
    duration: forLong,
  });
</script>

<!-- A widget on a page, in a provider of its own. -->
<TestRouterProvider {router}>
  <RouteView nodeName="site">
    {#snippet home()}
      <p out:stay={duration}>
        <Provider router={widgetRouter}>
          <LeftPart name="widget" {hears} />
        </Provider>
      </p>
    {/snippet}
    {#snippet account()}<ExitPage {at} onExit={() => {}} />{/snippet}
  </RouteView>
</TestRouterProvider>
