<script lang="ts">
  import { onDestroy, onMount } from "svelte";

  import { useRoute } from "@real-router/svelte";

  import type { Snippet } from "svelte";

  let {
    name,
    at,
    reads = false,
    children,
  }: {
    name: string;
    at: ((moment: string) => void) | undefined;
    /** Whether the page has an effect that reads the route. */
    reads?: boolean;
    children?: Snippet;
  } = $props();

  const { route } = useRoute();

  // svelte-ignore state_referenced_locally
  at?.(`script of ${name}`);

  onMount(() => {
    at?.(`onMount of ${name}`);
  });

  onDestroy(() => {
    at?.(`onDestroy of ${name}`);
  });

  $effect(() => {
    if (reads) {
      void route.current;
      at?.(`effect of ${name}`);
    }
  });
</script>

<div>[{name}{@render children?.()}]</div>
