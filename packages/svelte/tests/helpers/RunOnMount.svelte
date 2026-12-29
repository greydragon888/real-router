<script lang="ts">
  import { onMount } from "svelte";

  let { run }: { run: (() => void) | undefined } = $props();

  onMount(() => {
    run?.();
  });
</script>
