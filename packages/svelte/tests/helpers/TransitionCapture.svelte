<script lang="ts">
  import { useRouterTransition } from "@real-router/svelte";

  let { onCapture }: { onCapture: (result: unknown) => void } = $props();

  const transition = useRouterTransition();

  onCapture(transition);
</script>

<div data-testid="is-transitioning">{String(transition.current.isTransitioning)}</div>
