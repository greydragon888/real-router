<script lang="ts">
  import { useRouteExit } from "@real-router/svelte";

  import type { Hears } from "./index";

  let { name, hears }: { name: string; hears: Hears } = $props();

  let exits = $state(0);

  useRouteExit(({ route, nextRoute }) => {
    exits += 1;

    return hears(name, route, nextRoute);
  });
</script>

<span data-exits={exits}></span>
