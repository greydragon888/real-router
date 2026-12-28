<script lang="ts">
  import { Link, RouterProvider, link } from "@real-router/svelte";

  import type { Router } from "@real-router/core";

  // The links are in the component that renders their provider, as in the root one of
  // an application.
  let { router }: { router: Router } = $props();
</script>

<RouterProvider {router}>
  <button data-testid="attached" {@attach link({ name: "about" })}>About</button>
  <Link data-testid="component" routeName="home">Home</Link>
</RouterProvider>
