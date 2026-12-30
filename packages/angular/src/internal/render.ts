import { isPlatformServer } from "@angular/common";
import {
  afterNextRender,
  ChangeDetectorRef,
  effect,
  ElementRef,
  inject,
  NgZone,
  PLATFORM_ID,
} from "@angular/core";

/** A render that the adapter makes itself, in the task of a navigation. */
interface Render {
  isOver: boolean;
}

let current: Render | null = null;

/** Renders a view now. Angular calls no `afterNextRender` for such a render. */
export function renderNow(view: ChangeDetectorRef): void {
  // A page that sends the visitor on from an effect has another view rendered
  // inside this render, which then goes on to the next page.
  const around = current;
  const render: Render = { isOver: false };

  current = render;

  try {
    view.detectChanges();
  } finally {
    render.isOver = true;
    current = around;
  }
}

/**
 * Whether the component or directive that asks has been rendered (#3447). On the
 * server nothing is shown, and anywhere else there is no render to wait for.
 */
export function injectIsRendered(): () => boolean {
  const view = inject(ChangeDetectorRef, { optional: true });
  const host = inject<ElementRef<Node | undefined>>(ElementRef, {
    optional: true,
  });
  const zone = inject(NgZone, { optional: true });

  // A component and a directive have the first two, an application the third. A
  // test of the class alone may leave any of them out.
  if (!view || !host || !zone) {
    return () => true;
  }

  if (isPlatformServer(inject(PLATFORM_ID))) {
    return () => false;
  }

  let reachedIn: Render | null = null;
  let isRendered = false;

  // Angular runs it when a render reaches the view that the component stands in.
  effect(() => {
    reachedIn = current;
  });
  // An error may keep Angular from rendering a component that is on the page. The
  // timer is set below the `effect()`, for the render that it asks Angular for to
  // come first, and outside of Angular's zone, where it would ask for another.
  const timer = zone.runOutsideAngular(() =>
    setTimeout(() => {
      // Such a test may give it all three, with no element.
      isRendered = host.nativeElement?.isConnected === true;
    }),
  );

  // The end of Angular's own render, in the first of its phases: a page may
  // navigate from an `afterNextRender()` of its own.
  afterNextRender({
    earlyRead: () => {
      clearTimeout(timer);
      isRendered = true;
    },
  });

  return () => isRendered || reachedIn?.isOver === true;
}
