<script lang="ts">
  import { useRoute } from "@real-router/svelte";

  // Another `sort` in the query draws them anew.
  const { of }: { of: string } = $props();
  const { route } = useRoute();
</script>

{#key route.current.search.sort}
  <h2 id="{of}-1"></h2>
  <h2 id="{of}-2"></h2>
{/key}
