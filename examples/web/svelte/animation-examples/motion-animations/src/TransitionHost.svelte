<script lang="ts">
  import { RouteView } from "@real-router/svelte";
  import { cubicInOut } from "svelte/easing";
  import { prefersReducedMotion } from "svelte/motion";
  import { fly } from "svelte/transition";

  import About from "./pages/About.svelte";
  import Home from "./pages/Home.svelte";
  import ProductDetail from "./pages/ProductDetail.svelte";
  import ProductsList from "./pages/ProductsList.svelte";
  import QueryDemo from "./pages/QueryDemo.svelte";
  import { useRouteExitCoordination } from "./use-route-exit-coordination.svelte";

  // The composable bridges the router's leave-window with Svelte's
  // transition lifecycle: `exit.isLeaving` closes the `{#if}` below, which
  // starts the `out:fly` of the page, and `onoutroend` unblocks the router.
  // URL and UI stay in lock-step. See
  // `use-route-exit-coordination.svelte.ts` for the full mechanism.
  //
  // This component lives inside RouterProvider's context (mounted by
  // App.svelte under <RouterProvider>), so the composable resolves
  // its context dependency (useRouteExit -> useRouter) correctly.
  // App.svelte's <script> runs before <RouterProvider> establishes
  // context — that's why the composable can't be called there.
  const exit = useRouteExitCoordination();

  // Svelte's transitions take no notice of `prefers-reduced-motion` by
  // themselves: under it the page fades without the slide.
  const slide = $derived(prefersReducedMotion.current ? 0 : 20);
</script>

<!--
  The transitions are local, Svelte's default: they play when this {#if}
  opens and closes, and not when the app first shows the page. That is the
  equivalent of motion-react's <AnimatePresence initial={false}>.
-->
{#if !exit.isLeaving}
  <div
    in:fly={{ x: slide, duration: 900, easing: cubicInOut }}
    out:fly={{ x: -slide, duration: 900, easing: cubicInOut }}
    onintrostart={exit.onIntroStart}
    onoutroend={exit.onOutroEnd}
  >
    <!--
      During the exit RouteView goes on showing the page that leaves,
      because the router has not moved yet. After the out transition the
      router commits, `isLeaving` turns `false`, and the block opens again
      with the next page and plays its in transition.
    -->
    <RouteView nodeName="">
      {#snippet home()}
        <Home />
      {/snippet}
      {#snippet products()}
        <RouteView nodeName="products">
          {#snippet self()}
            <ProductsList />
          {/snippet}
          {#snippet detail()}
            <ProductDetail />
          {/snippet}
        </RouteView>
      {/snippet}
      {#snippet about()}
        <About />
      {/snippet}
      {#snippet queryDemo()}
        <QueryDemo />
      {/snippet}
      {#snippet notFound()}
        <h1>404 — Page Not Found</h1>
        <p>The page you are looking for does not exist.</p>
      {/snippet}
    </RouteView>
  </div>
{/if}
