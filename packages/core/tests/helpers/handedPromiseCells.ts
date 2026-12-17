import { describe, expect, it, vi } from "vitest";

import { RouterError } from "@real-router/core";
import { isExpectedRejection } from "@real-router/core/utils";

import type { LoggerConfig } from "@real-router/core/types";

/**
 * The battery of a place that hands the application a promise of the router
 * (class D′, #3195). A place names its call and its outcomes, and the cells are
 * this module's:
 *
 * - its outcomes hold a rejection core expects and one it does not;
 * - dropped, an outcome leaves its one line or nothing, and no unhandled
 *   rejection;
 * - awaited, it rejects with the outcome's rejection, which
 *   `isExpectedRejection` recognises exactly when the outcome names no line.
 *
 * The handed-promise census (#3200) requires a place outside core to be driven
 * through `handedPromiseCells`, and binds each call to the place it names.
 */

/** A rejection or a logged detail, as a cell prints it: a `RouterError` by its code. */
export function describeValue(value: unknown): string {
  if (value instanceof RouterError) {
    return value.code;
  }

  return value instanceof Error
    ? `${value.name}: ${value.message}`
    : String(value);
}

/** What a place's environment holds for the cells: the lines its router's logger wrote. */
export interface PolicyEnv {
  readonly lines: string[];
}

/** A router's `logger` option that writes each line to `lines`, as a cell prints it. */
export function linesLogger(lines: string[]): Partial<LoggerConfig> {
  return {
    level: "none",
    callbackIgnoresLevel: true,
    callback: (level, context, message, detail?: unknown) => {
      lines.push(
        detail === undefined
          ? `${level} [${context}] ${message}`
          : `${level} [${context}] ${message} — ${describeValue(detail)}`,
      );
    },
  };
}

/** What a dropped call leaves: the rejections left unhandled, and the lines written. */
export interface Left {
  readonly unhandled: readonly string[];
  readonly lines: readonly string[];
}

/**
 * Runs `act` and reports what is left 20 ms later: the rejections the platform
 * saw unhandled — vitest's listener is detached meanwhile, so one is a value
 * here rather than a failed run — and the lines the router's logger and the
 * console wrote. An outcome later than the window belongs to no cell.
 */
export async function leftBehind(
  env: PolicyEnv,
  act: () => void,
): Promise<Left> {
  const unhandled: string[] = [];
  const printed: string[] = [];
  const previous = process.listeners("unhandledRejection");
  const consoles = (["error", "warn"] as const).map((method) =>
    vi.spyOn(console, method).mockImplementation((...args: unknown[]) => {
      printed.push(
        `console.${method} ${args.map((arg) => describeValue(arg)).join(" ")}`,
      );
    }),
  );
  const onUnhandled = (reason: unknown): void => {
    unhandled.push(describeValue(reason));
  };

  process.removeAllListeners("unhandledRejection");
  process.on("unhandledRejection", onUnhandled);

  try {
    act();
    await new Promise((resolve) => setTimeout(resolve, 20));
  } finally {
    process.off("unhandledRejection", onUnhandled);

    for (const listener of previous) {
      process.on("unhandledRejection", listener);
    }

    for (const spy of consoles) {
      spy.mockRestore();
    }
  }

  return { unhandled, lines: [...env.lines, ...printed] };
}

/** What a cell expects of an outcome: its rejection, and the line of one core does not expect. */
export interface Expected {
  /** What the promise rejects with, as `describeValue` prints it. */
  readonly rejection: string;
  /** The one line a dropped promise leaves, named for a rejection core does not expect. */
  readonly line?: string | undefined;
}

/** What the policy lets a dropped promise leave: the outcome's line, or nothing. */
export const allowedLeft = (outcome: Expected): Left => ({
  unhandled: [],
  lines: outcome.line === undefined ? [] : [outcome.line],
});

/** How a promise settles: what it fulfils with, or its rejection and whether core expects it. */
export type Settled =
  | { readonly fulfilled: string }
  | { readonly rejected: string; readonly expected: boolean };

/** How `promise` settles, for a caller that awaits it. */
export const settledOf = (promise: Promise<unknown>): Promise<Settled> =>
  promise.then(
    (value): Settled => ({ fulfilled: describeValue(value) }),
    (error: unknown): Settled => ({
      rejected: describeValue(error),
      expected: isExpectedRejection(error),
    }),
  );

