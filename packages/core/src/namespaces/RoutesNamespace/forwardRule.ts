// packages/core/src/namespaces/RoutesNamespace/forwardRule.ts

import { findMisChanneledKey, misChanneledKeyMessage } from "../../channels";
import { raiser } from "../../RouterError";
import { copyFields, emptyRecord } from "../../utils/ingest";
import {
  collectStaticChain,
  foldChainDefaults,
  resolveForwardChain,
} from "./forwardChain";
import { clearConfigEntries, queryParamsReader } from "./helpers";

import type { Matcher } from "../../engine";
import type { DefaultDependencies, Params } from "../../types";
import type { RoutesStore } from "./routesStore";

/** Captured at module load; `guards.ts` states what that buys and its limit. */
const hasOwn = Object.hasOwn;
const objectKeys = Object.keys;

/** What the rule reads of a config. Of a codec it asks only whether there is one. */
interface ForwardConfig {
  readonly forwardMap: Readonly<Record<string, string>>;
  readonly forwardFnMap: Readonly<Record<string, unknown>>;
  readonly defaultParams: Readonly<Record<string, Params>>;
  readonly decoders: Readonly<Record<string, unknown>>;
  readonly encoders: Readonly<Record<string, unknown>>;
}

interface ForwardTable {
  readonly matcher: Matcher;
  readonly config: ForwardConfig;
  readonly queryNamesOf: (name: string) => readonly string[];
}

interface ForwardDoor {
  /** The name the refusal opens with. */
  readonly method: string;
  /** Does the router run? Until it does, the root path may still change. */
  readonly isActive: boolean;
}

/**
 * Throws unless the URL of each route opens the target of its static `forwardTo`,
 * on a table that is about to take effect (#2572).
 *
 * A source entered by its URL brings the params of that URL and the
 * `defaultParams` along the chain, and the URL at the end of the chain is built
 * of them. Each part is read where the navigation reads it: the slots from the
 * matcher, the query names from the channel registry, the defaults through the
 * navigation's own fold. `forwarding.properties.ts` holds the two verdicts
 * together.
 *
 * ⚠ Left to the navigation: a chain that ends at a callback, and what a codec
 * does with the params, the source's `decodeParams` or the target's
 * `encodeParams`.
 *
 * ⚠ While the router does not run, a param only the root path can still bind is
 * left open, because `createRouter` takes no root path. `start()` asks again.
 *
 * `sources` narrows the question to the forwards a call touches: one that stood
 * before the call is not the call's to answer for.
 */
export function assertForwardsFollowable(
  matcher: Matcher,
  config: ForwardConfig,
  door: ForwardDoor,
  sources: readonly string[] = objectKeys(config.forwardMap),
): void {
  const table = { matcher, config, queryNamesOf: queryParamsReader(matcher) };

  for (const source of sources) {
    assertForwardFollowable(table, source, door);
  }
}

/**
 * The same verdict before a removal, on the chains it cuts short: a forward to a
 * removed route goes with the route, and a chain that led through it ends where
 * that forward began.
 */
export function assertRemovalKeepsForwards<
  Dependencies extends DefaultDependencies,
>(
  store: RoutesStore<Dependencies>,
  name: string,
  removedNames: ReadonlySet<string>,
  isActive: boolean,
): void {
  const { matcher, resolvedForwardMap } = store;
  const forwardMap = emptyRecord<string>();

  copyFields(forwardMap, store.config.forwardMap);
  clearConfigEntries(
    forwardMap,
    (source) =>
      removedNames.has(source) || removedNames.has(forwardMap[source]),
  );

  const table = {
    matcher,
    config: { ...store.config, forwardMap },
    queryNamesOf: queryParamsReader(matcher),
  };

  for (const source of objectKeys(forwardMap)) {
    const end = resolveForwardChain(source, forwardMap);

    if (end !== resolvedForwardMap[source]) {
      assertForwardFollowable(
        table,
        source,
        { method: "removeRoute", isActive },
        `Cannot remove route "${name}": the forwardTo chain of route "${source}" would end at "${end}". `,
      );
    }
  }
}

