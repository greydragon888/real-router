<script lang="ts">
  import ExitLayout from "./ExitLayout.svelte";
  import TestRouterProvider from "./TestRouterProvider.svelte";

  import type { Router } from "@real-router/core";

  let {
    router,
    at,
    onExit,
  }: {
    router: Router;
    /** Hears each moment of the account page as it opens. */
    at: (moment: string) => void;
    /** Hears whose exit handler runs, and for which route. */
    onExit: (whose: string, route: string) => void;
  } = $props();
</script>

<TestRouterProvider {router}>
  <ExitLayout {at} {onExit} />
</TestRouterProvider>
