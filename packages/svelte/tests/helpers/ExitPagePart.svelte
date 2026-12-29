<script lang="ts">
  import { onMount } from "svelte";

  let { at }: { at: (moment: string) => void } = $props();

  // svelte-ignore state_referenced_locally
  at("script of a component in it");

  $effect.pre(() => {
    at("$effect.pre of a component in it");
  });

  $effect(() => {
    at("$effect of a component in it");
  });

  onMount(() => {
    at("onMount of a component in it");
  });
</script>
