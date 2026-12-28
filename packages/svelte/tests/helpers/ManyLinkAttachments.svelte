<script lang="ts">
  import { link } from "@real-router/svelte";

  // N links: none of them has a listener of its own (#1253).
  let { count }: { count: number } = $props();

  const items = Array.from({ length: count }, (_, i) => i);
</script>

{#each items as i (i)}
  <a {@attach link({ name: "home" })} data-testid={`la-${i}`}>Link {i}</a>
{/each}
