<script lang="ts">
  import { RouteView } from "@real-router/svelte";

  import ExitPage from "./ExitPage.svelte";
  import LeftHome from "./LeftHome.svelte";
  import LeftOwnProvider from "./LeftOwnProvider.svelte";
  import LeftPart from "./LeftPart.svelte";

  import type { Hears } from "./index";
  import type { Router } from "@real-router/core";

  let {
    router,
    at,
    hears,
  }: { router: Router; at: (moment: string) => void; hears: Hears } = $props();
</script>

<LeftOwnProvider {router}>
  <LeftPart name="header" {hears} />
  <RouteView nodeName="site">
    {#snippet home()}<LeftHome {hears} duration={0} />{/snippet}
    {#snippet account()}<ExitPage {at} onExit={() => {}} />{/snippet}
  </RouteView>
</LeftOwnProvider>
