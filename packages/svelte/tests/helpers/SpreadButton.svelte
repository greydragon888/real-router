<script lang="ts">
  import type { HTMLButtonAttributes } from "svelte/elements";

  // A button of a UI kit: it passes what it is given to its element.
  let props: HTMLButtonAttributes = $props();
</script>

<button {...props}></button>
