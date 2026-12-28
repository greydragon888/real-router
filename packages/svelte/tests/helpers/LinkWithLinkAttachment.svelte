<script lang="ts">
  import { Link, link } from "@real-router/svelte";

  // A `<Link>` around an element with `{@attach link(…)}`, which takes attributes,
  // handlers among them.
  let { tag, own = {} }: { tag: string; own?: Record<string, unknown> } =
    $props();
</script>

<Link routeName="about">
  <svelte:element
    this={tag}
    {@attach link({ name: "home" })}
    data-testid="inside"
    {...own}
  ></svelte:element>
</Link>
