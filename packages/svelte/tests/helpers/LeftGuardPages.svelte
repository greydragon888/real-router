<script lang="ts">
  import { RouteView } from "@real-router/svelte";

  import LeftGuard from "./LeftGuard.svelte";

  let { at }: { at: (moment: string) => void } = $props();
</script>

<RouteView nodeName="site">
  {#snippet account()}<LeftGuard {at} />{/snippet}
  {#snippet login()}login{/snippet}
</RouteView>
