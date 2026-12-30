<script lang="ts">
  import { RouteView, useRoute } from "@real-router/svelte";

  import ExitPage from "./ExitPage.svelte";
  import LeftPart from "./LeftPart.svelte";

  import type { Hears } from "./index";

  let { at, hears }: { at: (moment: string) => void; hears: Hears } = $props();

  // The section is of the route that it opens at. At a 404 that is the 404.
  const nodeName = useRoute().route.current.name;
</script>

<RouteView {nodeName}>
  {#snippet self()}
    <LeftPart name={nodeName} {hears} />
    {#if nodeName === "site.account"}<ExitPage {at} onExit={() => {}} />{/if}
  {/snippet}
  <!-- No route opens it. The view looks for a segment only if it has one. -->
  {#snippet details()}details{/snippet}
</RouteView>
