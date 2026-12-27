import { putField } from "@real-router/core/utils";
import { isServer } from "@solidjs/web";
import { $PROXY, createProjection } from "solid-js";

import { createSignalFromSource } from "./createSignalFromSource";

import type { RouterSource } from "@real-router/sources";
import type { NoFn } from "solid-js";

/** Captured at module load, like every intrinsic that reads or builds an object (#1971). */
const getPrototypeOf = Object.getPrototypeOf;
const getOwnPropertyDescriptor = Object.getOwnPropertyDescriptor;
const defineProperty = Object.defineProperty;
const objectKeys = Object.keys;
const objectCreate = Object.create;

/**
 * An object gets a copy in each place of a snapshot that it is in. There may be as
 * many such repeats as objects, and this many more: a list of the visited states,
 * each with the list of its own time, would double them at every navigation.
 */
const MAX_REPEATS = 10_000;

/** How deep the copies go: states that each have the one before would end the stack. */
const MAX_DEPTH = 1000;

/** The snapshot, its states and their channels: no published data. */
const LEVELS_ABOVE_DATA = 3;

/** What the stores hold as it is: the objects that `copySnapshot` has not copied. */
const uncopied = new WeakSet<object>();

/** On a copy, the key that it has instead of its `id`. */
const KEY = Symbol("key");

/** The key of an object that is matched by the field it stands in. */
const FIELD = Symbol("field");

interface Keyed {
  id?: unknown;
  [KEY]?: typeof FIELD | undefined;
}

/**
 * What Solid matches an object by, in a list and in a field. An object that is not
 * a copy matches itself alone, so nothing is merged into it, nor is it merged into
 * another. Solid takes a row by its index when the key is `undefined`.
 */
function keyOf(value: Keyed): unknown {
  if (uncopied.has(value)) {
    return value;
  }

  return KEY in value ? value[KEY] : (value.id ?? FIELD);
}

/** An object, and not one of a Solid store. */
function isData(value: unknown): value is object {
  return typeof value === "object" && value !== null && !($PROXY in value);
}

/**
 * Whether a copy by the keys is all of `value`: a class instance, a `Date` for one,
 * a list with a class or a field of its own and an object with a getter are more
 * than that.
 */
function isPlain(value: object): boolean {
  const prototype = getPrototypeOf(value) as object | null;

  return Array.isArray(value)
    ? prototype === Array.prototype && objectKeys(value).length <= value.length
    : (prototype === Object.prototype || prototype === null) &&
        objectKeys(value).every(
          (key) => !getOwnPropertyDescriptor(value, key)?.get,
        );
}

/**
 * A copy of the plain data of `snapshot`, new objects throughout. The router sends a
 * state twice, as `route` and then as `previousRoute`, and a store that is given the
 * state itself re-runs the readers of fields that did not change. What is not plain
 * data goes in as it is, its getters live.
 */
function copySnapshot<T>(snapshot: T): T {
  const met = new Set<object>();
  // The objects that the value at hand is in.
  const around = new Set<object>();
  let repeats = 0;

  const isOverLimit = (value: object): boolean => {
    const isRepeat = met.has(value);

    if (isRepeat) {
      repeats++;
    }

    met.add(value);

    return (
      around.size >= MAX_DEPTH || (isRepeat && repeats > met.size + MAX_REPEATS)
    );
  };

  const copyRows = (rows: readonly unknown[]): unknown[] => {
    const ids = new Set<unknown>();

    return rows.map((row) => {
      const copy = copyValue(row);

      if (copy !== row) {
        const { id } = row as Keyed;

        // Solid would show one of two rows with an `id` in the place of both.
        if (id == null || ids.has(id)) {
          defineProperty(copy, KEY, { value: undefined });
        }

        ids.add(id);
      }

      return copy;
    });
  };

  const copyFields = (fields: Record<string, unknown>): object => {
    const copies = objectCreate(
      getPrototypeOf(fields) as object | null,
    ) as Record<string, unknown>;
    const isAboveData = around.size < LEVELS_ABOVE_DATA;

    for (const key of objectKeys(fields)) {
      const field = fields[key];
      const copy = copyValue(field);

      // The params of `/users/:id` are one object, whichever user they name.
      if (isAboveData && copy !== field) {
        defineProperty(copy, KEY, { value: FIELD });
      }

      putField(copies, key, copy);
    }

    return copies;
  };

  const copyValue = (value: unknown): unknown => {
    if (!isData(value)) {
      return value;
    }

    if (isOverLimit(value) || around.has(value) || !isPlain(value)) {
      uncopied.add(value);

      return value;
    }

    around.add(value);

    const copy = Array.isArray(value)
      ? copyRows(value)
      : copyFields(value as Record<string, unknown>);

    around.delete(value);

    // An object that has met itself inside, such as a menu whose items have a
    // `parent`, stays whole. A state has a copy: a component may keep it.
    return uncopied.has(value) && around.size >= LEVELS_ABOVE_DATA
      ? value
      : copy;
  };

  return copyValue(snapshot) as T;
}

/**
 * Bridges a `RouterSource<T>` into a derived Solid store.
 *
 * Solid merges each snapshot into the store and keeps the proxies of the paths
 * that did not change, so a reader of `state.route.name` does not re-run when
 * `state.route.params` changes. The rows of a list are matched by `id`.
 *
 * **The store holds copies** (`copySnapshot`): the objects of the router's states
 * are not those of the store (#3170). A server's store merges nothing and needs
 * none.
 *
 * **Ownership**: must be called inside a reactive owner (component body or
 * `createRoot`). Same contract as `createSignalFromSource`.
 */
export function createStoreFromSource<T extends object>(
  source: RouterSource<T>,
): T {
  const snapshot = createSignalFromSource(source);

  return createProjection<T>(
    () => (isServer ? snapshot() : copySnapshot(snapshot())),
    {} as NoFn<T>,
    { key: keyOf },
  );
}
