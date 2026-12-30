<script lang="ts">
  import { RouterProvider, RouteView } from "@real-router/svelte";

  import type { Router } from "@real-router/core";

  interface Props {
    router: Router;
    scrollContainer: () => HTMLElement | null;
  }

  // Each page has a box of its own. The one at `/` has none.
  let { router, scrollContainer }: Props = $props();
</script>

<RouterProvider {router} scrollSpy={{ selector: "h2", scrollContainer }}>
  <RouteView nodeName="">
    {#snippet home()}
      <main>
        <h2 id="home-1"></h2>
        <h2 id="home-2"></h2>
      </main>
    {/snippet}
    {#snippet about()}
      <main>
        <h2 id="about-1"></h2>
        <h2 id="about-2"></h2>
      </main>
    {/snippet}
    {#snippet test()}
      <section>
        <h2 id="test-1"></h2>
        <h2 id="test-2"></h2>
      </section>
    {/snippet}
    {#snippet notFound()}
      <main>
        <h2 id="nowhere-1"></h2>
        <h2 id="nowhere-2"></h2>
      </main>
    {/snippet}
  </RouteView>
</RouterProvider>
