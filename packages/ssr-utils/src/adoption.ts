import type { PluginApi } from "@real-router/core/api";
import type {
  Params,
  SearchParams,
  SerializedRouterState,
} from "@real-router/core/types";

const LOGGER_CONTEXT = "ssr-utils";

const objectEntries = Object.entries;
const objectFromEntries = Object.fromEntries;

/** A state's three parts that decide the URL it prints. */
interface Printable {
  readonly name: string;
  readonly params: Params;
  readonly search?: SearchParams | undefined;
}

/**
 * The path `state` prints, or `undefined` when it cannot be printed. The door
 * that resolved the state prints it next, so the throw is that door's to
 * report.
 */
function printOf(api: PluginApi, state: Printable): string | undefined {
  try {
    return api.buildPathResolved(state.name, state.params, state.search);
  } catch {
    return undefined;
  }
}

/**
 * The path the payload's state prints. A state that cannot be printed is
 * reported with what stopped it, and answers `undefined`.
 */
function servedPathOf(
  api: PluginApi,
  payload: SerializedRouterState,
): string | undefined {
  try {
    return api.buildPathResolved(payload.name, payload.params, payload.search);
  } catch (error) {
    // A bare `{ path }` names no state, nor does a payload that is not an
    // object.
    const name = (payload as { name?: unknown } | null)?.name;

    if (typeof name === "string") {
      api.logger.warn(
        LOGGER_CONTEXT,
        `The server's state of route "${name}" cannot be printed, so its params and search are read from the URL alone.`,
        error,
      );
    }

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
 * none of it is adopted (#2060); nor is one that cannot be printed, which is
 * reported.
 *
 * Returns what removes the interceptor.
 */
export function adoptPayloadState(
  api: PluginApi,
  payload: SerializedRouterState,
): () => void {
  const served = servedPathOf(api, payload);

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
