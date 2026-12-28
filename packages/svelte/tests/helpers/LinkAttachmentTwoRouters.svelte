<script lang="ts">
  import { RouterProvider, link } from "@real-router/svelte";

  import LinkAttachmentTest from "./LinkAttachmentTest.svelte";

  import type { Router } from "@real-router/core";

  // A link around one that navigates another router.
  let { inner }: { inner: Router } = $props();
</script>

<div {@attach link({ name: "about" })}>
  <RouterProvider router={inner}>
    <LinkAttachmentTest params={{ name: "home" }} element="button" />
  </RouterProvider>
</div>
