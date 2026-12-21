<script lang="ts">
  import { useRouteExit } from "@real-router/svelte";

  import type {
    RouteExitHandler,
    UseRouteExitOptions,
  } from "@real-router/svelte";

  let {
    handler,
    options,
  }: {
    handler: RouteExitHandler;
    options: UseRouteExitOptions | undefined;
  } = $props();

  useRouteExit(handler, options);
</script>

<div data-testid="probe"></div>
