<script lang="ts">
  import { HttpStatusCode } from "@real-router/svelte/ssr";
  import { HttpStatusProvider } from "@real-router/svelte/ssr";

  import type { HttpStatusSink } from "@real-router/svelte/ssr";

  interface Props {
    sink: HttpStatusSink;
    code?: number;
  }

  let { sink, code = 404 }: Props = $props();
</script>

<HttpStatusProvider {sink}>
  <HttpStatusCode {code} />
</HttpStatusProvider>
