// packages/solid/tests/property/createStoreFromSource.properties.ts

/**
 * Property-based tests for `createStoreFromSource` — the Solid-specific bridge
 * from `RouterSource<T>` to a derived store.
 *
 * Invariants:
 *
 * - **Initial state mirrors getSnapshot()** — the values match field by field
 *   at creation time.
 * - **Unchanged paths keep their identity** — the main reason to pick a store
 *   over a signal. After re-emitting a snapshot in which one sub-object is
 *   shallow-equal but a freshly-allocated reference, that nested reference must
 *   NOT change: readers of an unchanged path don't see a new reference and
 *   don't re-run.
 * - **Changes are visible per-property** — emitting a snapshot with a single
 *   field change propagates the new value into the store at that path.
 * - **Cleanup unsubscribes** — after the owner disposes, source emits no
 *   longer affect the store.
 * - **The store holds copies** — no emission writes into a snapshot, after each
 *   one the store shows the snapshot that it carried, and a Solid store in a
 *   snapshot stays live (#3170).
 * - **A row keeps its identity by its `id`**, and one without an `id` by its
 *   index.
 */

import { fc, test } from "@fast-check/vitest";
import { createRoot, flush, runWithOwner, snapshot } from "solid-js";
import { describe, expect } from "vitest";

import { createStoreFromSource } from "../../src/createStoreFromSource";
import {
  arbSnapshot,
  arbStates,
  arbStatesWithStores,
  commitStates,
  createMockSource,
  type DrawnState,
  NUM_RUNS,
  type RouteSnapshotLike,
  type StateLike,
} from "./helpers";

