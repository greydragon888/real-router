<script lang="ts">
  import { link } from "@real-router/svelte";

  // A link around another element: the delegated handler finds the link from what is
  // clicked inside it (#1253).
  let { name }: { name: string } = $props();
</script>

<a {@attach link({ name })} data-testid="nested-link">
  <span data-testid="child">child</span>
</a>
