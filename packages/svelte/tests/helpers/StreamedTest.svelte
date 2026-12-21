<script lang="ts">
  import { Streamed } from "@real-router/svelte/ssr";

  interface Props {
    pending: Promise<string[]>;
  }

  let { pending }: Props = $props();
</script>

<Streamed {pending}>
  {#snippet children(value: string[])}
    <span data-testid="resolved">{value.join(",")}</span>
  {/snippet}
  {#snippet fallback()}
    <span data-testid="pending">loading</span>
  {/snippet}
</Streamed>
