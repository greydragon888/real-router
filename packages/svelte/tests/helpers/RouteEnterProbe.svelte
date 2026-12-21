<script lang="ts">
  import { useRouteEnter } from "@real-router/svelte";

  import type {
    RouteEnterHandler,
    UseRouteEnterOptions,
  } from "@real-router/svelte";

  let {
    handler,
    options,
  }: {
    handler: RouteEnterHandler;
    options: UseRouteEnterOptions | undefined;
  } = $props();

  useRouteEnter(handler, options);
</script>

<div data-testid="probe"></div>
