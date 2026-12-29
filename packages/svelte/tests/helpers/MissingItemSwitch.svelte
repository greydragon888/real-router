<script lang="ts">
  import { UNKNOWN_ROUTE } from "@real-router/core";

  import { useRoute } from "@real-router/svelte";

  import MissingItemPage from "./MissingItemPage.svelte";

  import type { CheckPlace } from "./index";

  let { check }: { check: CheckPlace | undefined } = $props();

  const { route } = useRoute();
</script>

{#if route.current.name === "item"}
  <MissingItemPage {check} />
{:else if route.current.name === UNKNOWN_ROUTE}
  not found
{:else}
  {route.current.name}
{/if}
