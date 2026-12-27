import { putField } from "@real-router/core/utils";
import { $PROXY, onCleanup } from "solid-js";
import { $RAW, createStore, produce, reconcile, unwrap } from "solid-js/store";
import { isServer } from "solid-js/web";

import type { RouterSource } from "@real-router/sources";

/** Captured at module load, like every intrinsic that reads or builds an object (#1971). */
const getPrototypeOf = Object.getPrototypeOf;
const getOwnPropertyDescriptor = Object.getOwnPropertyDescriptor;
const defineProperty = Object.defineProperty;
const objectKeys = Object.keys;
const objectCreate = Object.create;
const isFrozen = Object.isFrozen;
const hasOwn = Object.hasOwn;

/**
 * An object gets a copy in each place of a snapshot that it is in. There may be as
 * many such repeats as objects, and this many more: a list of the visited states,
 * each with the list of its own time, would double them at every navigation.
 */
const MAX_REPEATS = 10_000;

/** How deep the copies go: states that each have the one before would end the stack. */
const MAX_DEPTH = 1000;

/** The keys that `reconcile` passes over. */
const PASSED_OVER = ["__proto__", "constructor", "prototype"];

type Fields = Record<string, unknown>;

/** Where the next value for the place `key` is, if there is one. */
type PlaceOf = (key: string) => string | number | undefined;

const samePlace: PlaceOf = (key) => key;

/** Not a class instance, a `Date` or a promise. */
function isPlain(value: unknown): value is Fields {
  if (typeof value !== "object" || value === null) {
    return false;
  }

  const prototype = getPrototypeOf(value) as object | null;

  return prototype === null || prototype === Object.prototype;
}

/** Whether `reconcile` goes into `value`: a store wraps no other class instance. */
function isMergeable(value: object): boolean {
  return $PROXY in value || Array.isArray(value) || isPlain(value);
}

/**
 * A copy of a plain object, one level deep: `copyField` gives what stands in it
 * at each key. An `id` stays what it is: `reconcile` compares it, and a copy of an
 * object is equal to nothing.
 */
function copyFields(
  value: Fields,
  copyField: (fields: Fields, key: string) => unknown,
): Fields {
  const copy = objectCreate(getPrototypeOf(value) as object | null) as Fields;

  for (const key of objectKeys(value)) {
    putField(copy, key, key === "id" ? value[key] : copyField(value, key));
  }

  return copy;
}

/**
 * Whether a copy by the keys is less than `value`: without the signal behind a
 * getter, the class of a list, or the field that it has beside its rows. Solid
 * copies a frozen object in the same way itself.
 */
function isMoreThanValues(value: object): boolean {
  if (isFrozen(value)) {
    return false;
  }

  return Array.isArray(value)
    ? getPrototypeOf(value) !== Array.prototype ||
        objectKeys(value).length > value.length
    : objectKeys(value).some(
        (key) => getOwnPropertyDescriptor(value, key)?.get,
      );
}

/**
 * What a store holds for an object that it is given: the object under a store's
 * proxy, a copy of a frozen one, the object itself.
 */
function heldFor(value: object): object {
  const raw = (value as { [$RAW]?: object })[$RAW] ?? value;

  if (!isFrozen(raw)) {
    return raw;
  }

  if (Array.isArray(raw)) {
    return [...(raw as unknown[])];
  }

  return isPlain(raw) ? copyFields(raw, (fields, key) => fields[key]) : raw;
}

/**
 * A copy of `snapshot` for the store, and what is not copied in it. The states
 * and their channels are copies whatever is in them: a component may keep
 * `store.route`.
 */
