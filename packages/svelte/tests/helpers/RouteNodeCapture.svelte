<script lang="ts">
  import { useRouteNode } from "@real-router/svelte";

  import type { RouteContext } from "@real-router/svelte";

  let { nodeName, onCapture }: { nodeName: string; onCapture: (result: RouteContext) => void } = $props();

  const ctx = useRouteNode(nodeName);

  onCapture(ctx);
</script>

<div data-testid="route-name">{ctx.route.current?.name ?? "none"}</div>
<div data-testid="previous-route">{ctx.previousRoute.current?.name ?? "none"}</div>
