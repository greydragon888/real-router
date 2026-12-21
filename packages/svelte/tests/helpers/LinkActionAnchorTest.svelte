<script lang="ts">
  import { createLinkAction } from "@real-router/svelte";

  import type { LinkActionParams } from "@real-router/svelte";
  import type { Snippet } from "svelte";

  let {
    params,
    target,
    children,
  }: {
    params: LinkActionParams;
    target?: string;
    children?: Snippet;
  } = $props();

  const link = createLinkAction();
</script>

<a href="/external" {target} use:link={params}>
  {@render children?.()}
</a>
