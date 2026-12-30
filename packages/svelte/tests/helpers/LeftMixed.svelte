<script lang="ts">
  import { RouteView, useRoute } from "@real-router/svelte";

  import LeftAccount from "./LeftAccount.svelte";
  import LeftHome from "./LeftHome.svelte";

  import type { Hears } from "./index";

  let { at, hears }: { at: (moment: string) => void; hears: Hears } = $props();

  const { route } = useRoute();
</script>

<!-- It closes with the page. -->
<RouteView nodeName="site">
  {#snippet home()}aside{/snippet}
</RouteView>
{#if route.current.name === "site.home"}
  <LeftHome {hears} duration={0} />
{:else if route.current.name === "site.account"}
  <!-- It opens with the page. -->
  <RouteView nodeName="site">
    {#snippet account()}<LeftAccount {at} {hears} />{/snippet}
  </RouteView>
{:else}
  login
{/if}
