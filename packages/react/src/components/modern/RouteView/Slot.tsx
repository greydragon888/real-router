import { UNKNOWN_ROUTE } from "@real-router/core";
import {
  useCallback,
  useContext,
  useInsertionEffect,
  useLayoutEffect,
  useRef,
} from "react";

import { SlotContext } from "../../../context";
import { useRouter } from "../../../hooks/useRouter";
import { buildRenderList } from "./helpers";

import type { Router, State } from "@real-router/core";
import type { ReactElement } from "react";

/** What a view was rendered with, as of the last commit. */
interface View {
  readonly elements: ReactElement[];
  readonly nodeName: string;
  readonly routeName: string | null;
}

type SlotHears = (key: string | null, leaving: State) => boolean;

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

/**
 * Says whether the page in a slot of a view hears that the router leaves a
 * route. It does while the view has the slot on the screen, whatever the route:
 * React may not have rendered the next page yet, or may hold it back. A slot
 * that is not on the screen hears of its own route alone, or of a 404 in the
 * place of it: its page may wait under a fallback around the view.
 */
export function useSlotHears(
  elements: ReactElement[],
  nodeName: string,
  routeName: string | null,
): SlotHears {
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

  return useCallback((key, leaving) => {
    const view = viewRef.current;

    return (
      isShownFor(view, leaving.name, key) ||
      (isShownFor(view, view.routeName, key) &&
        (isOnScreenRef.current || isInPlaceOf(view, leaving, key)))
    );
  }, []);
}

/**
 * One slot of a `<RouteView>`. A hook inside asks whether to hear of a
 * navigation, and every view around it answers.
 */
export function Slot({
  slot,
  slotHears,
}: Readonly<{ slot: ReactElement; slotHears: SlotHears }>): ReactElement {
  const { key } = slot;
  const router = useRouter();
  const aroundHears = useContext(SlotContext);
  const hears = useCallback(
    // The page may be in a provider of its own, with another router: that one
    // leaves no route of this view.
    (asking: Router, leaving: State) =>
      aroundHears?.(asking, leaving) !== false &&
      (asking !== router || slotHears(key, leaving)),
    [aroundHears, router, slotHears, key],
  );

  return <SlotContext value={hears}>{slot}</SlotContext>;
}
