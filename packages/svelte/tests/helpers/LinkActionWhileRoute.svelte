<script lang="ts">
  import { createLinkAction } from "@real-router/svelte";

  import type { LinkActionParams } from "@real-router/svelte";
  import type { ActionReturn } from "svelte/action";

  // An action of the application: the element is a link while it has a route.
  let { initialParams }: { initialParams?: LinkActionParams } = $props();

  const link = createLinkAction();

  let params = $state(initialParams);

  export function updateParams(newParams?: LinkActionParams): void {
    params = newParams;
  }

  function linkWhile(
    node: HTMLElement,
    route?: LinkActionParams,
  ): ActionReturn<LinkActionParams | undefined> {
    let action = route && link(node, route);

    return {
      update(newRoute) {
        action?.destroy?.();
        action = newRoute && link(node, newRoute);
      },
      destroy() {
        action?.destroy?.();
      },
    };
  }
</script>

<button use:linkWhile={params}>Home</button>
