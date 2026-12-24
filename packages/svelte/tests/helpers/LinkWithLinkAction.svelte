<script lang="ts">
  import { createLinkAction, Link } from "@real-router/svelte";

  // A `<Link>` around a `use:link` element, which takes attributes, handlers among
  // them.
  let { tag, own = {} }: { tag: string; own?: Record<string, unknown> } =
    $props();
  const link = createLinkAction();
</script>

<Link routeName="about">
  <svelte:element
    this={tag}
    use:link={{ name: "home" }}
    data-testid="inside"
    {...own}
  ></svelte:element>
</Link>
