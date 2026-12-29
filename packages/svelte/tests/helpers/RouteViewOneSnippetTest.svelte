<script lang="ts">
  import { RouteView } from "@real-router/svelte";

  import RouteViewPage from "./RouteViewPage.svelte";
  import TestRouterProvider from "./TestRouterProvider.svelte";

  import type { Router } from "@real-router/core";

  let { router, at }: { router: Router; at: (moment: string) => void } =
    $props();
</script>

{#snippet users()}<RouteViewPage name="users" {at} />{/snippet}

<TestRouterProvider {router}>
  <RouteView nodeName="users" self={users} list={users} view={users} />
</TestRouterProvider>
