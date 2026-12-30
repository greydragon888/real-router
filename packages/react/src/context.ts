import { createContext } from "react";

import type { RouteContext as RouteContextType } from "./types";
import type { Router, Navigator, State } from "@real-router/core";

// The contexts of the provider use the `<T | null>` shape with a `null` default.
// Hooks (useRouter / useRoute / useNavigator) treat a `null` read as
// "RouterProvider missing" and throw — this surfaces wiring mistakes loudly
// instead of letting consumers chase an undefined router instance.
export const RouteContext = createContext<RouteContextType | null>(null);

export const RouterContext = createContext<Router | null>(null);

export const NavigatorContext = createContext<Navigator | null>(null);

/**
 * Asks the views around a component whether it hears that its router leaves a
 * route. `null` where no `<RouteView>` is around.
 */
export const SlotContext = createContext<
  ((router: Router, leaving: State) => boolean) | null
>(null);
