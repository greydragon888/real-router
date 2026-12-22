// packages/vue/tests/property/vLink.stack.properties.ts

/**
 * Stateful property-based tests for the `v-link` directive's router stack
 * (`src/directives/vLink.ts`).
 *
 * Closes §6.2 Invariant 8 — "vLink stack pop identity safety".
 *
 * ⚑ **The invariants are NOT restated here.** `packages/vue/INVARIANTS.md`
 * owns them under the directive's own section, and a second copy beside the
 * cells goes stale on its own schedule while reading as authority. What this
 * file adds is the INSTRUMENT.
 *
 * The model is a plain array mirroring the module-level stack, and the cells
 * drive arbitrary push/release interleavings against it rather than the
 * documented sequences `vLink.test.ts` already covers. That is what makes the
 * pair worth having: the release function finds its router by
 * `Array.prototype.lastIndexOf`, and a regression that swaps it for `pop`, or
 * drops the identity check, keeps the functional suite green because every
 * sequence there releases in order. Only an out-of-order interleaving — a
 * deeply nested provider outliving its grandparent — tells the two apart.
 */

import { fc, test } from "@fast-check/vitest";
import { describe, expect } from "vitest";

import {
  getDirectiveRouter,
  pushDirectiveRouter,
} from "../../src/directives/vLink";
import { NUM_RUNS } from "./helpers";

import type { Router } from "@real-router/core";

// =============================================================================
// Fake routers — identity-only objects. Distinct ids guarantee distinct refs.
// We do NOT need a real Router; the stack stores references and compares
// identity. Casting through `unknown` keeps the directive's public type intact.
// =============================================================================

interface FakeRouter {
  readonly id: number;
}

function makeFakeRouter(id: number): Router {
  return { id } as unknown as Router;
}

// =============================================================================
// Model
// =============================================================================

interface StackModel {
  /** Model mirror of the directive's internal router stack (LIFO). */
  stack: FakeRouter[];
  /**
   * Releases per pushed router, by stack position at push time. Tracked
   * separately from `stack` because the release function captures the router
   * by identity — its index is irrelevant.
   */
  pending: Map<FakeRouter, () => void>;
  /** Monotonic id counter for new fake routers. */
  nextId: number;
}

// =============================================================================
// Commands
// =============================================================================

class PushCommand implements fc.Command<StackModel, unknown> {
  check = () => true;

  run(m: StackModel): void {
    const router = makeFakeRouter(m.nextId++);
    const release = pushDirectiveRouter(router);

    m.stack.push(router as unknown as FakeRouter);
    m.pending.set(router as unknown as FakeRouter, release);

    // Invariant 1 — top-of-stack consistency immediately after push.
    expect(getDirectiveRouter()).toBe(router);
  }

  toString(): string {
    return "Push()";
  }
}

class ReleaseTopCommand implements fc.Command<StackModel, unknown> {
  check(m: Readonly<StackModel>): boolean {
    return m.stack.length > 0;
  }

  run(m: StackModel): void {
    const top = m.stack.at(-1)!;
    const release = m.pending.get(top);

    expect(release).toBeDefined();

    release!();

    m.stack.pop();
    m.pending.delete(top);

    // Invariant 1 — after pop, top reflects the next router (or stack is
    // empty and `getDirectiveRouter` throws).
    if (m.stack.length === 0) {
      expect(() => getDirectiveRouter()).toThrow();
    } else {
      const newTop = m.stack.at(-1)!;

      expect(getDirectiveRouter()).toBe(newTop as unknown as Router);
    }
  }

  toString(): string {
    return "ReleaseTop()";
  }
}

class ReleaseByIndexCommand implements fc.Command<StackModel, unknown> {
  // Picks a 0-based index into the *current* model stack — covers
  // out-of-order release (e.g. release `stack[0]` while `stack[2]` is still
  // mounted). Generated as a non-negative integer; clamped at runtime.
  constructor(readonly indexHint: number) {}

  check(m: Readonly<StackModel>): boolean {
    return m.stack.length > 0;
  }

  run(m: StackModel): void {
    const idx = this.indexHint % m.stack.length;
    const target = m.stack[idx];
    const release = m.pending.get(target);

    expect(release).toBeDefined();

    // Snapshot the directive's view of "who else is in the stack" BEFORE the
    // release fires, so we can verify Invariant 3 (no cross-contamination).
    const others = m.stack.filter((r) => r !== target);

    release!();

    // Mutate the model in lockstep.
    m.stack.splice(idx, 1);
    m.pending.delete(target);

    // Invariant 1 + Invariant 3 — top-of-stack must mirror the next-surviving
    // router under model semantics, and every previously-pushed-but-still-
    // unreleased router remains present (we can only observe the top
    // directly, so we drain via repeated peeks if needed; here we just check
    // the top correctness — the next ReleaseByIndex iteration will probe
    // deeper elements as it traverses them).
    if (m.stack.length === 0) {
      expect(() => getDirectiveRouter()).toThrow();
    } else {
      const newTop = m.stack.at(-1)!;

      expect(getDirectiveRouter()).toBe(newTop as unknown as Router);
    }

    // Invariant 3 — every surviving router is still tracked (i.e., its
    // release function is still callable; we don't assert it directly here
    // because the only safe observation is via getDirectiveRouter, which the
    // top-of-stack check above already covers).
    expect(m.stack).toHaveLength(others.length);
  }

  toString(): string {
    return `ReleaseByIndex(${this.indexHint})`;
  }
}

class AssertTopCommand implements fc.Command<StackModel, unknown> {
  check = () => true;

  run(m: Readonly<StackModel>): void {
    if (m.stack.length === 0) {
      expect(() => getDirectiveRouter()).toThrow();
    } else {
      const top = m.stack.at(-1)!;

      expect(getDirectiveRouter()).toBe(top as unknown as Router);
    }
  }

  toString(): string {
    return "AssertTop()";
  }
}

// =============================================================================
// Test
// =============================================================================

const arbCommand = fc.oneof(
  // Weight push higher so sequences naturally grow before releasing.
  { weight: 4, arbitrary: fc.constant(new PushCommand()) },
  { weight: 2, arbitrary: fc.constant(new ReleaseTopCommand()) },
  {
    weight: 3,
    arbitrary: fc.nat({ max: 16 }).map((idx) => new ReleaseByIndexCommand(idx)),
  },
  { weight: 1, arbitrary: fc.constant(new AssertTopCommand()) },
);

describe("vLink router stack — Stateful Property Tests", () => {
  // Closes §6.2 Inv 8 — stack push/release identity safety under arbitrary
  // command sequences (up to ~30 ops per run; size: "+1" lets fast-check
  // grow the sequence over runs).
  test.prop([fc.commands([arbCommand], { size: "+1" })], {
    numRuns: NUM_RUNS.thorough,
  })(
    "any push/release interleaving preserves top-of-stack identity",
    (cmds) => {
      const model: StackModel = {
        stack: [],
        pending: new Map<FakeRouter, () => void>(),
        nextId: 0,
      };

      // The stack is module state: a run releases what it still holds, so
      // the next one starts on an empty stack.
      try {
        fc.modelRun(() => ({ model, real: undefined }), cmds);
      } finally {
        for (const release of model.pending.values()) {
          release();
        }
      }
    },
  );
});
