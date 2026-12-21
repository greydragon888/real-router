<script lang="ts">
  import { ServerOnly } from "@real-router/svelte/ssr";
</script>

<ServerOnly>
  <span data-testid="children">server content</span>
</ServerOnly>
