<script lang="ts">
  import { setContext } from "svelte";

  import { ROUTER_KEY } from "@real-router/svelte";

  import type { Router } from "@real-router/core";
  import type { Snippet } from "svelte";

  let { router, children }: { router: Router; children: Snippet } = $props();

  // svelte-ignore state_referenced_locally
  setContext(ROUTER_KEY, router);
</script>

{@render children()}
