<script lang="ts">
  import ExitPage from "./ExitPage.svelte";
  import LeftPart from "./LeftPart.svelte";

  import type { Hears } from "./index";

  let { at, hears }: { at: (moment: string) => void; hears: Hears } = $props();
</script>

<LeftPart name="account" {hears} /><ExitPage {at} onExit={() => {}} />
