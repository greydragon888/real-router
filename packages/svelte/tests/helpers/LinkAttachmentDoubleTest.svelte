<script lang="ts">
  import { link } from "@real-router/svelte";

  import type { LinkAttachmentParams } from "@real-router/svelte";

  let { params1, params2 }: { params1: LinkAttachmentParams; params2: LinkAttachmentParams } = $props();
</script>

<button data-testid="btn1" {@attach link(params1)}>Button 1</button>
<button data-testid="btn2" {@attach link(params2)}>Button 2</button>
