<script lang="ts">
  import { createLinkAction, RouterProvider } from "@real-router/svelte";

  import LinkActionTest from "./LinkActionTest.svelte";

  import type { Router } from "@real-router/core";

  // A `use:link` element around one that navigates another router.
  let { inner }: { inner: Router } = $props();

  const link = createLinkAction();
</script>

<div use:link={{ name: "about" }}>
  <RouterProvider router={inner}>
    <LinkActionTest params={{ name: "home" }} element="button" />
  </RouterProvider>
</div>
