<script lang="ts">
  import { link } from "@real-router/svelte";

  import SpreadButton from "./SpreadButton.svelte";

  import type { LinkAttachmentParams } from "@real-router/svelte";

  let { params }: { params: LinkAttachmentParams } = $props();
</script>

<SpreadButton {@attach link(params)} />
