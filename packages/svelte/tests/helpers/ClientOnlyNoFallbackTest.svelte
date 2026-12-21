<script lang="ts">
  import { ClientOnly } from "@real-router/svelte/ssr";
</script>

<ClientOnly>
  <span data-testid="children">client content</span>
</ClientOnly>
