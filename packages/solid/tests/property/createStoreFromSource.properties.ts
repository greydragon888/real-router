// packages/solid/tests/property/createStoreFromSource.properties.ts

/**
 * Property-based tests for `createStoreFromSource` — the Solid-specific bridge
 * from `RouterSource<T>` to a `createStore` + `reconcile` snapshot.
 *
 * Invariants:
 *
 * - **Initial state mirrors getSnapshot()** — the values match field by field
 *   at creation time.
 * - **Reconcile preserves identity for unchanged paths** — the main reason to
 *   pick a store over a signal. After re-emitting a snapshot in which one
 *   sub-object is shallow-equal but a freshly-allocated reference, that
 *   nested reference must NOT change. This is the granular-reactivity
 *   guarantee — readers of an unchanged path don't see a new reference and
 *   don't re-run.
 * - **Changes are visible per-property** — emitting a snapshot with a single
 *   field change propagates the new value into the store at that path.
 * - **Cleanup unsubscribes** — after the owner disposes, source emits no
 *   longer affect the store.
 * - **The store holds copies** — no emission writes into a snapshot, after each
 *   one the store shows the snapshot that it carried, and a Solid store in a
 *   snapshot stays live (#3170).
 */

import { fc, test } from "@fast-check/vitest";
import { createRoot } from "solid-js";
import { unwrap } from "solid-js/store";
import { describe, expect } from "vitest";