describe("createStoreFromSource — Property Tests (Solid)", () => {
  describe("Invariant 1: initial state mirrors getSnapshot()", () => {
    test.prop([arbSnapshot], { numRuns: NUM_RUNS.thorough })(
      "store fields match snapshot fields at creation time",
      (initial) => {
        const { source } = createMockSource(initial);

        createRoot((dispose) => {
          const store = createStoreFromSource(source);

          // Property-level deep value equality.
          expect(store.route).toStrictEqual(initial.route);
          expect(store.previousRoute).toStrictEqual(initial.previousRoute);

          dispose();
        });
      },
    );
  });

  describe("Invariant 2: unchanged paths keep their identity", () => {
    // Emitting a snapshot where one nested sub-object is structurally equal
    // but freshly allocated must keep the store's nested reference stable.
    test.prop([arbSnapshot], { numRuns: NUM_RUNS.thorough })(
      "structurally-equal route → store.route keeps the same reference",
      (initial) => {
        // We need route to exist to compare its reference across emits.
        fc.pre(initial.route !== undefined);

        const { source, emit } = createMockSource(initial);

        createRoot((dispose) => {
          const store = createStoreFromSource(source);

          const routeRefBefore = store.route;

          // A structurally identical snapshot with a freshly-allocated route.
          emit({
            route: { ...initial.route! },
            previousRoute: initial.previousRoute
              ? { ...initial.previousRoute }
              : undefined,
          });

          const routeRefAfter = store.route;

          expect(routeRefAfter).toBe(routeRefBefore);

          dispose();
        });
      },
    );
  });

  describe("Invariant 3: changes are visible per-property", () => {
    test.prop(
      [arbSnapshot, fc.constantFrom("home", "users", "users.view", "admin")],
      { numRuns: NUM_RUNS.thorough },
    )(
      "emitting a snapshot with a new route.name updates the store path",
      (initial, newName) => {
        fc.pre(initial.route !== undefined && initial.route.name !== newName);

        const { source, emit } = createMockSource(initial);

        createRoot((dispose) => {
          const store = createStoreFromSource(source);

          emit({
            ...initial,
            route: { ...initial.route!, name: newName },
          });

          expect(store.route?.name).toBe(newName);

          dispose();
        });
      },
    );
  });

  describe("Invariant 4: cleanup unsubscribes from the source", () => {
    test.prop([arbSnapshot, arbSnapshot], { numRuns: NUM_RUNS.thorough })(
      "after dispose, source.emit() does not mutate the store",
      (initial, next) => {
        const { source, emit, listeners } = createMockSource(initial);

        let dispose: () => void = () => {};
        let store: RouteSnapshotLike | undefined;

        createRoot((d) => {
          dispose = d;
          store = createStoreFromSource(source);
        });

        expect(listeners()).toBe(1);

        const before = store!.route;

        dispose();

        expect(listeners()).toBe(0);

        emit(next);

        // After dispose, the store snapshot must not have changed.
        expect(store!.route).toBe(before);
      },
    );
  });

  describe("Invariant 5: the store holds copies (#3170)", () => {
    // The snapshots of a router: each names the state it moved to and the one
    // it left, so an emission carries an object the store has already read.
    interface StatesSnapshot {
      route: StateLike | undefined;
      previousRoute: StateLike | undefined;
    }

    interface Menu {
      items: { title: string; menu?: Menu }[];
    }

    // Among the runs whatever the generator draws: values that the second state
    // would write over.
    const overwritten: [DrawnState[]] = [
      [1, 2].map((visit) => ({
        name: "home",
        search: { tags: { kind: "data", data: [visit] } },
        context: {
          data: { kind: "data", data: [{ id: 1, label: visit }] },
          visit: { kind: "data", data: null },
        },
      })),
    ];

    /** Emits every state, and calls `check` with the store after each one. */
    function emitStates(
      states: readonly StateLike[],
      check: (store: StatesSnapshot, index: number) => void,
    ): void {
      const { source, emit } = createMockSource<StatesSnapshot>({
        route: states[0],
        previousRoute: undefined,
      });

      // One state alone would emit nothing.
      expect(states.length).toBeGreaterThan(1);

      createRoot((dispose) => {
        const store = createStoreFromSource(source);

        for (let i = 1; i < states.length; i++) {
          emit({ route: states[i], previousRoute: states[i - 1] });
          check(store, i);
        }

        dispose();
      });
    }

    test.prop([arbStates], {
      numRuns: NUM_RUNS.thorough,
      examples: [overwritten],
    })("no emission writes into a snapshot", (drawn) => {
      const { states } = commitStates(drawn);

      emitStates(states, () => {});

      expect(states).toStrictEqual(commitStates(drawn).states);
    });

    test.prop([arbStates], {
      numRuns: NUM_RUNS.thorough,
      examples: [overwritten],
    })("the store shows the last snapshot after every emission", (drawn) => {
      const { states: expected } = commitStates(drawn);

      emitStates(commitStates(drawn).states, (store, i) => {
        expect(store.route).toStrictEqual(expected[i]);
        expect(store.previousRoute).toStrictEqual(expected[i - 1]);
      });
    });

    test.prop([arbStatesWithStores], { numRuns: NUM_RUNS.thorough })(
      "a write into a published Solid store shows at once",
      (drawn) => {
        const { states, writes } = commitStates(drawn);

        emitStates(states, (store, i) => {
          // As an event handler writes: in no owner.
          runWithOwner(null, () => {
            for (const [index, write] of writes.entries()) {
              write(i * 100 + index);
            }
          });
          flush();

          expect(store.route).toStrictEqual(states[i]);
          expect(store.previousRoute).toStrictEqual(states[i - 1]);
        });
      },
    );

    test("a list right in the snapshot is a copy too", () => {
      const first = { rows: [{ id: 1, label: "a" }] };
      const { source, emit } = createMockSource(first);

      createRoot((dispose) => {
        const store = createStoreFromSource(source);

        emit({ rows: [{ id: 1, label: "b" }] });

        expect(store.rows).toStrictEqual([{ id: 1, label: "b" }]);
        expect(first.rows).toStrictEqual([{ id: 1, label: "a" }]);

        dispose();
      });
    });

    // On its own source: a next snapshot need not have what the last one had.
    test.each([
      ["menu", (menu: Menu): object => menu],
      ["list", (menu: Menu): object => menu.items],
    ])("a frozen %s that its items know is not written into", (_, partOf) => {
      const menu: Menu = { items: [] };
      const next: Menu = { items: [{ title: "news" }] };

      menu.items.push({ title: "guide", menu });
      Object.freeze(partOf(menu));

      const { source, emit } = createMockSource({
        route: { context: { part: partOf(menu) } },
      });

      createRoot((dispose) => {
        const store = createStoreFromSource(source);

        emit({ route: { context: { part: partOf(next) } } });

        expect(store.route.context.part).toStrictEqual(partOf(next));
        expect(menu.items[0].title).toBe("guide");

        dispose();
      });
    });

    test("an object in very many places gets a copy in each, up to a bound", () => {
      const item = { label: "a" };
      const places = Array.from({ length: 12_000 }, (_, id) => ({ id, item }));
      const last = [{ label: "b" }];
      const { source } = createMockSource({
        route: { rows: places, items: places.map((row) => row.item), last },
      });

      createRoot((dispose) => {
        // An object that nobody has read is in the snapshot as the store has it.
        const { route } = snapshot(createStoreFromSource(source));

        // As many as there are rows, and ten thousand more.
        expect(route.rows.every((row) => row.item !== item)).toBe(true);
        expect(route.items.indexOf(item)).toBeGreaterThan(10_000);
        expect(route.items.at(-1)).toBe(item);
        // What stands in one place has its copy whatever came before it.
        expect(route.last[0]).not.toBe(last[0]);

        dispose();
      });
    });

    test("a long line of objects is copied down to a bound", () => {
      interface Link {
        depth: number;
        next: Link | undefined;
      }

      let line: Link | undefined;

      for (let depth = 1499; depth >= 0; depth--) {
        line = { depth, next: line };
      }

      const { source } = createMockSource({ route: { context: { line } } });

      createRoot((dispose) => {
        let held = snapshot(createStoreFromSource(source)).route.context.line;
        let given = line;

        while (held !== given) {
          held = held?.next;
          given = given?.next;
        }

        // The snapshot, the state and its context are above the line.
        expect(given?.depth).toBe(997);

        dispose();
      });
    });

    test("a write into a snapshot after its emission does not reach the store", () => {
      const params: Record<string, string> = { id: "1" };
      const { source, emit } = createMockSource<RouteSnapshotLike>({
        route: { name: "users", params },
        previousRoute: undefined,
      });

      createRoot((dispose) => {
        const store = createStoreFromSource(source);

        params.id = "2";

        expect(store.route?.params.id).toBe("1");

        emit({ route: { name: "users", params }, previousRoute: undefined });

        expect(store.route?.params.id).toBe("2");

        params.id = "3";

        expect(store.route?.params.id).toBe("2");

        dispose();
      });
    });
  });

  describe("Invariant 6: rows keep their identity", () => {
    interface ListSnapshot {
      items: { id?: string; label: string }[];
    }

    test("rows with an `id` keep it wherever they move", () => {
      const { source, emit } = createMockSource<ListSnapshot>({
        items: [
          { id: "1", label: "A" },
          { id: "2", label: "B" },
        ],
      });

      createRoot((dispose) => {
        const store = createStoreFromSource(source);
        const [first, second] = store.items;

        emit({
          items: [
            { id: "3", label: "C" },
            { id: "2", label: "B" },
            { id: "1", label: "A" },
          ],
        });

        expect(store.items[2]).toBe(first);
        expect(store.items[1]).toBe(second);

        dispose();
      });
    });

    test("rows without an `id` keep it at their index, each with its own data", () => {
      const { source, emit } = createMockSource<ListSnapshot>({
        items: [{ id: "1", label: "A" }, { label: "B" }, { label: "C" }],
      });

      createRoot((dispose) => {
        const store = createStoreFromSource(source);
        const [, second, third] = store.items;
        const items = [{ label: "D" }, { label: "E" }, { label: "F" }];

        emit({ items });

        expect(store.items).toStrictEqual(items);
        expect(store.items[1]).toBe(second);
        expect(store.items[2]).toBe(third);

        dispose();
      });
    });

    test("two rows with one `id` each show their own data", () => {
      const { source, emit } = createMockSource<ListSnapshot>({
        items: [
          { id: "2", label: "A" },
          { id: "1", label: "B" },
        ],
      });

      createRoot((dispose) => {
        const store = createStoreFromSource(source);
        const [, second] = store.items;
        const items = [
          { id: "1", label: "an article" },
          { id: "1", label: "a product" },
        ];

        emit({ items });

        expect(store.items).toStrictEqual(items);
        expect(store.items[0]).toBe(second);

        dispose();
      });
    });

    test("a change of one row leaves the others", () => {
      const initial: ListSnapshot = {
        items: [
          { id: "1", label: "A" },
          { id: "2", label: "B" },
        ],
      };
      const { source, emit } = createMockSource(initial);

      createRoot((dispose) => {
        const store = createStoreFromSource(source);

        const secondBefore = store.items[1];

        // Only the first item changes.
        emit({
          items: [
            { id: "1", label: "CHANGED" },
            { id: "2", label: "B" },
          ],
        });

        expect(store.items[1]).toBe(secondBefore);
        expect(store.items[0]?.label).toBe("CHANGED");

        dispose();
      });
    });
  });
});
