// @vitest-environment jsdom
// packages/vue/tests/property/vLink.stack.properties.ts

/**
 * Stateful property-based tests for the stack of mounted providers
 * (`src/directives/vLink.ts`).
 *
 * ⚑ **The invariants are NOT restated here.** `packages/vue/INVARIANTS.md`
 * owns them under the directive's own section, and a second copy beside the
 * cells goes stale on its own schedule while reading as authority. What this
 * file adds is the INSTRUMENT.
 *
 * The model is a plain array of entries, and the commands drive arbitrary
 * push/release interleavings against it. A release that looked for its router
 * instead of its own entry keeps the functional suite green: it takes two entries
 * of one router to tell the two apart.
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

function makeFakeRouter(id: number): Router {
  return { id } as unknown as Router;
}

// =============================================================================
// Model
// =============================================================================

interface Entry {
  readonly router: Router;
  readonly release: () => void;
}

interface StackModel {
  /** Model mirror of the module-level stack, the last push at the end. */
  entries: Entry[];
  /** Monotonic id counter for new fake routers. */
  nextId: number;
}

function expectSameTop({ entries }: Readonly<StackModel>): void {
  const top = entries.at(-1);

  if (top) {
    expect(getDirectiveRouter()).toBe(top.router);
  } else {
    expect(() => getDirectiveRouter()).toThrow();
  }
}

// =============================================================================
// Commands
// =============================================================================

class PushCommand implements fc.Command<StackModel, unknown> {
  // One router can stand in two providers, as in two apps of one page.
  constructor(readonly again: boolean) {}

  check = () => true;

  run(m: StackModel): void {
    const router =
      (this.again ? m.entries[0]?.router : undefined) ??
      makeFakeRouter(m.nextId++);

    m.entries.push({
      router,
      release: pushDirectiveRouter(router),
    });
    expectSameTop(m);
  }

  toString(): string {
    return this.again ? "PushAgain()" : "Push()";
  }
}

class ReleaseCommand implements fc.Command<StackModel, unknown> {
  // Clamped to the entries there are when the command runs.
  constructor(readonly indexHint: number) {}

  check(m: Readonly<StackModel>): boolean {
    return m.entries.length > 0;
  }

  run(m: StackModel): void {
    const [{ release }] = m.entries.splice(
      this.indexHint % m.entries.length,
      1,
    );

    // Twice: Vue runs the cleanups of an app on every `app.unmount()`.
    release();
    expectSameTop(m);
    release();
    expectSameTop(m);
  }

  toString(): string {
    return `Release(${this.indexHint})`;
  }
}

// =============================================================================
// Test
// =============================================================================

const arbCommand = fc.oneof(
  // Weight push higher so sequences naturally grow before releasing.
  { weight: 4, arbitrary: fc.constant(new PushCommand(false)) },
  { weight: 2, arbitrary: fc.constant(new PushCommand(true)) },
  {
    weight: 4,
    arbitrary: fc.nat({ max: 16 }).map((index) => new ReleaseCommand(index)),
  },
);

describe("vLink provider stack — Stateful Property Tests", () => {
  // `size: "+1"` lets fast-check grow the sequence.
  test.prop([fc.commands([arbCommand], { size: "+1" })], {
    numRuns: NUM_RUNS.thorough,
  })("any push/release interleaving leaves the last entry on top", (cmds) => {
    const model: StackModel = { entries: [], nextId: 0 };

    // The stack is module state: a run releases what it still holds, so the
    // next one starts on an empty stack.
    try {
      fc.modelRun(() => ({ model, real: undefined }), cmds);
    } finally {
      for (const { release } of model.entries) {
        release();
      }
    }
  });
});
