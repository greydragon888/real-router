<script lang="ts">
  import { UNKNOWN_ROUTE } from "@real-router/core";

  import { RouteView, useRoute } from "@real-router/svelte";

  import LeftAccount from "./LeftAccount.svelte";
  import LeftHome from "./LeftHome.svelte";
  import LeftNotFound from "./LeftNotFound.svelte";
  import LeftPart from "./LeftPart.svelte";

  import type { Hears, LeftPagesProps } from "./index";

  let { view, duration, at, hears }: LeftPagesProps & { hears: Hears } =
    $props();

  const { route } = useRoute();
  const name = $derived(route.current.name);
</script>

{#if view === "an {#if} of the app for each page"}
  {#if name === "site.home"}<LeftHome {hears} {duration} />{/if}
  {#if name === "site.account"}<LeftAccount {at} {hears} />{/if}
  {#if name === "site.login"}login{/if}
  {#if name === "site.terms"}<LeftPart name="terms" {hears} />terms{/if}
  {#if name === UNKNOWN_ROUTE}<LeftNotFound {at} />{/if}
{:else if view.startsWith("an {#if} of the app")}
  {#if name === "site.home"}
    <LeftHome {hears} {duration} />
  {:else if name === "site.account"}
    <LeftAccount {at} {hears} />
  {:else if name === "site.login"}
    login
  {:else if name === "site.terms"}
    <LeftPart name="terms" {hears} />terms
  {/if}
{:else}
  <RouteView nodeName="site">
    {#snippet home()}<LeftHome {hears} {duration} />{/snippet}
    {#snippet account()}<LeftAccount {at} {hears} />{/snippet}
    {#snippet login()}login{/snippet}
    {#snippet terms()}<LeftPart name="terms" {hears} />terms{/snippet}
  </RouteView>
{/if}
