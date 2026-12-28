<script lang="ts">
  import { RouteView } from "@real-router/svelte";

  import RouteViewPage from "./RouteViewPage.svelte";
  import TestRouterProvider from "./TestRouterProvider.svelte";

  import type { Router } from "@real-router/core";

  let {
    router,
    played,
    duration = 0,
    at,
  }: {
    router: Router;
    played: string[];
    duration?: number;
    /** Hears the page `about`, which plays its `out:` alone. */
    at?: (moment: string) => void;
  } = $props();

  const note = (_node: Element, name: string): { duration: number } => {
    played.push(name);

    return { duration };
  };
</script>

<TestRouterProvider {router}>
  <RouteView nodeName="">
    {#snippet home()}
      <div in:note={"in home"} out:note={"out home"}>Home</div>
    {/snippet}
    {#snippet users()}
      <div in:note={"in users"} out:note={"out users"}>Users</div>
      <RouteView nodeName="users">
        {#snippet self()}
          <div in:note={"in self"} out:note={"out self"}>All</div>
        {/snippet}
        {#snippet view()}
          <div in:note={"in view"} out:note={"out view"}>One</div>
        {/snippet}
      </RouteView>
    {/snippet}
    {#snippet about()}
      <div out:note={"out about"}><RouteViewPage name="about" {at} /></div>
    {/snippet}
    {#snippet notFound()}
      <div in:note={"in 404"} out:note={"out 404"}>Not found</div>
    {/snippet}
  </RouteView>
</TestRouterProvider>
