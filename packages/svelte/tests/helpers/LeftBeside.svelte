<script lang="ts">
  import { RouteView, useRoute } from "@real-router/svelte";

  import LeftAccount from "./LeftAccount.svelte";
  import LeftHome from "./LeftHome.svelte";

  import type { Hears } from "./index";

  let {
    duration,
    at,
    hears,
  }: { duration: number; at: (moment: string) => void; hears: Hears } =
    $props();

  const { route } = useRoute();
</script>

<RouteView nodeName="site">
  {#snippet account()}<LeftAccount {at} {hears} />{/snippet}
  {#snippet login()}login{/snippet}
</RouteView>
<!-- The app shows it for the route by itself, behind the view. -->
{#if route.current.name === "site.home"}<LeftHome {hears} {duration} />{/if}
