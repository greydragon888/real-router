<script lang="ts">
  import { RouteView } from "@real-router/svelte";

  import MissingItemPage from "./MissingItemPage.svelte";
  import MissingItemSwitch from "./MissingItemSwitch.svelte";
  import RunOnMount from "./RunOnMount.svelte";
  import TestRouterProvider from "./TestRouterProvider.svelte";

  import type { CheckPlace, ItemHost } from "./index";
  import type { Router } from "@real-router/core";

  let {
    router,
    check,
    signedIn,
    onEnter,
    onExit,
    onHome,
    onNotFound,
    host = "view",
  }: {
    router: Router;
    check?: CheckPlace;
    signedIn?: boolean;
    onEnter?: (entry: string) => void;
    onExit?: (to: string) => void;
    onHome?: () => void;
    onNotFound?: () => void;
    host?: ItemHost;
  } = $props();
</script>

<TestRouterProvider {router}>
  {#if host === "own switch"}
    <MissingItemSwitch {check} />
  {:else if host === "view of the item's node"}
    <RouteView nodeName="item">
      {#snippet self()}
        <MissingItemPage {check} />
      {/snippet}
    </RouteView>
  {:else}
    <RouteView nodeName="">
      {#snippet home()}<RunOnMount run={onHome} />home{/snippet}
      {#snippet login()}login{/snippet}
      {#snippet item()}
        <MissingItemPage {check} {signedIn} {onEnter} {onExit} />
      {/snippet}
      {#snippet notFound()}<RunOnMount run={onNotFound} />not found{/snippet}
    </RouteView>
  {/if}
</TestRouterProvider>
