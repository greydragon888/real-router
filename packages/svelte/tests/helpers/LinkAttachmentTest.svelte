<script lang="ts">
  import { link } from "@real-router/svelte";

  import type { LinkAttachmentParams } from "@real-router/svelte";
  import type { Snippet } from "svelte";

  let { params, element = "button", children }: { params: LinkAttachmentParams; element?: "button" | "a" | "div"; children?: Snippet } = $props();
</script>

{#if element === "button"}
  <button {@attach link(params)}>
    {@render children?.()}
  </button>
{:else if element === "a"}
  <a href="#" {@attach link(params)}>
    {@render children?.()}
  </a>
{:else}
  <div {@attach link(params)}>
    {@render children?.()}
  </div>
{/if}
