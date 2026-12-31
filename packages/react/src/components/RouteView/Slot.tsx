import {
  use,
  useInsertionEffect,
  useLayoutEffect,
  useMemo,
  useRef,
} from "react";

import { PageContext } from "../../context";
import { useRouter } from "../../hooks/useRouter";
import { buildRenderList } from "./helpers";

import type { Page } from "../../context";
import type { ReactElement } from "react";

/** What a view was rendered with, as of the last commit. */
interface View {
  readonly elements: ReactElement[];
  readonly nodeName: string;
  readonly routeName: string | null;
}

interface ViewAnswers {
  /** Whether the view would keep the page in a slot for a route. */
  keeps: (key: string | null, routeName: string) => boolean;
  /** Whether a slot is the one that the last commit of the view shows. */
  isShown: (key: string | null) => boolean;
  /** Whether the view is on the screen. What hides a view hides the ones inside it. */
  isOnScreen: () => boolean;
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
      keeps: (key, name) => isShownFor(viewRef.current, name, key),
      isShown: (key) =>
        isShownFor(viewRef.current, viewRef.current.routeName, key),
      isOnScreen: () => isOnScreenRef.current,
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
  const around = use(PageContext);
  const page = useMemo<Page>(
    () => ({
      ...around,
      keeps: (asking, routeName) =>
        around.keeps(asking, routeName) &&
        (asking !== router || view.keeps(key, routeName)),
      isShown: () => around.isShown() && view.isShown(key),
      isOnScreen: view.isOnScreen,
    }),
    [around, router, view, key],
  );

  return <PageContext value={page}>{slot}</PageContext>;
}
