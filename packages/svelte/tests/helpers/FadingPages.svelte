<!-- A page fades out for `exit` ms, and the next one comes in after `delay`. -->
<script lang="ts">
  import { fade } from "svelte/transition";

  import { useRoute } from "@real-router/svelte";

  const { exit, delay }: { exit: number; delay: number } = $props();

  const { route } = useRoute();

  const HEADINGS: Record<string, string> = { home: "Home", about: "About" };
</script>

{#key route.current.name}
  <main in:fade={{ duration: exit, delay }} out:fade={{ duration: exit }}>
    <h1>{HEADINGS[route.current.name]}</h1>
  </main>
{/key}
