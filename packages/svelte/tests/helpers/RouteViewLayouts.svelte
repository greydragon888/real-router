<script lang="ts">
  import { RouteView, useRoute } from "@real-router/svelte";

  import RouteViewPage from "./RouteViewPage.svelte";

  let { at }: { at: (moment: string) => void } = $props();

  const { route } = useRoute();

  // The app gives the pages of each section a layout of their own.
  const section = $derived(route.current.name.replace(/\..*/, ""));
</script>

{#key section}
  <RouteView nodeName="">
    {#snippet home()}<RouteViewPage name="home" {at} />{/snippet}
    {#snippet about()}<RouteViewPage name="about" {at} />{/snippet}
    {#snippet users()}<RouteViewPage name="users" {at} />{/snippet}
  </RouteView>
{/key}
