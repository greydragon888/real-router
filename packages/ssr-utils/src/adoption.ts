import type { PluginApi } from "@real-router/core/api";
import type {
  Params,
  SearchParams,
  SerializedRouterState,
} from "@real-router/core/types";

const objectEntries = Object.entries;
const objectFromEntries = Object.fromEntries;

/** A state's three parts that decide the URL it prints. */
interface Printable {
  readonly name: string;
  readonly params: Params;
  readonly search?: SearchParams | undefined;
}

/** The path `state` prints, or `undefined` when it cannot be printed. */
function printOf(api: PluginApi, state: Printable): string | undefined {
  try {
    return api.buildPathResolved(state.name, state.params, state.search);
  } catch {
    return undefined;
  }
}

/**
 * `fromPath` with each key of `fromPayload` it lacks taken from the payload.
 * A key the path gives keeps the path's value, a codec's decoded type
 * included. A key it gives as `undefined` — what a route's `decodeParams`
 * writes for a key the URL does not carry — is one it lacks.
 */
function completeFrom<T extends Params>(fromPath: T, fromPayload: unknown): T {
  if (typeof fromPayload !== "object" || fromPayload === null) {
    return fromPath;
  }

  const given = objectFromEntries(
    objectEntries(fromPath).filter(([, value]) => value !== undefined),
  );

  return { ...fromPayload, ...given } as T;
}

/**
 * Makes the start at the payload's path commit the payload's own state
 * (#3234). A state of the payload's route that prints the path the payload's
 * state prints is completed from the payload: each key of `params` or `search`
 * the payload holds and that state lacks takes the payload's value, so a key a
 * route's `encodeParams` leaves out of the URL survives. A payload whose state
 * prints another path than its own `path` matches describes another state, and
 * none of it is adopted (#2060); nor is one that cannot be printed.
 *
 * Returns what removes the interceptor.
 */
export function adoptPayloadState(
  api: PluginApi,
  payload: SerializedRouterState,
): () => void {
  const served = printOf(api, payload);

  if (served === undefined) {
    return () => {
      /* a payload that prints no path names no state to adopt */
    };
  }

  return api.addInterceptor("forwardState", (next, name, params, search) => {
    const answer = next(name, params, search);

    return answer.name === payload.name && printOf(api, answer) === served
      ? {
          ...answer,
          params: completeFrom(answer.params, payload.params),
          search: completeFrom(answer.search, payload.search),
        }
      : answer;
  });
}
