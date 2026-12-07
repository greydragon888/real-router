// packages/core/src/namespaces/OptionsNamespace/helpers.ts

import { raiser } from "../../RouterError";
import { adoptThenable, ignoreRejection } from "../../utils/thenable";

import type {
  DefaultDependencies,
  Options,
  Params,
  SearchParams,
} from "../../types";

const atNavigateToDefault = raiser("router", "navigateToDefault");

/**
 * Resolves an option that can be a value or a callback: a callback is called
 * with `getDependency` and its answer returned, any other value as it is.
 *
 * A callback's answer that is a thenable is refused (#3111). The promise is
 * consumed and its reason dropped, and the refusal leaves `navigateToDefault()`
 * as the callback's own throw would, before the options after it resolve.
 */
export function resolveOption<D extends DefaultDependencies>(
  options: Options<D>,
  option: "defaultRoute",
  getDependency: (name: string) => unknown,
): string;

export function resolveOption<D extends DefaultDependencies>(
  options: Options<D>,
  option: "defaultParams",
  getDependency: (name: string) => unknown,
): Params;

export function resolveOption<D extends DefaultDependencies>(
  options: Options<D>,
  option: "defaultSearch",
  getDependency: (name: string) => unknown,
): SearchParams;

export function resolveOption<D extends DefaultDependencies>(
  options: Options<D>,
  option: "defaultRoute" | "defaultParams" | "defaultSearch",
  getDependency: (name: string) => unknown,
): string | Params | SearchParams {
  const value = options[option];

  if (typeof value !== "function") {
    return value;
  }

  // Runtime getDependency is (name: string) => unknown, but DefaultRouteCallback<object>
  // expects <K extends keyof object>(name: K) => object[K] where keyof object = never.
  // Cast needed to bridge generic constraint mismatch.
  const answer = value(getDependency as never);
  const pending = adoptThenable(answer);

  if (pending !== undefined) {
    pending.catch(ignoreRejection);

    throw atNavigateToDefault.type`Async option callbacks are not supported: ${option} returned a thenable. An option callback returns its value synchronously.`;
  }

  return answer;
}