function copySnapshot<T>(snapshot: T): { copy: T; asIs: Set<object> } {
  const asIs = new Set<object>();
  const met = new Set<unknown>();
  // The objects that the value at hand is in.
  const around = new Set<unknown>();
  let repeats = 0;

  /**
   * A copy of plain data. What has none goes in as it is: a class instance, what a
   * Solid store holds and an object with a getter, whose copies would no longer
   * follow their signals, a list with more than its rows, and an object that is
   * inside itself.
   */
  const copyValue = (value: unknown): unknown => {
    if (typeof value !== "object" || value === null) {
      return value;
    }

    if (around.has(value)) {
      throw new Error("No copy of a cycle", { cause: value });
    }

    const isRepeat = met.has(value);

    if (isRepeat) {
      repeats++;
    }

    met.add(value);

    if (
      (Array.isArray(value) || isPlain(value)) &&
      (!isRepeat || repeats <= met.size + MAX_REPEATS) &&
      around.size < MAX_DEPTH &&
      !($PROXY in value) &&
      !isMoreThanValues(value)
    ) {
      around.add(value);

      try {
        return Array.isArray(value)
          ? value.map((item) => copyValue(item))
          : copyFields(value, (fields, key) => copyValue(fields[key]));
      } catch (error) {
        if ((error as Error).cause !== value) {
          throw error;
        }
      } finally {
        around.delete(value);
      }
    }

    const held = heldFor(value);

    asIs.add(held);

    // Solid takes a proxy for what is under it, and does not walk through that.
    return (held as { [$PROXY]?: object })[$PROXY] ?? held;
  };

  const copyDown = (value: unknown, levels: number): unknown =>
    levels > 0 && isPlain(value)
      ? copyFields(value, (fields, key) => copyDown(fields[key], levels - 1))
      : copyValue(value);

  // A server's store is the object itself: it writes into nothing below its top
  // level, and a published store is no different from plain data there.
  const copy = isServer ? snapshot : (copyDown(snapshot, 3) as T);

  return { copy, asIs };
}

/** What `reconcile` finds a row by. */
const keyOf = (row: unknown): unknown =>
  row ? (row as { id?: unknown }).id : row;

/**
 * Where `given` has the row that `reconcile` merges into each row of `held`: it
 * finds it by the `id`, and takes the rows without one in their order. Nothing, when
 * it is uncertain which of several rows with one `id`, or without one, it takes.
 */
function placesOfRows(held: unknown[], given: unknown[]): PlaceOf | undefined {
  // The same rows, or the first of them: it reads no `id`, and one may throw.
  if (given.every((row, at) => row === held[at])) {
    return samePlace;
  }

  const heldKeys = Array.from(held, (row) => keyOf(row));
  const givenKeys = Array.from(given, (row) => keyOf(row));
  const longer = heldKeys.length > givenKeys.length ? heldKeys : givenKeys;

  if (longer.every((_, at) => heldKeys[at] === givenKeys[at])) {
    return samePlace;
  }

  const places = new Map(givenKeys.map((key, at) => [key, at]));

  return places.size === givenKeys.length &&
    new Set(heldKeys).size === heldKeys.length
    ? (at) => places.get(heldKeys[Number(at)])
    : undefined;
}

/**
 * Where `given` has what `reconcile` merges into each value of `held`. Nothing, when
 * it does not merge the two key by key, or the pairs of their rows are uncertain.
 */
function placesOf(held: unknown, given: unknown): PlaceOf | undefined {
  if (Array.isArray(held) && Array.isArray(given)) {
    try {
      return placesOfRows(held, given);
    } catch {
      // The `id` of a row throws, as it would to `reconcile`.
      return undefined;
    }
  }

  return isPlain(held) &&
    isPlain(given) &&
    held.id === given.id &&
    PASSED_OVER.every((key) => !hasOwn(held, key) && !hasOwn(given, key))
    ? samePlace
    : undefined;
}

/** Whether something of `asIs` is in `value`, or is `value`. */
function holds(value: unknown, asIs: Set<unknown>): boolean {
  return (
    asIs.has(value) ||
    ((isPlain(value) || Array.isArray(value)) &&
      objectKeys(value).some((key) => holds((value as Fields)[key], asIs)))
  );
}

