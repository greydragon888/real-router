<script lang="ts">
  import { link } from "@real-router/svelte";

  let {
    onCapture,
  }: { onCapture: (attachment: unknown, err: unknown) => void } = $props();

  // Svelte evaluates `{@attach link(…)}` in an effect. `getContext` resolves the
  // RouterProvider there, as `UseRouterInEffect` shows for a composable. A release of
  // Svelte that broke it would surface here.
  $effect(() => {
    try {
      onCapture(link({ name: "home" }), null);
    } catch (error) {
      onCapture(null, error);
    }
  });
</script>
