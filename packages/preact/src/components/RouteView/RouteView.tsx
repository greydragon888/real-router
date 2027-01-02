import { useContext, useLayoutEffect, useMemo, useRef } from "preact/hooks";

import { PageContext } from "../../context";
import { useRouteNode } from "../../hooks/useRouteNode";
import { useRouter } from "../../hooks/useRouter";
import { Match, NotFound, Self } from "./components";
import { buildRenderList, collectElements, getSlotKey } from "./helpers";

import type { Page } from "../../context";
import type {
  MatchProps,
  NotFoundProps,
  RouteViewProps,
  SelfProps,
} from "./types";
import type { VNode } from "preact";

function RouteViewRoot({
  nodeName,
  children,
}: Readonly<RouteViewProps>): VNode | null {
  const { route } = useRouteNode(nodeName);

  // Cache the flattened Match/Self/NotFound list across renders with unchanged
  // children. children only differs when the parent re-renders with a new
  // node, so this memoises the steady-state traversal.
  const elements = useMemo(() => {
    const collected: VNode[] = [];

    collectElements(children, collected);

    return collected;
  }, [children]);

  const routeName = route?.name;

  // buildRenderList is O(N) over Match/Self/NotFound children. Memo on
  // (elements, routeName, nodeName) skips the re-walk on parent re-renders
  // that don't change the active route; navigations always invalidate via
  // routeName.
  const rendered = useMemo(() => {
    if (routeName === undefined) {
      return [];
    }

    return buildRenderList(elements, routeName, nodeName).rendered;
  }, [elements, routeName, nodeName]);

  const router = useRouter();
  const around = useContext(PageContext);
  const view = { elements, nodeName, slotKey: rendered.at(0)?.key as unknown };
  const viewRef = useRef(view);

  // In a layout effect: the page that goes may navigate from the cleanup of its own.
  useLayoutEffect(() => {
    viewRef.current = view;
  });

  const page = useMemo<Page>(
    // The page may be in a provider of its own, with another router: that one
    // leaves no route of this view.
    () => ({
      ...around,
      keeps: (asking, next) => {
        const shown = viewRef.current;

        return (
          around.keeps(asking, next) &&
          (asking !== router ||
            getSlotKey(shown.elements, next.name, shown.nodeName) ===
              shown.slotKey)
        );
      },
    }),
    [around, router],
  );

  return rendered.length > 0 ? (
    <PageContext.Provider value={page}>{rendered}</PageContext.Provider>
  ) : null;
}

RouteViewRoot.displayName = "RouteView";

// Not `FunctionComponent`: its `displayName` is optional, and its result is wider.
type Named<Component> = Component & { displayName: string };

export const RouteView: Named<(props: RouteViewProps) => VNode | null> & {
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
