<script lang="ts">
  import { useRouter } from "@real-router/svelte";

  let { onCapture }: { onCapture: (result: unknown) => void } = $props();

  onCapture(useRouter());
</script>

<div></div>
