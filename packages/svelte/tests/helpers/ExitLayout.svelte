<script lang="ts">
  import { RouteView, useRouteExit } from "@real-router/svelte";

  import ExitPage from "./ExitPage.svelte";

  let {
    at,
    onExit,
  }: {
    at: (moment: string) => void;
    onExit: (whose: string, route: string) => void;
  } = $props();

  let element: HTMLElement;

  useRouteExit(({ route }) => {
    onExit("layout", route.name);
    element.classList.add("leaving");
  });
</script>

<main bind:this={element}>
  <RouteView nodeName="">
    {#snippet home()}home{/snippet}
    {#snippet account()}<ExitPage {at} {onExit} />{/snippet}
    {#snippet login()}login{/snippet}
  </RouteView>
</main>
