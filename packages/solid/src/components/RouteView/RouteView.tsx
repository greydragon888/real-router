import { children as resolveChildren, createMemo, untrack } from "solid-js";

import { useRouteNode } from "../../hooks/useRouteNode";
import { useRouter } from "../../hooks/useRouter";
import { PageContext, usePage } from "../../page";
import { Match, NotFound, Self } from "./components";
import {
  collectElements,
  materializeWinner,
  pickWinner,
  winnersEqual,
} from "./helpers";

import type { Page } from "../../page";
import type { RouteViewMarker } from "./components";
import type { RouteViewWinner } from "./helpers";
import type {
  MatchProps,
  NotFoundProps,
  RouteViewProps,
  SelfProps,
} from "./types";
import type { JSX } from "@solidjs/web";
import type { Accessor, Component } from "solid-js";

function RouteViewRoot(props: Readonly<RouteViewProps>): JSX.Element {
  const nodeName = untrack(() => props.nodeName);
  const routeState = useRouteNode(nodeName);

  const resolved = resolveChildren(() => props.children);

  const elements = createMemo(() => {
    const arr: RouteViewMarker[] = [];

    collectElements(resolved(), arr);

    return arr;
  });

  // What the view has chosen last. `winner()` gives the one before it until Solid has
  // shown the page, which may wait for its data.
  let chosen: RouteViewWinner | null = null;
  let drawn: RouteViewMarker[] = [];

  // Winner-keyed pipeline (#1094).
  // `winner` re-computes on every node-signal fire, but its custom equality
  // (kind + marker identity) stops propagation when the same marker stays
  // active. `page` therefore materializes marker.children exactly once per
  // winner CHANGE — the active subtree is preserved across in-winner
  // navigations (React/Vue adapter parity) instead of dispose+recreate.
  const winner = createMemo<RouteViewWinner | null>(
    () => {
      const state = routeState();

      drawn = elements();
      chosen = state.route
        ? pickWinner(drawn, state.route.name, nodeName)
        : null;

      return chosen;
    },
    { equals: winnersEqual },
  );

  const router = useRouter();
  const around = usePage(router);

  const page = createMemo<Accessor<JSX.Element>>((before) => {
    const current = winner();

    // The route may have left the node, and the view goes with the page that it is in.
    if (current === null) {
      return () => null;
    }

    // Not as the view is created: what is around it may be on its way out with the
    // page before.
    if (before !== undefined) {
      around.turn();
    }

    const ownExit: Page["ownExit"] = (handler) => {
      const onExit = around.ownExit(handler);

      // Not by the route that is left. A log-out may have put a 404 in the place of the
      // page's own, and the router asks no handler as it does.
      return (context) =>
        winnersEqual(chosen, current) ? onExit(context) : undefined;
    };

    // The page goes in as a field of an object. A context makes one value of all that is
    // in it, and while the next page waits for its data, what a component of this one
    // opens would settle ahead of its elements coming into the document.
    const provided = (
      <PageContext
        value={{
          router,
          ownExit,
          turn: around.turn,
          shown: around.shown,
          keeps: (route) =>
            around.keeps(route) &&
            winnersEqual(pickWinner(drawn, route.name, nodeName), current),
        }}
      >
        {{ content: materializeWinner(current) } as unknown as JSX.Element}
      </PageContext>
    ) as unknown as Accessor<{ content: JSX.Element }>;

    // A context ends what is in it once nobody reads it, and the app may show something
    // else in place of the view.
    createMemo(() => provided());

    return () => provided().content;
  });

  return page as unknown as JSX.Element;
}

RouteViewRoot.displayName = "RouteView";

type Named<Props extends object> = Component<Props> & { displayName: string };

export const RouteView: Named<RouteViewProps> & {
  Match: Named<MatchProps>;
  Self: Named<SelfProps>;
  NotFound: Named<NotFoundProps>;
} = Object.assign(RouteViewRoot, { Match, Self, NotFound });

export type {
  RouteViewProps,
  MatchProps as RouteViewMatchProps,
  SelfProps as RouteViewSelfProps,
  NotFoundProps as RouteViewNotFoundProps,
} from "./types";
