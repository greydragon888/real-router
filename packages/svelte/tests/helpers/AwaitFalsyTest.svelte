<script lang="ts">
  import { Await } from "@real-router/svelte/ssr";
</script>

<Await name="count">
  {#snippet children(value: unknown)}
    <span data-testid="value">value={String(value)}</span>
  {/snippet}
</Await>
