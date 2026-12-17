/**
 * Types for `tsdown.base.cjs-strict.mjs`, which `tsdown.base.ts` loads.
 */
import type { Rolldown } from "tsdown";

/**
 * Whether `code`, loaded by `require()`, runs as strict code. Throws the
 * SyntaxError of a body that does not compile on its own.
 */
export function isStrictCommonJs(code: string): boolean;

/**
 * A rollup or rolldown plugin that fails the build when a chunk of a CommonJS
 * output is not strict code.
 */
export function strictCommonJsPlugin(): Rolldown.Plugin;

/**
 * What goes wrong with the CommonJS files of the packages in `scope`: a line
 * for each file that is not strict code, and one when there is no such file.
 */
export function commonJsFailures(scope: string): {
  readonly checked: number;
  readonly failures: string[];
};
