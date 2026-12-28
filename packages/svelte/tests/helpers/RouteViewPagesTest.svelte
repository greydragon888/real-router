<script lang="ts">
  import { RouteView } from "@real-router/svelte";

  import RouteViewPage from "./RouteViewPage.svelte";
  import TestRouterProvider from "./TestRouterProvider.svelte";

  import type { Router } from "@real-router/core";

  let {
    router,
    at,
    bar = false,
    reads,
  }: {
    router: Router;
    /** Hears each page in its script, once it has mounted and as it goes. */
    at?: (moment: string) => void;
    /** Whether a view above the page shows the bar of the list. */
    bar?: boolean;
    /** The page that has an effect which reads the route: `home`, or none. */
    reads?: string | undefined;
  } = $props();
</script>

<TestRouterProvider {router}>
  {#if bar}
    <RouteView nodeName="users">
      {#snippet list()}<RouteViewPage name="bar" {at} />{/snippet}
    </RouteView>
  {/if}
  <RouteView nodeName="">
    {#snippet home()}
      <RouteViewPage name="home" {at} reads={reads === "home"} />
    {/snippet}
    {#snippet about()}<RouteViewPage name="about" {at} />{/snippet}
    {#snippet users()}
      <RouteViewPage name="users" {at}>
        <RouteView nodeName="users">
          {#snippet self()}<RouteViewPage name="all" {at} />{/snippet}
          {#snippet list()}<RouteViewPage name="list" {at} />{/snippet}
          {#snippet view()}<RouteViewPage name="one" {at} />{/snippet}
        </RouteView>
      </RouteViewPage>
    {/snippet}
    {#snippet notFound()}<RouteViewPage name="404" {at} />{/snippet}
  </RouteView>
</TestRouterProvider>
