import { vitePreprocess } from "@sveltejs/vite-plugin-svelte";

export default {
  preprocess: vitePreprocess(),
  // Top-level `await` is gated behind this experimental compiler flag in
  // Svelte 5.54.x — both vite-plugin-svelte and svelte-check read this
  // file, so the flag must live here (not just in vite.config.ts).
  // ServerStats.svelte uses top-level await to demonstrate
  // <svelte:boundary pending>.
  compilerOptions: {
    experimental: { async: true },
    // With the flag on, Svelte calls `{#await}` deprecated. Reviews.svelte and
    // RelatedItems.svelte use the block on purpose: it is the form for an
    // application without the flag, shown next to the `await` of
    // ServerStats.svelte.
    warningFilter: (warning) => warning.code !== "await_block_deprecated",
  },
};
