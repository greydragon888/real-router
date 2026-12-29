import { getTransitionSource } from "@real-router/sources";

import { createReactiveSource } from "../createReactiveSource.svelte.js";
import { useRouter } from "./useRouter.svelte.js";

import type { RouterTransitionSnapshot } from "@real-router/sources";

export function useRouterTransition(): {
  readonly current: RouterTransitionSnapshot;
} {
  const router = useRouter();
  const source = getTransitionSource(router);

  return createReactiveSource(source);
}
