<script lang="ts">
  import { useRouteNode } from "@real-router/svelte";

  let {
    nodeName,
    onRoute,
  }: { nodeName: string; onRoute: (name: string | undefined) => void } =
    $props();

  // svelte-ignore state_referenced_locally
  const { route } = useRouteNode(nodeName);

  $effect(() => {
    onRoute(route.current?.name);
  });
</script>
