import { UNKNOWN_ROUTE } from "@real-router/core";
import {
  useContext,
  useInsertionEffect,
  useLayoutEffect,
  useMemo,
  useRef,
} from "react";

import { PageContext } from "../../../context";
import { useRouter } from "../../../hooks/useRouter";
import { buildRenderList } from "./helpers";

import type { Page } from "../../../context";
import type { State } from "@real-router/core";
import type { ReactElement } from "react";

/** What a view was rendered with, as of the last commit. */
interface View {
  readonly elements: ReactElement[];
  readonly nodeName: string;
  readonly routeName: string | null;
}

interface ViewAnswers {
  /**
   * Whether the page in a slot hears that the router leaves a route. It does while the
   * view has the slot on the screen, whatever the route: React may not have rendered the
   * next page yet, or may hold it back. A slot that is not on the screen hears of its own
   * route alone, or of a 404 in the place of it: its page may wait under a fallback
   * around the view.
   */
  hears: (key: string | null, leaving: State) => boolean;
  /** Whether the view would keep the page in a slot for a route. */
  keeps: (key: string | null, route: State) => boolean;
}

const NOTHING_KEPT: ReadonlySet<string> = new Set();

/** Is a route in the node of a view? Every route is in the root, `""`. */
function isInNode(routeName: string, nodeName: string): boolean {
  return nodeName === "" || `${routeName}.`.startsWith(`${nodeName}.`);
}

/** Is the slot with a key the one that a view shows for a route? */
function isShownFor(
  { elements, nodeName }: View,
  routeName: string | null,
  key: string | null,
): boolean {
  return (
    routeName !== null &&
    // Outside of its node a view shows nothing, and the walk can throw there.
    isInNode(routeName, nodeName) &&
    buildRenderList(elements, routeName, nodeName, NOTHING_KEPT).rendered.at(0)
      ?.key === key
  );
}

/**
 * Is a 404 in the place of the page in a slot? The router asks no page as it puts
 * a 404 there, so the page has its exit as the router leaves the 404. One that
 * follows another 404, or a start, does not say in whose place it is: the page is
 * asked then too.
 */
function isInPlaceOf(
  view: View,
  { name, transition: { from = UNKNOWN_ROUTE } }: State,
  key: string | null,
): boolean {
  return (
    name === UNKNOWN_ROUTE &&
    (from === UNKNOWN_ROUTE || isShownFor(view, from, key))
  );
}

/** What a view answers about its slots, by what the last commit of it shows. */
export function useViewAnswers(
  elements: ReactElement[],
  nodeName: string,
  routeName: string | null,
): ViewAnswers {
  const viewRef = useRef<View>({ elements, nodeName, routeName });
  const isOnScreenRef = useRef(false);

  // Ahead of the layout effects of the page that opens in the same commit: one
  // of them may navigate, and the hook of the page that has left asks this view.
  useInsertionEffect(() => {
    viewRef.current = { elements, nodeName, routeName };
  }, [elements, nodeName, routeName]);

  // React cleans up a layout effect as a <Suspense> hides the component.
  useLayoutEffect(() => {
    isOnScreenRef.current = true;

    return () => {
      isOnScreenRef.current = false;
    };
  }, []);

  return useMemo(
    () => ({
      hears: (key, leaving) => {
        const view = viewRef.current;

        return (
          isShownFor(view, leaving.name, key) ||
          (isShownFor(view, view.routeName, key) &&
            (isOnScreenRef.current || isInPlaceOf(view, leaving, key)))
        );
      },
      keeps: (key, route) => isShownFor(viewRef.current, route.name, key),
    }),
    [],
  );
}

/**
 * One slot of a `<RouteView>`. A hook inside asks whether to hear of a
 * navigation, and every view around it answers.
 */
export function Slot({
  slot,
  view,
}: Readonly<{ slot: ReactElement; view: ViewAnswers }>): ReactElement {
  const { key } = slot;
  const router = useRouter();
  const around = useContext(PageContext);
  const page = useMemo<Page>(
    // The page may be in a provider of its own, with another router: that one
    // leaves no route of this view.
    () => ({
      ...around,
      hears: (asking, leaving) =>
        around.hears(asking, leaving) &&
        (asking !== router || view.hears(key, leaving)),
      keeps: (asking, route) =>
        around.keeps(asking, route) &&
        (asking !== router || view.keeps(key, route)),
    }),
    [around, router, view, key],
  );

  return <PageContext value={page}>{slot}</PageContext>;
}
