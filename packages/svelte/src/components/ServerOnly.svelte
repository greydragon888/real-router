<script lang="ts">
  import type { ServerOnlyProps } from "../types.js";

  let { children, fallback }: ServerOnlyProps = $props();

  // eslint-disable-next-line svelte/prefer-writable-derived -- `$effect` runs only in the browser after mount; a `$derived` would be true on the server too
  let mounted = $state(false);

  $effect(() => {
    mounted = true;
  });
</script>

{#if !mounted}
  {@render children()}
{:else if fallback}
  {@render fallback()}
{/if}
