<script lang="ts">
  import { useRoute, useRouter } from "@real-router/svelte";

  let { last }: { last: number } = $props();

  const router = useRouter();
  const { route } = useRoute<{ id: string }>();

  // Goes through its steps by itself, each of them a route.
  $effect(() => {
    const step = Number(route.current.params.id);

    if (step < last) {
      void router.navigate("users.view", { id: String(step + 1) });
    }
  });
</script>

step {route.current.params.id}
