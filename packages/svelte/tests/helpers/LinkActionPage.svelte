<script lang="ts">
  import { createLinkAction, Link } from "@real-router/svelte";

  // A `use:link` element to "about" with something inside it and an element
  // around it. Each of the three takes attributes, handlers among them. The content
  // is an element of the given name, or one of those that the markup below names.
  let {
    tag = "div",
    own = {},
    content = "button",
    inside = {},
    around = {},
  }: {
    tag?: string;
    own?: Record<string, unknown>;
    content?: string;
    inside?: Record<string, unknown>;
    around?: Record<string, unknown>;
  } = $props();

  const link = createLinkAction();
  const home = { name: "home" };
  let open = $state(true);
  let swapped = $state(false);

  /** Takes the element off the page. */
  export function close(): void {
    open = false;
  }

  /** Puts another element in the place of the one inside. */
  export function swap(): void {
    swapped = true;
  }
</script>

{#if open}
  <div {...around}>
    <svelte:element
      this={tag}
      use:link={{ name: "about" }}
      data-testid="link"
      {...own}
    >
      {#if swapped}
        <i></i>
      {:else if content === "icon"}
        <svg><rect data-testid="inside" {...inside} /></svg>
      {:else if content === "button with an icon"}
        <button {...inside}><svg><rect data-testid="inside" /></svg></button>
      {:else if content === "drawing"}
        <svg><a data-testid="inside" href="/home" {...inside}></a></svg>
      {:else if content === "use:link"}
        <a data-testid="inside" href="/home" use:link={home} {...inside}></a>
      {:else if content === "use:link of a drawing"}
        <svg><a data-testid="inside" href="/home" use:link={home} {...inside}></a></svg>
      {:else if content === "Link"}
        <Link data-testid="inside" routeName="home" {...inside} />
      {:else if content !== "none"}
        <svelte:element this={content} data-testid="inside" {...inside} />
      {/if}
    </svelte:element>
  </div>
{/if}
