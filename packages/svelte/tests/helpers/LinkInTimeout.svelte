<script lang="ts">
  import { link } from "@real-router/svelte";

  let {
    onCapture,
  }: { onCapture: (attachment: unknown, err: unknown) => void } = $props();

  // A timer, like an event handler, runs outside the component: `getContext` has no
  // component to ask, and Svelte throws `lifecycle_outside_component`.
  setTimeout(() => {
    try {
      onCapture(link({ name: "home" }), null);
    } catch (error) {
      onCapture(null, error);
    }
  }, 0);
</script>
