<script lang="ts">
  import { onMount } from "svelte";

  let { at }: { at: (moment: string) => void } = $props();

  onMount(() => {
    at("onMount of the 404");
  });
</script>

not found
