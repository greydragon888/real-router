<script lang="ts">
  import { HttpStatusCode } from "@real-router/svelte/ssr";
  import { HttpStatusProvider } from "@real-router/svelte/ssr";

  import type { HttpStatusSink } from "@real-router/svelte/ssr";

  interface Props {
    outer: HttpStatusSink;
    inner: HttpStatusSink;
  }

  let { outer, inner }: Props = $props();
</script>

<HttpStatusProvider sink={outer}>
  <HttpStatusProvider sink={inner}>
    <HttpStatusCode code={404} />
  </HttpStatusProvider>
</HttpStatusProvider>