/** What the policy lets an awaited promise settle with: the outcome's rejection, expected exactly when no line is named. */
export const allowedSettled = (outcome: Expected): Settled => ({
  rejected: outcome.rejection,
  expected: outcome.line === undefined,
});

/** An outcome of a place's call, and how a cell reaches it. */
export interface PolicyOutcome<E extends PolicyEnv> extends Expected {
  readonly name: string;
  /** Builds the environment, the outcome arranged. */
  readonly arrange: () => E | Promise<E>;
  /** What runs right after the call, within the same task. */
  readonly after?: ((env: E) => void) | undefined;
}

/** A place, the call that hands its promise out, and the outcomes the cells drive it to. */
export interface PolicySpec<E extends PolicyEnv> {
  /** The census's group of the place. */
  readonly place: string;
  /** The place's call, its promise handed back as it is. */
  readonly call: (env: E) => Promise<unknown>;
  readonly outcomes: readonly PolicyOutcome<E>[];
}

/**
 * The place's call on `env`, and what `outcome` runs right after it: the one
 * path of both cells, so a dropped call and an awaited one reach the same
 * outcome.
 */
function callOf<E extends PolicyEnv>(
  spec: PolicySpec<E>,
  outcome: PolicyOutcome<E>,
  env: E,
): Promise<unknown> {
  const promise = spec.call(env);

  outcome.after?.(env);

  return promise;
}

/** What a dropped call of the place leaves for `outcome`. */
async function droppedLeft<E extends PolicyEnv>(
  spec: PolicySpec<E>,
  outcome: PolicyOutcome<E>,
): Promise<Left> {
  const env = await outcome.arrange();

  env.lines.length = 0;

  return leftBehind(env, () => {
    void callOf(spec, outcome, env);
  });
}

/** How the place's call settles for `outcome` when the caller awaits it. */
async function awaitedSettled<E extends PolicyEnv>(
  spec: PolicySpec<E>,
  outcome: PolicyOutcome<E>,
): Promise<Settled> {
  const env = await outcome.arrange();

  return settledOf(callOf(spec, outcome, env));
}

/** A cell of the battery: its title, and what it runs. */
export interface PolicyCell {
  readonly title: string;
  readonly run: () => Promise<void>;
}

/** The cells `handedPromiseCells` registers for `spec`, in order. */
export function policyCells<E extends PolicyEnv>(
  spec: PolicySpec<E>,
): PolicyCell[] {
  return [
    {
      title: "its outcomes hold a rejection core expects and one it does not",
      run: async () => {
        expect({
          expected: spec.outcomes.some((outcome) => outcome.line === undefined),
          unexpected: spec.outcomes.some(
            (outcome) => outcome.line !== undefined,
          ),
        }).toStrictEqual({ expected: true, unexpected: true });
      },
    },
    ...spec.outcomes.flatMap((outcome): PolicyCell[] => [
      {
        title: `${outcome.name} — dropped, it leaves its line or nothing, and no unhandled rejection`,
        run: async () => {
          await expect(droppedLeft(spec, outcome)).resolves.toStrictEqual(
            allowedLeft(outcome),
          );
        },
      },
      {
        title: `${outcome.name} — awaited, it rejects, and core expects the rejection exactly when no line is named`,
        run: async () => {
          await expect(awaitedSettled(spec, outcome)).resolves.toStrictEqual(
            allowedSettled(outcome),
          );
        },
      },
    ]),
    {
      title:
        "CONTROL — the window sees a rejection nobody handles and a console line written in it",
      run: async () => {
        await expect(
          leftBehind({ lines: [] }, () => {
            void Promise.reject(new Error("dropped"));
            console.error("a console line");
          }),
        ).resolves.toStrictEqual({
          unhandled: ["Error: dropped"],
          lines: ["console.error a console line"],
        });
      },
    },
  ];
}

/** Registers the cells of `spec`'s place. */
export function handedPromiseCells<E extends PolicyEnv>(
  spec: PolicySpec<E>,
): void {
  describe(`${spec.place} keeps the policy of a promise the router hands out (#3195)`, () => {
    it.each(policyCells(spec))("$title", async ({ run }) => {
      await expect(run()).resolves.toBeUndefined();
    });
  });
}
