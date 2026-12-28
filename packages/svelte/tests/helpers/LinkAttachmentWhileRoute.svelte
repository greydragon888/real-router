<script lang="ts">
  import { link } from "@real-router/svelte";

  import type { LinkAttachmentParams } from "@real-router/svelte";

  // The element is a link while it has a route. `otherwise` are its attributes for
  // the rest of the time, and `always` for all of it.
  let {
    initialParams,
    tag = "button",
    always = {},
    otherwise = {},
  }: {
    initialParams?: LinkAttachmentParams;
    tag?: string;
    always?: Record<string, unknown>;
    otherwise?: Record<string, unknown>;
  } = $props();

  let params = $state(initialParams);

  export function updateParams(newParams?: LinkAttachmentParams): void {
    params = newParams;
  }
</script>

<svelte:element
  this={tag}
  data-testid="link"
  {...always}
  {...params ? {} : otherwise}
  {@attach params && link(params)}>Home</svelte:element
>
