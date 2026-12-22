<script lang="ts">
  import { useRouteUtils } from "@real-router/svelte";

  let { onCapture }: { onCapture: (result: unknown) => void } = $props();

  onCapture(useRouteUtils());
</script>

<div></div>
