<script lang="ts">
  import { link } from "@real-router/svelte";

  import type { LinkAttachmentParams } from "@real-router/svelte";
  import type { Snippet } from "svelte";

  let { initialParams, children }: { initialParams: LinkAttachmentParams; children?: Snippet } = $props();

  let params = $state(initialParams);

  export function updateParams(newParams: LinkAttachmentParams): void {
    params = newParams;
  }
</script>

<button {@attach link(params)}>
  {@render children?.()}
</button>
