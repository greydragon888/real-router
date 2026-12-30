import { useNavigator, useRouteEnter, useRouteExit } from "@real-router/solid";
import { animate } from "motion/mini";

const TRANSITION = { duration: 0.9, ease: [0.4, 0, 0.2, 1] } as const;

/** Under `prefers-reduced-motion` the page fades without the slide. */
function slide(transform: string | string[]): {
  transform?: string | string[];
} {
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;

  return reduced ? {} : { transform };
}

/**
 * Fades the page out before the router leaves it, and the next one in.
 *
 * The router waits for the promise of `useRouteExit`, so the URL and the page
 * change together, once the old page has gone.
 */
export function usePageTransition(page: () => HTMLElement): void {
  const navigator = useNavigator();

  useRouteExit(async ({ signal }) => {
    const exit = animate(
      page(),
      { opacity: 0, ...slide("translateX(-20px)") },
      TRANSITION,
    );
    const calledOff = new Promise<void>((resolve) => {
      signal.addEventListener(
        "abort",
        () => {
          // The page comes back, unless the navigation that called this one
          // off starts an exit of its own.
          animate(page(), { opacity: 1, ...slide("none") }, TRANSITION);
          resolve();
        },
        { once: true },
      );
    });

    await Promise.race([exit, calledOff]);
  });

  useRouteEnter(() => {
    // A page that sends the visitor on as it opens is leaving by now. Its
    // entry would take the place of the exit whose end the router waits for.
    if (navigator.isLeaveApproved()) {
      return;
    }

    animate(
      page(),
      { opacity: [0, 1], ...slide(["translateX(20px)", "none"]) },
      TRANSITION,
    );
  });
}
