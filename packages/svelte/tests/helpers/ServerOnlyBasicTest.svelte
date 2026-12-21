<script lang="ts">
  import { ServerOnly } from "@real-router/svelte/ssr";
</script>

<ServerOnly>
  <span data-testid="children">server content</span>
  {#snippet fallback()}
    <span data-testid="fallback">client view</span>
  {/snippet}
</ServerOnly>
