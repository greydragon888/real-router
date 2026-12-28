<script lang="ts">
  import { link } from "@real-router/svelte";

  // A page in the legacy mode: a link to "about" with a button inside it. `on:click` adds a
  // listener to the element itself; Svelte calls an `onclick` from the element that
  // the page is mounted in. Without a handler of its own the link has no listener.
  export let own: ((event: MouseEvent) => void) | null = null;
  export let inside: (event: MouseEvent) => void = () => {};

  const about = { name: "about" };
  let open = true;

  /** Takes the link off the page. */
  export function close(): void {
    open = false;
  }
</script>

{#if open && own}
  <div data-testid="link" {@attach link(about)} on:click={own}>
    <button data-testid="inside" on:click={inside}></button>
  </div>
{:else if open}
  <div data-testid="link" {@attach link(about)}>
    <button data-testid="inside" on:click={inside}>
      <svg><rect data-testid="icon" /></svg>
    </button>
  </div>
{/if}
