// packages/core/src/wiring/types.ts

import type { DependenciesStore } from "../dependenciesStore";
import type {
  EventBusNamespace,
  NavigationNamespace,
  OptionsNamespace,
  PluginsNamespace,
  RouteLifecycleNamespace,
  RouterLifecycleNamespace,
  RoutesNamespace,
  StateNamespace,
} from "../namespaces";
import type { Router } from "../Router";
import type { DefaultDependencies } from "../types";
import type { Limits } from "../types/internal";

/**
 * Shared bag of namespaces + accessors passed to {@link wireNamespaces} and its
 * `wire*` functions — the sole input to wiring. One interface, referenced by
 * every wire function, instead of a field list repeated across a builder class.
 */
export interface NamespaceBag<Dependencies extends DefaultDependencies> {
  /** Router instance — passed to namespaces for factory initialization */
  router: Router<Dependencies>;
  options: OptionsNamespace<Dependencies>;
  /** Immutable limits configuration */
  limits: Limits;
  dependenciesStore: DependenciesStore<Dependencies>;
  state: StateNamespace;
  routes: RoutesNamespace<Dependencies>;
  /** Route lifecycle namespace (canActivate/canDeactivate guards) */
  routeLifecycle: RouteLifecycleNamespace<Dependencies>;
  plugins: PluginsNamespace<Dependencies>;
  navigation: NavigationNamespace;
  /** Router lifecycle namespace (start/stop) */
  lifecycle: RouterLifecycleNamespace;
  /** EventBus namespace — unified FSM + EventEmitter abstraction */
  eventBus: EventBusNamespace;
}
