<script lang="ts">
  import { link } from "@real-router/svelte";

  import type { LinkAttachmentParams } from "@real-router/svelte";
  import type { Snippet } from "svelte";

  let { params, children }: { params: LinkAttachmentParams; children?: Snippet } = $props();
</script>

<div role="button" tabindex="2" {@attach link(params)}>
  {@render children?.()}
</div>
