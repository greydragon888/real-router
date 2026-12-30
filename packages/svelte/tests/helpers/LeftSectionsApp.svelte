<script lang="ts">
  import LeftSections from "./LeftSections.svelte";
  import TestRouterProvider from "./TestRouterProvider.svelte";

  import type { Hears } from "./index";
  import type { Router } from "@real-router/core";

  let {
    router,
    ...sections
  }: { router: Router; at: (moment: string) => void; hears: Hears } = $props();
</script>

<TestRouterProvider {router}><LeftSections {...sections} /></TestRouterProvider>
