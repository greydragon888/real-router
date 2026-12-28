<script lang="ts">
  import { link } from "@real-router/svelte";

  // Links by the names of their elements and routes.
  let { initialLinks }: { initialLinks: Record<string, string> } = $props();

  let links = $state(initialLinks);

  export function setLinks(newLinks: Record<string, string>): void {
    links = newLinks;
  }
</script>

{#each Object.entries(links) as [id, name] (id)}
  <button data-testid={id} {@attach link({ name })}>{name}</button>
{/each}
