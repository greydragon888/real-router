<script lang="ts">
  import { RouterProvider } from "@real-router/svelte";

  import FadingPages from "./FadingPages.svelte";

  import type { Router } from "@real-router/core";

  const { router, exit, delay }: { router: Router; exit: number; delay: number } =
    $props();
</script>

<RouterProvider {router} announceNavigation>
  <FadingPages {exit} {delay} />
</RouterProvider>
