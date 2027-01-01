// packages/core/src/namespaces/RoutesNamespace/forwardChain.ts

import { mergeDefined } from "../../helpers";
import { raiser } from "../../RouterError";

import type { Params, SearchParams } from "../../types";

/** One binding per door this module refuses behind (#2487). */
const atRouter = raiser("router");

/** Captured at module load; `guards.ts` states what that buys and its limit. */
const hasOwn = Object.hasOwn;

/** How many routes a static chain may name, its source among them. */
const MAX_DEPTH = 100;

/**
 * The route a static `forwardTo` chain ends at: `startRoute` itself when it does
 * not forward. Refuses a circle and a chain that is too long.
 */
export function resolveForwardChain(
  startRoute: string,
  forwardMap: Readonly<Record<string, string>>,
): string {
  const visited = new Set<string>();
  const chain = [startRoute];
  let current = startRoute;

  while (hasOwn(forwardMap, current)) {
    const next = forwardMap[current];

    if (visited.has(next)) {
      const cycle = [...chain.slice(chain.indexOf(next)), next];

      throw atRouter.plain`Circular forwardTo: ${cycle.join(" → ")}`;
    }

    visited.add(current);
    chain.push(next);
    current = next;

    if (chain.length > MAX_DEPTH) {
      throw atRouter.plain`forwardTo chain exceeds maximum depth (${MAX_DEPTH}): ${chain.join(" → ")}`;
    }
  }

  return current;
}

/**
 * Every route on a static chain that FORWARDS, in walk order. The end is left
 * out: its own defaults belong to the state builder (#1549).
 *
 * ⚠ Over a map {@link resolveForwardChain} has proven acyclic, as each door does
 * before it asks — so the walk terminates.
 */
export function collectStaticChain(
  forwardMap: Readonly<Record<string, string>>,
  name: string,
): string[] {
  const chain: string[] = [];
  let current = name;

  while (hasOwn(forwardMap, current)) {
    chain.push(current);
    current = forwardMap[current];
  }

  return chain;
}

/** Whether the static chain of `source` meets `name`, on the way or at its end. */
export function isOnStaticChain(
  forwardMap: Readonly<Record<string, string>>,
  source: string,
  name: string,
): boolean {
  return collectStaticChain(forwardMap, source).some(
    (route) => route === name || forwardMap[route] === name,
  );
}

/**
 * One slot of the defaults of every route on a chain, as one bag. Folding in
 * walk order makes an EARLIER route win over a later one (#1566), and
 * `undefined` is absence on both sides (#1550 / #1551).
 */
export function foldChainDefaults<Bag extends Params | SearchParams>(
  chain: readonly string[],
  slot: Readonly<Record<string, Bag | undefined>>,
): Bag | undefined {
  let folded: Bag | undefined;

  for (const name of chain) {
    folded = mergeDefined<Bag>(slot[name], folded);
  }

  return folded;
}
