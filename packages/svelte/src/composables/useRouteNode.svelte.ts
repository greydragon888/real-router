import { getNavigator } from "@real-router/core";
import { createRouteNodeSource } from "@real-router/sources";

import { createReactiveSource } from "../createReactiveSource.svelte.js";
import { createRouteContext } from "../createRouteContext.svelte.js";
import { useRouter } from "./useRouter.svelte.js";

import type { RouteContext } from "../types.js";

export function useRouteNode(nodeName: string): RouteContext {
  const router = useRouter();
  const navigator = getNavigator(router);

  const source = createRouteNodeSource(router, nodeName);
  const reactive = createReactiveSource(source);

  return createRouteContext(navigator, reactive);
}