import { createStoreFromSource } from "../../src/createStoreFromSource";
import {
  arbSnapshot,
  arbStates,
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

  describe("Invariant 2: reconcile preserves identity for unchanged paths", () => {
    // Key correctness property of createStore + reconcile (granular reactivity).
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

          // Re-emit a structurally-identical snapshot with a freshly-allocated
          // route object — without reconcile's identity-preserving traversal,
          // the store would publish the new reference.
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

  describe("Invariant 5: runtime null/non-object snapshot (§5.8 defensive — actual behaviour pin)", () => {
    // The signature `<T extends object>` defends at compile time, but a
    // raw `as unknown as object` cast can sneak `null` or a primitive in
    // at runtime. Empirically Solid is more tolerant than the audit
    // predicted:
    //   - `{ ...null }` → `{}` (ES2018 spread is null-safe)
    //   - `{ ...42 }` → `{}` (primitive spread → empty)
    //   - `reconcile(null)` / `reconcile(42)` → silently no-op on the
    //     already-empty store; no TypeError surfaces.
    //
    // Net result: misuse via cast quietly produces an empty store object.
    // This is the EXACT behaviour pinned here — locking it means a future
    // defensive guard (§5.11 top-5 №1) that adds an explicit `throw new
    // Error("createStoreFromSource: snapshot must be a non-null object")`
    // surfaces as a test diff with intent, rather than silently changing
    // the runtime answer.
    test("snapshot=null at construction → empty store, no throw", () => {
      const source = {
        subscribe: () => () => {},
        getSnapshot: () => null as unknown as Record<string, unknown>,
        destroy: () => {},
      };

      let store: Record<string, unknown> | undefined;

      expect(() => {
        createRoot((dispose) => {
          store = createStoreFromSource(source);
          dispose();
        });
      }).not.toThrow();

      expect(store).toBeDefined();
      expect(Object.keys(store!)).toHaveLength(0);
    });

    test("snapshot=primitive (number) at construction → empty store, no throw", () => {
      const source = {
        subscribe: () => () => {},
        getSnapshot: () => 42 as unknown as Record<string, unknown>,
        destroy: () => {},
      };

      let store: Record<string, unknown> | undefined;

      expect(() => {
        createRoot((dispose) => {
          store = createStoreFromSource(source);
          dispose();
        });
      }).not.toThrow();

      expect(store).toBeDefined();
      expect(Object.keys(store!)).toHaveLength(0);
    });
  });

  describe("Invariant 6: same-snapshot-ref emit skips reconcile (audit-2026-05-17 §6 P3 #3.10)", () => {
    // The `lastSnapshot` reference check in createStoreFromSource.ts
    // short-circuits when the listener is called with the snapshot the store
    // already took — a store mounted while its source is notifying is called
    // with the snapshot it was built from. A regression that always calls
    // reconcile would walk a snapshot that writes nothing.
    //
    // We probe the skip indirectly: the store's `state.route` proxy
    // maintains *its own* identity stability across same-ref emits (the
    // proxy wraps the underlying snapshot object). After N same-ref
    // emits, `store.route` must remain ref-equal to its FIRST observed
    // value — the proxy is not recreated. A regression that ran
    // reconcile on every same-ref emit would still preserve the proxy
    // identity (reconcile is a no-op on structurally-equal trees), so
    // we additionally pin "no exception thrown" + "store still readable"
    // as the safety contract.
    test.prop([arbSnapshot], { numRuns: NUM_RUNS.standard })(
      "re-emitting the SAME snapshot ref keeps store.route proxy ref equal",
      (initial) => {
        fc.pre(initial.route !== undefined);

        const { source, emit } = createMockSource(initial);

        createRoot((dispose) => {
          const store = createStoreFromSource(source);

          // Read the proxy identity AFTER the bridge has stabilised
          // (the initial spread).
          const proxyBefore = store.route;

          // Emit WITHOUT changing the snapshot value — `current` in the
          // mock stays the same `initial` reference, so `getSnapshot()`
          // returns the identical object.
          expect(() => {
            emit(initial);
            emit(initial);
            emit(initial);
          }).not.toThrow();

          const proxyAfter = store.route;

          // Proxy identity preserved across same-ref emits.
          expect(proxyAfter).toBe(proxyBefore);

          dispose();
        });
      },
    );

    // A second probe: under the same-ref skip, `source.getSnapshot()` is
    // called once per emit notification, but `reconcile` (the expensive
    // path) is bypassed. We can't directly count reconcile calls without
    // monkey-patching solid/store, but we CAN observe the structural
    // effect — `store.route` deeply equals the original after N
    // same-ref emits. (Without the skip, reconcile would still produce
    // a deeply-equal result, so this is a defensive sibling probe rather
    // than a direct skip detector; the first test above is the real
    // ref-equality lock.)
    test("N same-ref emits leave store structurally equal to initial", () => {
      const initial: RouteSnapshotLike = {
        route: { name: "home", params: { id: "1" } },
        previousRoute: undefined,
      };
      const { source, emit } = createMockSource(initial);

      createRoot((dispose) => {
        const store = createStoreFromSource(source);

        for (let i = 0; i < 5; i++) {
          emit(initial);
        }

        expect(store.route).toStrictEqual(initial.route);
        expect(store.previousRoute).toStrictEqual(initial.previousRoute);

        dispose();
      });
    });
  });

  describe("Invariant 7: the store holds copies (#3170)", () => {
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

    test.prop([arbStates], { numRuns: NUM_RUNS.thorough })(
      "a write into a published Solid store shows at once",
      (drawn) => {
        const { states, writes } = commitStates(drawn);

        emitStates(states, (store, i) => {
          for (const [index, write] of writes.entries()) {
            write(i * 100 + index);
          }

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
        const { route } = unwrap(createStoreFromSource(source));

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
        let held = unwrap(createStoreFromSource(source)).route.context.line;
        let given = line;

        while (held !== given) {
          held = held?.next;
          given = given?.next;
        }

        expect(given?.depth).toBe(1000);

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

  describe("Invariant 8: array element identity preserved by reconcile (Sprint B.4 — audit-6 Stage-2 #15)", () => {
    // Solid's `reconcile` algorithm preserves unchanged-element
    // identity inside arrays — a new-array with structurally-equal
    // elements has its inner items kept by reference. This is the
    // granular-reactivity guarantee for list consumers. A regression
    // that replaced reconcile with `setStore(newSnapshot)` would
    // break it silently.
    interface ListSnapshot {
      items: { id: string; label: string }[];
    }

    test("array reconcile — elements with same structural shape keep ref via store proxy semantics", () => {
      const item1 = { id: "1", label: "A" };
      const item2 = { id: "2", label: "B" };
      const initial: ListSnapshot = { items: [item1, item2] };

      const { source, emit } = createMockSource(initial);

      createRoot((dispose) => {
        const store = createStoreFromSource(source);

        // Capture proxy refs into the items array.
        const firstBefore = store.items[0];
        const secondBefore = store.items[1];

        // Emit a new snapshot with freshly-allocated items that are
        // structurally equal to the originals.
        emit({
          items: [
            { id: "1", label: "A" },
            { id: "2", label: "B" },
          ],
        });

        const firstAfter = store.items[0];
        const secondAfter = store.items[1];

        // reconcile preserves identity for structurally-equal elements
        // — the store proxy returns the same wrapper for unchanged
        // path positions.
        expect(firstAfter).toBe(firstBefore);
        expect(secondAfter).toBe(secondBefore);

        dispose();
      });
    });

    test("array reconcile — changing one element does NOT reset others", () => {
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

        // Second item proxy is preserved (granular reactivity).
        expect(store.items[1]).toBe(secondBefore);
        // First item's value reflects the new label.
        expect(store.items[0]?.label).toBe("CHANGED");

        dispose();
      });
    });
  });
});
