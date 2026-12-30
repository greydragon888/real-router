<script lang="ts">
  import { useRoute } from "@real-router/svelte";

  import LeftSection from "./LeftSection.svelte";

  import type { Hears } from "./index";

  let { at, hears }: { at: (moment: string) => void; hears: Hears } = $props();

  const { route } = useRoute();
</script>

{#key route.current.name}
  <LeftSection {at} {hears} />
{/key}