/**
 * `reconcile` must not merge two values while one of them is in `asIs`, or holds
 * something that is. Each such value of `given` gets a getter in its place there,
 * which puts it in its place in `held` when `reconcile` reads it. `reconcile` then
 * passes over it, and the effects on the fields before it run first, as they do with
 * plain data.
 */
function putWhole(
  held: Fields,
  given: Fields,
  placeOf: PlaceOf,
  asIs: Set<unknown>,
): void {
  for (const key of objectKeys(held)) {
    const place = placeOf(key) as string;
    const from = held[key];
    const to = given[place];

    if (from === to) {
      continue;
    }

    const places =
      asIs.has(from) || asIs.has(to) ? undefined : placesOf(from, to);

    if (places) {
      putWhole(from as Fields, to as Fields, places, asIs);
    } else if (
      typeof to === "object" &&
      to !== null &&
      (holds(from, asIs) || holds(to, asIs))
    ) {
      defineProperty(given, place, {
        get: () => {
          // Once: `reconcile` reads a row again after it has moved others.
          defineProperty(given, place, { value: to });

          // By Solid's setter, which tells the readers, and leaves the old value
          // to those outside a pending transition. It takes what has `$RAW` for a
          // proxy, and so does not walk `to` once more.
          produce((fields: Fields) => {
            putField<unknown>(fields, key, { [$RAW]: to });
          })(held);

          return to;
        },
      });
    }
  }
}

/**
 * Bridges a `RouterSource<T>` into a Solid store (`createStore` + `reconcile`).
 *
 * Unlike `createSignalFromSource` (whole-value replacement via `===`), this
 * bridge uses `reconcile` on every emit so **unchanged nested paths retain
 * their object identity**. Components that read only `state.route.name` will
 * not re-run when `state.route.params` changes — granular reactivity without
 * manual memoisation.
 *
 * **The store holds copies.** `reconcile` writes the next snapshot into the
 * objects the store holds, and a snapshot carries the router's own ones: the
 * arrays of a committed state's `search`, the objects plugins publish in its
 * `context`. So plain data goes in as a copy (#3170). What has no copy goes in as
 * it is (`copyValue`), and `reconcile` does not write into it: another value for
 * its place is put there whole.
 *
 * **Ownership**: calls `onCleanup` — must be called inside a reactive owner
 * (component body or `createRoot`). Same contract as `createSignalFromSource`.
 *
 * The store starts at the snapshot read here. A source of
 * `@real-router/sources` notifies its listener of a snapshot its first
 * subscribe changes (`BaseSource.subscribe`), so no read follows the
 * subscribe.
 */
export function createStoreFromSource<T extends object>(
  source: RouterSource<T>,
): T {
  const initialSnapshot = source.getSnapshot();
  const initial = copySnapshot(initialSnapshot);
  const [state, setState] = createStore<T>({ ...initial.copy });
  // What the store holds as it is.
  let { asIs } = initial;

  // The snapshot the store last took. A store mounted while its source is
  // notifying — a component shown on that source's change — is called with the
  // snapshot it was built from: `BaseSource` also calls a listener added during
  // the notification. `reconcile` would write nothing for it; the reference
  // check skips the walk.
  let lastSnapshot: T = initialSnapshot;

  const unsubscribe = source.subscribe(() => {
    const nextSnapshot = source.getSnapshot();

    if (nextSnapshot === lastSnapshot) {
      return;
    }

    lastSnapshot = nextSnapshot;

    const next = copySnapshot(nextSnapshot);
    // Takes each proxy in the copy for what is under it, as the store holds it.
    const update = reconcile(next.copy);
    // Of both: what is given may be a copy that the store made.
    const known = new Set(
      [...asIs, ...next.asIs].filter((value) => isMergeable(value)),
    );

    // Before the update: an effect that it runs may throw.
    asIs = next.asIs;

    if (known.size > 0) {
      putWhole(unwrap(state) as Fields, next.copy as Fields, samePlace, known);
    }

    setState(update);
  });

  onCleanup(unsubscribe);

  return state;
}
