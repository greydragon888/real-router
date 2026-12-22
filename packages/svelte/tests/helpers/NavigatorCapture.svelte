<script lang="ts">
  import { useNavigator } from "@real-router/svelte";

  let { onCapture }: { onCapture: (result: unknown) => void } = $props();

  onCapture(useNavigator());
</script>

<div></div>
