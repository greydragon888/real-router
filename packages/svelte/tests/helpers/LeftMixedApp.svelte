<script lang="ts">
  import LeftMixed from "./LeftMixed.svelte";
  import TestRouterProvider from "./TestRouterProvider.svelte";

  import type { Hears } from "./index";
  import type { Router } from "@real-router/core";

  let {
    router,
    ...mixed
  }: { router: Router; at: (moment: string) => void; hears: Hears } = $props();
</script>

<TestRouterProvider {router}><LeftMixed {...mixed} /></TestRouterProvider>
