<script lang="ts">
  import { useRoute } from "@real-router/svelte";

  import type { RouteContext } from "@real-router/svelte";

  let { onCapture }: { onCapture: (result: RouteContext) => void } = $props();

  const ctx = useRoute();

  onCapture(ctx);
</script>

<div data-testid="route-name">{ctx.route.current.name}</div>
<div data-testid="previous-route">{ctx.previousRoute.current?.name ?? "none"}</div>
