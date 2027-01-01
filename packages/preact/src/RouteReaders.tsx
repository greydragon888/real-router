import { useState } from "preact/hooks";

import { RouteContext } from "./context";

import type { RouteContext as RouteContextType } from "./types";
import type { ComponentChildren } from "preact";

interface Provider {
  /** Queues the readers of the context when the value of the provider is not that of the props. */
  shouldComponentUpdate?: (props: { value?: unknown }) => void;
}

/** The providers above a component, by the `__c` of their context: the second argument of a function one. */
type Providers = Record<string, Provider | undefined>;

interface RouteReadersProps {
  value: RouteContextType;
  children: ComponentChildren;
}

/** Returns what tells the readers of `RouteContext` of each new value. */
function followRoute(providers: Providers): (value: RouteContextType) => void {
  let told: RouteContextType | undefined;

  return (value) => {
    if (value !== told) {
      told = value;
      // Props with no value: any route is another one.
      providers[
        (RouteContext as unknown as { __c: string }).__c
      ]?.shouldComponentUpdate?.({});
    }
  };
}

/**
 * Stands right under the provider of the route, and tells its readers of a new route in
 * a render as well.
 *
 * Preact tells the readers of a context of its next value in the
 * `shouldComponentUpdate()` of the provider, and skips that once after an error that
 * has come up to the provider, or a fallback above it: the readers would miss one
 * route.
 *
 * workaround: revisit:2027-06-14
 */
export function RouteReaders(
  { value, children }: RouteReadersProps,
  providers: Providers = {},
): ComponentChildren {
  const [tellReaders] = useState(() => followRoute(providers));

  tellReaders(value);

  return children;
}
