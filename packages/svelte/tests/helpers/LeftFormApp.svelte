<script lang="ts">
  import LeftOwnProvider from "./LeftOwnProvider.svelte";
  import LeftPart from "./LeftPart.svelte";
  import TestRouterProvider from "./TestRouterProvider.svelte";

  import type { Hears } from "./index";
  import type { Router } from "@real-router/core";

  let {
    router,
    providerOf,
    isOpen,
    hears,
  }: {
    router: Router;
    providerOf: "the adapter" | "the app";
    isOpen: boolean;
    hears: Hears;
  } = $props();

  let Provider = $derived(
    providerOf === "the app" ? LeftOwnProvider : TestRouterProvider,
  );
</script>

<!-- A form around the pages, which the visitor may close. -->
<Provider {router}>
  {#if isOpen}<LeftPart name="form" {hears} />{/if}
</Provider>
