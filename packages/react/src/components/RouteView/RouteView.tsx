import { useEffect, useMemo, useRef } from "react";

import { useRouteNode } from "../../hooks/useRouteNode";
import { Match, NotFound, Self } from "./components";
import { buildRenderList, collectElements } from "./helpers";
import { Slot, useViewAnswers } from "./Slot";

import type {
  MatchProps,
  NotFoundProps,
  RouteViewProps,
  SelfProps,
} from "./types";
import type { ReactElement } from "react";

function RouteViewRoot({
  nodeName,
  children,
}: Readonly<RouteViewProps>): ReactElement | null {
  const { route } = useRouteNode(nodeName);
  const hasBeenActivatedRef = useRef<Set<string> | null>(null);

  // eslint-disable-next-line @eslint-react/refs -- lazy init: assign once when null to avoid `new Set()` allocation on every render
  hasBeenActivatedRef.current ??= new Set();
  // eslint-disable-next-line @eslint-react/refs -- stable render cache; the ref is never reassigned after lazy init
  const hasBeenActivated = hasBeenActivatedRef.current;

  // Skip the Children.forEach + collectElements traversal when the children
  // reference is unchanged. The common SPA case is a stable JSX tree across
  // re-renders, so the cache hits on every render except the first.
  //
  // Streaming SSR caveat: with `renderToReadableStream`, React may invoke
  // RouteView multiple times across chunks with a fresh `children` reference
  // each time. The useMemo misses on each new render and the traversal runs
  // again — this is the expected SSR cost; the alternative would be build-
  // time codegen of the static route tree, which is out of scope here.
  const elements = useMemo(() => {
    const collected: ReactElement[] = [];

    collectElements(children, collected);

    return collected;
  }, [children]);

  const routeName = route?.name ?? null;
  const view = useViewAnswers(elements, nodeName, routeName);

  // Memoize the render walk by its inputs, as preact's RouteView does. The walk
  // is pure because `processMatch` does not mutate the keepAlive Set — the
  // effect below commits the activation (#1251) — so a parent re-render with no
  // route change reuses the walk instead of re-walking every Match.
  const { rendered, activatedName } = useMemo(() => {
    if (routeName === null) {
      return { rendered: [] as ReactElement[], activatedName: null };
    }

    const result = buildRenderList(
      elements,
      routeName,
      nodeName,
      hasBeenActivated,
    );

    return {
      rendered: result.rendered.map((slot) => (
        <Slot key={slot.key} slot={slot} view={view} />
      )),
      activatedName: result.activatedName,
    };
  }, [elements, routeName, nodeName, hasBeenActivated, view]);

  // Commit the keepAlive activation AFTER render, not during it. A render that
  // React discards under concurrent rendering must not record an activation
  // that never committed — otherwise a later render would show that
  // never-mounted match as a hidden keepAlive subtree. Adding the same name
  // twice is a no-op, so the effect is safe to re-run.
  // `hasBeenActivated` is a ref-held Set (above), mutated post-commit in this
  // effect — the concurrent-safe pattern #1251 established. @eslint-react's
  // experimental `immutability` rule (detection widened in v5.17) flags the ref
  // mutation and suggests state, which would defeat the ref's whole purpose
  // (re-render-free activation tracking). Intentional exception, scoped here.
  /* eslint-disable @eslint-react/immutability -- intentional post-commit ref-Set mutation, see #1251 */
  useEffect(() => {
    if (activatedName !== null) {
      hasBeenActivated.add(activatedName);
    }
  }, [activatedName, hasBeenActivated]);
  /* eslint-enable @eslint-react/immutability */

  if (rendered.length > 0) {
    return <>{rendered}</>;
  }

  return null;
}

RouteViewRoot.displayName = "RouteView";

// Not `FC`: its `displayName` is optional, and its result is wider.
type Named<Component> = Component & { displayName: string };

export const RouteView: Named<
  (props: RouteViewProps) => ReactElement | null
> & {
  Match: Named<(props: MatchProps) => null>;
  Self: Named<(props: SelfProps) => null>;
  NotFound: Named<(props: NotFoundProps) => null>;
} = Object.assign(RouteViewRoot, { Match, Self, NotFound });

export type {
  RouteViewProps,
  MatchProps as RouteViewMatchProps,
  SelfProps as RouteViewSelfProps,
  NotFoundProps as RouteViewNotFoundProps,
} from "./types";
