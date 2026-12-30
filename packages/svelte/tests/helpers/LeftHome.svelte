<script lang="ts">
  import { useRouteExit } from "@real-router/svelte";

  import type { Hears } from "./index";

  let { hears, duration }: { hears: Hears; duration: number } = $props();

  // The page plays its exit in its own markup, and says when it is over.
  let isLeaving = $state(false);
  let over: () => void;

  useRouteExit(async ({ route, nextRoute }) => {
    const isHeard = hears("home", route, nextRoute);

    isLeaving = true;
    await new Promise<void>((resolve) => {
      over = resolve;
    });
    await isHeard;
  });

  $effect(() => {
    if (isLeaving) {
      over();
    }
  });

  const stay = (_node: Element, forLong: number): { duration: number } => ({
    duration: forLong,
  });
</script>

<p class={{ isLeaving }} out:stay={duration}>home</p>
