<script lang="ts">
  import LeftBeside from "./LeftBeside.svelte";
  import TestRouterProvider from "./TestRouterProvider.svelte";

  import type { Hears } from "./index";
  import type { Router } from "@real-router/core";

  let {
    router,
    ...beside
  }: {
    router: Router;
    duration: number;
    at: (moment: string) => void;
    hears: Hears;
  } = $props();
</script>

<TestRouterProvider {router}><LeftBeside {...beside} /></TestRouterProvider>
