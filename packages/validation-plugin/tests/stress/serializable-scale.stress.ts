import { describe, expect, it } from "vitest";

import { isParams } from "../../src/type-guards";
import { withinDeadline } from "./deadline";

/**
 * Robustness / DoS-resistance guards for the recursive-tree validator `isParams`.
 *
 * `isParams` runs at the validation boundary on UNTRUSTED input: user-supplied
 * params to `navigate` / `makeState` (validation-plugin calls `isParams`
 * directly). So it must stay well-behaved on inputs no realistic app produces but
 * an attacker can: chains thousands of levels deep, diamonds whose unfolding is
 * exponential. (The `isStateStrict` history.state path in the browser/hash
 * plugins carries the same guard as a lockstep twin in shared/browser-env; its
 * stack-safety is sentinelled in browser-plugin's stress suite.)
 *
 * Coverage and small-input property tests never reach these sizes. The guard is
 * pure and stateless (the per-call `WeakSet` is GC'd, there is no module-level
 * state), so there is NO heap-leak surface here — these are verdict + bounded-time
 * guards, not heap snapshots.
 */

// Build a chain { child: { child: ... leaf } } `depth` levels deep.
const deepObjectChain = (depth: number, leaf: unknown): unknown => {
  let node: unknown = leaf;

  for (let i = 0; i < depth; i++) {
    node = { child: node };
  }

  return node;
};

describe("S1: deep nesting validates without overflowing the call stack (#901)", () => {
  // A recursive validator overflows the native call stack long before this depth;
  // the iterative one walks a heap-allocated stack, so it scales to any depth.
  // `isParams` turns the overflow's `RangeError` into `false`, so each test asks
  // for a `true` at this depth — the back-edge test from the chain without it.
  const DEPTH = 500_000;

  it("accepts a 500k-deep valid object chain (returns true, no RangeError)", () => {
    expect(isParams(deepObjectChain(DEPTH, { leaf: 1 }))).toBe(true);
  });

  it("rejects a 500k-deep object chain with a back-edge to the root as circular (returns false, no RangeError)", () => {
    const root: Record<string, unknown> = {};
    let current = root;

    for (let i = 0; i < DEPTH; i++) {
      const next: Record<string, unknown> = {};

      current.child = next;
      current = next;
    }

    // Control: the chain alone is accepted, so the `false` below is the cycle's.
    expect(isParams(root)).toBe(true);

    current.back = root;

    expect(isParams(root)).toBe(false);
  });
});

describe("S3: a deep diamond chain validates in linear time, not exponential (#786)", () => {
  it("validates a 1k-level shared-reference chain via the done-set, no exponential blow-up", () => {
    // The discriminating case for on-path cycle detection: each level references the
    // next TWICE (a diamond). On-path semantics without a `done` (black) set would
    // re-walk every shared subtree on each re-entry — O(2^depth) — so the walk never
    // returns. The `done` set marks each subtree validated once, keeping the walk
    // linear (O(depth)); 1000 levels is ~2^1000 unfolded paths but only 1001 nodes.
    // (The ever-visited regression returns `false` here — a diamond is not a cycle —
    // which the functional/property suites already guard; this guards the *time*.
    // The deadline interrupts a walk that never returns, and keeps the margin over
    // the healthy walk that the root `CLAUDE.md` asks of a timing assertion.)
    let node: Record<string, unknown> = { leaf: 1 };

    for (let i = 0; i < 1000; i++) {
      node = { a: node, b: node };
    }

    expect(withinDeadline(() => isParams(node), 800)).toBe(true);
  });
});
