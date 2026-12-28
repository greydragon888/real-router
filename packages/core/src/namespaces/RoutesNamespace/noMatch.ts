// packages/core/src/namespaces/RoutesNamespace/noMatch.ts

import { perBuild } from "../../perBuild";
import { raiser } from "../../RouterError";

const atRouter = raiser("router");

/** The answers {@link noMatch} handed out, by identity. */
const answers = perBuild("noMatches", new WeakSet<object>());

/**
 * A codec's answer that the URL is not its route's: `throw noMatch()` from
 * `decodeParams`. A catch-all route takes the URL, as it takes one no other
 * route matches; without one, the URL matches no route.
 *
 * ```ts
 * decodeParams: ({ params, search }) => {
 *   if (!isDate(params.day)) {
 *     throw noMatch();
 *   }
 *
 *   return { params, search };
 * }
 * ```
 *
 * ⚠ Any other throw refuses the URL, and so does an answer another version of
 * core made.
 */
export function noMatch(): Error {
  const answer = atRouter.plain`noMatch() is an answer for a route's decodeParams to throw: the URL is not the route's. It surfaces as an error when something else throws it, or when another version of @real-router/core made it.`;

  answers.add(answer);

  return answer;
}

/** Whether `thrown` is an answer {@link noMatch} of this build made. */
export function isNoMatch(thrown: unknown): boolean {
  return answers.has(thrown as object);
}
