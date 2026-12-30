<script lang="ts">
  import { RouterProvider } from "@real-router/svelte";

  import SortedHeadings from "./SortedHeadings.svelte";

  import type { Router } from "@real-router/core";

  type GetBox = () => HTMLElement | null;

  interface Props {
    router: Router;
    selector?: string;
    scrollContainer: (picked: () => string) => GetBox;
    /** Runs in an effect of the app. */
    onPicked?: (picked: string) => void;
  }

  // A page with two boxes. The reader picks one, and the title of the page names it.
  let {
    router,
    selector = "h2",
    scrollContainer,
    onPicked,
  }: Props = $props();

  let picked = $state("list");
  const getBox: GetBox = $derived(scrollContainer(() => picked));

  $effect(() => {
    document.title = picked;
    onPicked?.(picked);
  });
</script>

<RouterProvider
  {router}
  scrollSpy={{ selector, scrollContainer: getBox }}
>
  {#each ["list", "text"] as name (name)}
    <button onclick={() => (picked = name)}>{name}</button>
    <main id={name}>
      <SortedHeadings of={name} />
    </main>
  {/each}
</RouterProvider>
