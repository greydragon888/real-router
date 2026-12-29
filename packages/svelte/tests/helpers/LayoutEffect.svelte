<script lang="ts">
  import { useRoute } from "@real-router/svelte";

  let { onRoute }: { onRoute: (name: string) => void } = $props();

  const { route } = useRoute();

  $effect(() => {
    onRoute(route.current.name);
  });
</script>
