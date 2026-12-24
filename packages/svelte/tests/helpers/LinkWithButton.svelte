<script lang="ts">
  import { Link } from "@real-router/svelte";

  // A `<Link>` around a button with a handler of its own.
  let { onclick }: { onclick: (event: MouseEvent) => void } = $props();
</script>

<Link routeName="one-more-test">
  <button {onclick}>Like</button>
</Link>
