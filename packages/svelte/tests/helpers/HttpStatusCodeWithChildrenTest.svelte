<script lang="ts">
  import { HttpStatusCode } from "@real-router/svelte/ssr";
  import { HttpStatusProvider } from "@real-router/svelte/ssr";

  import type { HttpStatusSink } from "@real-router/svelte/ssr";

  interface Props {
    sink: HttpStatusSink;
  }

  let { sink }: Props = $props();
</script>

<HttpStatusProvider {sink}>
  <div data-testid="content">
    <HttpStatusCode code={410} />
    <p>Hello</p>
  </div>
</HttpStatusProvider>
