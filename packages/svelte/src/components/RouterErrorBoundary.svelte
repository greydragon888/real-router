<script lang="ts">
  import { createDismissableError } from "@real-router/sources";
  import { untrack } from "svelte";

  import { useRouter } from "../composables/useRouter.svelte.js";
  import { createReactiveSource } from "../createReactiveSource.svelte.js";

  import type { RouterError, State } from "@real-router/core";
  import type { Snippet } from "svelte";

  interface Props {
    children: Snippet;
    fallback: Snippet<[RouterError | Error, () => void]>;
    onError?: (
      error: RouterError | Error,
      toRoute: State | null,
      fromRoute: State | null,
    ) => void;
  }

  let { children, fallback, onError }: Props = $props();

  const router = useRouter();
  const snapshot = createReactiveSource(createDismissableError(router));

  $effect(() => {
    const snap = snapshot.current;

    if (!snap.error) {

      return;

    }

    const { error, toRoute, fromRoute } = snap;

    untrack(() => {
      try {
        onError?.(error, toRoute, fromRoute);
      } catch (callbackError) {
        console.error(
          "[real-router] RouterErrorBoundary onError handler threw:",
          callbackError,
        );
      }
    });
  });
</script>

<!-- eslint-disable-next-line @typescript-eslint/no-unnecessary-condition -- `children` is typed as required; a consumer outside the type renders nothing rather than throwing -->
{@render children?.()}
{#if snapshot.current.error}
  {@render fallback(snapshot.current.error, snapshot.current.resetError)}
{/if}
