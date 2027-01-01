import type { Component } from "preact";

// Captured at module load, like every intrinsic that reads or builds an object (#1971).
const objectCreate = Object.create;
const objectValues = Object.values;

/** The bit of `__g` that Preact sets as it queues a component, and clears as it draws it. */
const QUEUED = 8;

/** A component on the page, as Preact keeps it. */
type Drawn = Component & {
  /** Its marks, a bit for each. */
  __g: number;
  /** The element that it stands in. Preact takes it away while the component waits. */
  __P: Element | null;
};

/** A `<Suspense>` on the page. */
type Boundary = Drawn & {
  /** Preact calls it with the vnode of each component under the boundary that begins to wait. */
  __c?: (promise: Promise<unknown>, vnode: { __c?: Drawn }) => void;
};

/**
 * Stands for a component that waits in the list of its boundary: when the data have
 * come, Preact calls `forceUpdate()` of what it finds there. The component stays as it
 * is, for a class may have a `forceUpdate()` of its own.
 */
function standIn(waiting: Drawn, around: Pick<Drawn, "__P">): Drawn {
  const forceUpdate = (): void => {
    waiting.__P = around.__P;
    waiting.__g &= ~QUEUED;
    waiting.forceUpdate();
  };

  return objectCreate(waiting, {
    forceUpdate: { value: forceUpdate },
  }) as Drawn;
}

/**
 * Mends two things in how Preact draws a component under a `<Suspense>` once its data
 * have come.
 *
 * Preact marks a component as it queues it, and does not queue a marked one. While a
 * component waits for its data, the queue passes it over and leaves the mark, and the
 * `forceUpdate()` that Preact calls when the data have come does not queue it. The
 * component keeps the page that the user has left (#3479), unless a draw from above
 * reaches it. Here the mark is taken off first.
 *
 * Preact also has the components that waited under one boundary draw into the element
 * around one of them. One that has a new root element to draw then puts it beside that
 * one, or throws. Here each draws into its own.
 *
 * It mends every component under a `<Suspense>`, one that reads no route too: a new
 * element goes before the next one, which has to be in its place as well.
 *
 * workaround: revisit:2027-06-14
 */
export function mendSuspense({ prototype }: { prototype?: unknown }): void {
  const boundary = prototype as Boundary | undefined;

  // An application may have a `Suspense` of its own in its tests.
  if (!boundary?.__c) {
    return;
  }

  const childDidSuspend = boundary.__c;

  boundary.__c = function (this: Boundary, promise, vnode) {
    const waiting = vnode.__c;
    const element = waiting?.__P;

    childDidSuspend.call(this, promise, vnode);

    if (!waiting || !element) {
      return;
    }

    // Preact has put the component into a list of the boundary. The list may have another
    // name in the next build of Preact.
    const list = objectValues(this).find(
      (value): value is Drawn[] =>
        Array.isArray(value) && value.at(-1) === waiting,
    );
    // Preact moves a boundary to another element behind the fallback of an outer one, and
    // back.
    const around = this.__P === element ? this : { __P: element };

    list?.splice(-1, 1, standIn(waiting, around));
  };
}
