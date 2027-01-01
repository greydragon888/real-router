<script lang="ts">
  import { RouterProvider } from "@real-router/svelte";

  import type { ScrollSpyOptions } from "../../../src/dom-utils";
  import type { Router } from "@real-router/core";

  interface Props {
    router: Router;
    page: string;
    scrollSpy: ScrollSpyOptions | undefined;
  }

  let { router, page, scrollSpy }: Props = $props();
</script>

<RouterProvider {router} {scrollSpy}>
  {#key page}
    <main>
      <h2 id={page}></h2>
    </main>
  {/key}
</RouterProvider>
