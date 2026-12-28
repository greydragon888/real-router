<script lang="ts">
  import { link } from "@real-router/svelte";

  import type { LinkAttachmentParams } from "@real-router/svelte";
  import type { Snippet } from "svelte";

  let {
    params,
    target,
    children,
  }: {
    params: LinkAttachmentParams;
    target?: string;
    children?: Snippet;
  } = $props();
</script>

<a href="/external" {target} {@attach link(params)}>
  {@render children?.()}
</a>
