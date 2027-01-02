<script lang="ts">
  import { RouterProvider } from "@real-router/svelte";

  import type { Router } from "@real-router/core";
  import type { ScrollSpyOptions } from "@real-router/svelte";

  let {
    router,
    scrollSpy,
  }: {
    router: Router;
    scrollSpy?: ScrollSpyOptions | undefined;
  } = $props();
</script>

<RouterProvider {router} {scrollSpy}>
  <div data-testid="child"></div>
</RouterProvider>