function assertForwardFollowable(
  table: ForwardTable,
  source: string,
  { method, isActive }: ForwardDoor,
  lead = "",
): void {
  const { forwardMap, forwardFnMap } = table.config;
  const chain = collectStaticChain(forwardMap, source);
  // eslint-disable-next-line @typescript-eslint/no-non-null-assertion -- `source` forwards, so the chain holds it
  const target = forwardMap[chain.at(-1)!];

  if (hasOwn(forwardFnMap, target)) {
    return;
  }

  // The channel first: a param the target takes in its query is the mistake, and
  // the slot it leaves empty in the path follows from it.
  const misplaced = describeMisplacedParam(table, source, target);

  if (misplaced !== undefined) {
    const at = raiser("router", method);

    throw at.type`${lead}${misplaced}`;
  }

  const unfilled = unfilledParams(table, chain, target);

  if (unfilled.length === 0) {
    return;
  }

  // The root path stands above every route without `~` and above none with it,
  // so it can fill only a forward from the one to the other.
  const isRootPathOpen =
    !startsOver(table.matcher, source) && startsOver(table.matcher, target);

  if (isActive || !isRootPathOpen) {
    const at = raiser("router", method);

    throw at.plain`${lead}forwardTo target "${target}" requires params [${unfilled.join(", ")}] that are not available in source route "${source}". ${
      isRootPathOpen ? "Bind them in the root path, add" : "Add"
    } them to its path, give them a value in its \`defaultParams\`, or return them from its \`decodeParams\`.`;
  }
}

/**
 * Names a param that the source brings in the path channel while the target
 * declares it with `?`: the navigation refuses it there. A decoder may move what
 * the URL of the source carries, and no decoder sees a default.
 *
 * A route on the way leads to the same target, so it is asked about its own
 * `defaultParams` as a source.
 */
function describeMisplacedParam(
  { matcher, config, queryNamesOf }: ForwardTable,
  source: string,
  target: string,
): string | undefined {
  const queryNames = queryNamesOf(target);
  const inUrl = hasOwn(config.decoders, source)
    ? undefined
    : queryNames.find((name) => urlParams(matcher, source).has(name));

  if (inUrl !== undefined) {
    return misChanneledKeyMessage(
      target,
      inUrl,
      `the URL of route "${source}", whose \`forwardTo\` leads to it`,
      `Rename it there, or pass it in \`search\`: from the \`decodeParams\` of route "${source}" for its URL, and in each \`navigate\` to it`,
    );
  }

  const inDefaults = findMisChanneledKey(
    config.defaultParams[source],
    queryNames,
  );

  return inDefaults === undefined
    ? undefined
    : misChanneledKeyMessage(
        target,
        inDefaults,
        `the \`defaultParams\` of route "${source}", whose \`forwardTo\` leads to it`,
        "Move it to `defaultSearch`",
      );
}

/** The params of the target's URL that nothing on the way fills, unless a codec may. */
function unfilledParams(
  { matcher, config }: ForwardTable,
  chain: readonly string[],
  target: string,
): string[] {
  const [source] = chain;

  if (hasOwn(config.decoders, source) || hasOwn(config.encoders, target)) {
    return [];
  }

  const held = urlParams(matcher, source);
  const defaults = foldChainDefaults([...chain, target], config.defaultParams);

  return [...urlParams(matcher, target)].filter(
    (name) => !held.has(name) && !fills(defaults, name),
  );
}

/** Whether `buildPath` takes the value: it asks for an empty one as for an absent one. */
function fills(defaults: Params | undefined, name: string): boolean {
  const value: unknown =
    defaults !== undefined && hasOwn(defaults, name)
      ? defaults[name]
      : undefined;

  return (value ?? "") !== "";
}

// Each name below is a route of the matcher: a source is registered with its
// forward, and `assertForwardTargetExists` has asked about the targets.

function urlParams(matcher: Matcher, name: string): ReadonlySet<string> {
  // eslint-disable-next-line @typescript-eslint/no-non-null-assertion -- see above
  return matcher.getBuildParams(name)!;
}

function startsOver(matcher: Matcher, name: string): boolean {
  // eslint-disable-next-line @typescript-eslint/no-non-null-assertion -- see above
  return matcher.getSegmentsByName(name)!.some(({ absolute }) => absolute);
}
