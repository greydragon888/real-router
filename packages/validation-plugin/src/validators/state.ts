// packages/validation-plugin/src/validators/state.ts

import { raiser } from "@real-router/core/utils";
import {
  areParamValuesEqual,
  printsNoQueryKey,
} from "@real-router/core/validation";

import {
  findParamsDefect,
  isBoolean,
  isString,
  isParams,
  isState,
  getTypeDescription,
  PARAM_VALUE_KINDS,
} from "../type-guards";

import type { ParamsDefect } from "../type-guards";
import type {
  DiagnosticEventMap,
  Params,
  ParamsSearch,
  QueryParamsOptions,
  RouterLogger,
  SearchParams,
  SimpleState,
  State,
} from "@real-router/core";

const atMakeState = raiser("router", "makeState");
const atAreStatesEqual = raiser("router", "areStatesEqual");

/**
 * Captured at module load (#1971): it decides which keys a bag returned by the
 * application's codec carries.
 */
const entriesOf = Object.entries;

export function validateMakeStateArgs(
  name: unknown,
  params: unknown,
  path: unknown,
): void {
  if (!isString(name)) {
    throw atMakeState.type`Invalid name: ${getTypeDescription(name)}. Expected string.`;
  }

  if (params !== undefined && !isParams(params)) {
    const defect = findParamsDefect(params);

    if (defect !== undefined) {
      throw atMakeState.type`Invalid params: param "${defect.key}" ${defect.predicate}. Expected ${PARAM_VALUE_KINDS}.`;
    }

    throw atMakeState.type`Invalid params: ${getTypeDescription(params)}. Expected plain object.`;
  }

  if (path !== undefined && !isString(path)) {
    throw atMakeState.type`Invalid path: ${getTypeDescription(path)}. Expected string.`;
  }
}

/**
 * A `search` that `areStatesEqual(…, false)` can compare: an object that is
 * neither `null` nor an array — the shape `validateSearch` accepts for a query
 * bag.
 */
function isSearchBag(value: unknown): boolean {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function validateAreStatesEqualArgs(
  state1: unknown,
  state2: unknown,
  ignoreQueryParams: unknown,
): void {
  if (!judgeState(state1, "state1")) {
    const defect = stateParamsDefect(state1);

    if (defect !== undefined) {
      throw atAreStatesEqual.type`Invalid state1.params: param "${defect.key}" ${defect.predicate}. Expected ${PARAM_VALUE_KINDS}.`;
    }

    throw atAreStatesEqual.type`Invalid state1: ${getTypeDescription(state1)}. Expected State object.`;
  }
  if (!judgeState(state2, "state2")) {
    const defect = stateParamsDefect(state2);

    if (defect !== undefined) {
      throw atAreStatesEqual.type`Invalid state2.params: param "${defect.key}" ${defect.predicate}. Expected ${PARAM_VALUE_KINDS}.`;
    }

    throw atAreStatesEqual.type`Invalid state2: ${getTypeDescription(state2)}. Expected State object.`;
  }
  if (ignoreQueryParams !== undefined && !isBoolean(ignoreQueryParams)) {
    throw atAreStatesEqual.type`Invalid ignoreQueryParams: ${getTypeDescription(ignoreQueryParams)}. Expected boolean.`;
  }
  // `false` compares both states' `search`. `isState` does not read it: its
  // fields are `isRequiredFields`, which `scripts/tests/twin-lockstep.test.mjs`
  // holds code-identical to the history-entry guard's copy, where `search` may
  // be absent.
  if (ignoreQueryParams === false) {
    // One read of each slot, so the message names the value judged.
    const search1 = readSearch(state1, "state1");

    if (!isSearchBag(search1)) {
      throw atAreStatesEqual.type`Invalid state1.search: ${getTypeDescription(search1)}. Expected a plain object.`;
    }

    const search2 = readSearch(state2, "state2");

    if (!isSearchBag(search2)) {
      throw atAreStatesEqual.type`Invalid state2.search: ${getTypeDescription(search2)}. Expected a plain object.`;
    }
  }
}

/**
 * `isState` on the caller's object. It reads the object, and a read that
 * throws — a getter, a `Proxy` trap — is refused, with what it threw as
 * `cause` (#3240).
 */
/**
 * The params defect of a state `isState` refuses for a params value alone: with
 * its params emptied, the state passes. Read again, on the refusal path only;
 * `undefined` when a read throws.
 */
function stateParamsDefect(state: unknown): ParamsDefect | undefined {
  try {
    const { name, path, params } = state as Record<string, unknown>;

    return isState({ name, path, params: {} })
      ? findParamsDefect(params)
      : undefined;
  } catch {
    return undefined;
  }
}

function judgeState(
  value: unknown,
  label: "state1" | "state2",
): value is State {
  try {
    return isState(value);
  } catch (error: unknown) {
    throw atAreStatesEqual.type({ cause: error })`${label} cannot be read`;
  }
}

/** A state's `search`. A read that throws is refused (#3240). */
function readSearch(state: State, label: "state1" | "state2"): unknown {
  try {
    return state.search;
  } catch (error: unknown) {
    throw atAreStatesEqual.type({
      cause: error,
    })`${label}.search cannot be read`;
  }
}

/**
 * The mode gate's opt-in diagnostic (#1575).
 *
 * Core DROPS a query key the active `queryParamsMode` will not print — always-on
 * and silent, so the mode never leaves a key NAME in `state.search` that it
 * keeps out of `state.path`. The drop is correct but invisible, and the two ways
 * to hit it look nothing alike from the outside:
 *
 * - a caller passing a key the route never declared with `?name`;
 * - a `defaultSearch` entry for such a key, which is simply DEAD CONFIG under
 *   `default` / `strict` — nothing the caller wrote is wrong, the route config
 *   just cannot take effect.
 *
 * One message covers both: core cannot tell them apart at the drop, and a guess
 * would be worse than the plain fact. Warn rather than throw — the mode is a
 * serialization option, not an error policy, and turning it into one would give
 * three behaviours for a single rule (RFC §4.7).
 *
 * De-duplicated per `route + key`: the gate runs on every navigation and every
 * `matchPath`, so an un-deduped warning would flood a dev console the moment a
 * route is revisited. The warning goes to the router's logger, so the router's
 * `logger` option applies to it.
 *
 * ⚠ **The cache belongs to the ROUTER, not to the module (#1583).** A `Set` at
 * module scope is one per PROCESS: the first router to report a `route + key`
 * silenced every router after it, so under SSR / SSG the diagnostic fired for
 * request #1 and stayed quiet for the life of the process — precisely backwards
 * for a dev-time signal. It also survived `teardown()`, so re-registering the
 * plugin bought silence, and it grew without bound because nothing evicted.
 *
 * A factory rather than a `WeakMap<Router, Set>`: the plugin calls it once per
 * registration, so closing over a fresh `Set` there gives per-router lifetime,
 * per-router isolation and collection with the router at zero module state.
 */
export function createDroppedQueryKeyReporter(
  logger: RouterLogger,
): (routeName: string, key: string) => void {
  const reported = new Set<string>();

  return function reportDroppedQueryKey(routeName: string, key: string): void {
    const seen = `${routeName} ${key}`;

    if (reported.has(seen)) {
      return;
    }

    reported.add(seen);

    logger.warn(
      "router",
      `Query key "${key}" is not declared on route "${routeName}" (\`?${key}\`), so the ` +
        `current \`queryParamsMode\` will not print it — it was dropped from \`state.search\` rather ` +
        `than published beside a \`state.path\` that cannot show it. Declare it on the route path, ` +
        `or use \`queryParamsMode: "loose"\` to keep undeclared keys. A \`defaultSearch\` entry for ` +
        `"${key}" is dead config in this mode for the same reason.`,
    );
  };
}

/**
 * The undeclared-params-bag diagnostic (#1579 — the params half of #1553).
 *
 * A key the route declares NOWHERE — neither as a path slot nor with `?` — has
 * no channel to own it, so core keeps it in `state.params` as app-level data
 * (documented: wiki `Route.md`). Correct, but it means the state does not
 * round-trip through its own `state.path`: reopen the same link and the key is
 * gone.
 *
 * Core's behaviour is deliberately UNCHANGED — dropping the key was measured
 * and rejected. It retires a shipped capability (52 tests across 6 packages plus
 * the wiki), and the "declared nowhere" predicate cannot separate that case from
 * a legitimate one: `navigate("users", { id })` on a PARENT route whose child
 * declares `:id` is indistinguishable from a typo. A diagnostic can afford that
 * ambiguity — it says what happened and lets the developer judge; a gate cannot.
 *
 * De-duplicated per `route + key`, like the mode gate's: this runs on every
 * navigation, so an un-deduped warning floods the console on a revisit — and
 * per ROUTER, for the same reasons and by the same factory shape (#1583). The
 * warning goes to the router's logger, as the mode gate's does.
 */
export function createUndeclaredParamKeyReporter(
  logger: RouterLogger,
): (routeName: string, key: string) => void {
  const undeclaredReported = new Set<string>();

  return function reportUndeclaredParamKey(
    routeName: string,
    key: string,
  ): void {
    const seen = `${routeName} ${key}`;

    if (undeclaredReported.has(seen)) {
      return;
    }

    undeclaredReported.add(seen);

    logger.warn(
      "router",
      `Param "${key}" is declared nowhere on route "${routeName}" — neither as a path ` +
        `slot (:${key}) nor as a query param (?${key}), so it stays in state.params but never ` +
        `reaches the URL. The state will not round-trip: matchPath(state.path) cannot recover ` +
        `it. Declare it on the route path if it belongs in the URL, or pass it through the ` +
        `search channel; keep it here only if it is deliberately app-level data.`,
    );
  };
}

type ReportCodecRoundTrip = (
  ...args: DiagnosticEventMap["CODEC_ROUND_TRIP"]
) => void;

type RouteCodec = DiagnosticEventMap["CODEC_ROUND_TRIP"][1];

type Channel = keyof ParamsSearch;

/** Both channels as this diagnostic reads them: bags it did not build. */
type Bags = Record<Channel, Readonly<Record<string, unknown>>>;

/**
 * What the round trip through a route's codec did to one key. A changed value
 * the encoder prints as one piece with its reload is `undecoded`, not the value
 * the decoder returns for that piece, or `keyless`, when two reads of one URL
 * decode values that never compare equal. A dropped or changed value the query
 * format prints as no key is `erased`: the format's loss, not the codec's.
 */
type Loss =
  "added" | "changed" | "dropped" | "erased" | "undecoded" | "keyless";

function isBag(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * One codec pass over both channels, as core makes it: each channel is handed
 * over as a copy, and a channel the codec does not return keeps the one it was
 * handed (#2896). `undefined` when a channel it returns is not a bag, which
 * this diagnostic does not judge.
 */
function codecPass(
  codec: RouteCodec["encode"],
  channels: Bags,
): Bags | undefined {
  const handed = {
    params: { ...channels.params },
    search: { ...channels.search },
  };

  if (codec === undefined) {
    return handed;
  }

  const returned: Partial<Record<Channel, unknown>> = codec(
    handed as ParamsSearch,
  );
  const params = returned.params ?? handed.params;
  const search = returned.search ?? handed.search;

  return isBag(params) && isBag(search) ? { params, search } : undefined;
}

/** The encoder's answer for a value it may not be able to print. */
function tryCodecPass(
  codec: RouteCodec["encode"],
  channels: Bags,
): Bags | undefined {
  try {
    return codecPass(codec, channels);
  } catch {
    return undefined;
  }
}

/** The keys of a bag whose value is defined: `undefined` is absence. */
function definedEntries(
  bag: Readonly<Record<string, unknown>>,
): Map<string, unknown> {
  return new Map(entriesOf(bag).filter(([, value]) => value !== undefined));
}

function holdsObject(value: unknown): boolean {
  if (Array.isArray(value)) {
    return value.some((element) => holdsObject(element));
  }

  return typeof value === "object" && value !== null;
}

/** What a reload of a path gives: what the router's `matchPath` answers (#2905). */
export interface Reload {
  readonly state: State | undefined;
  /** Each `noMatch()` a codec answered meanwhile: its route and the path (#3017). */
  readonly declined: readonly (readonly [routeName: string, path: string])[];
}

export type ReloadPath = (path: string) => Reload;

/**
 * A second read of a URL, which may fail where the first did not: it then
 * gives nothing back.
 */
function tryReload(reload: ReloadPath, path: string): State | undefined {
  try {
    return reload(path).state;
  } catch {
    return undefined;
  }
}

/** `PluginApi.forwardState`: the forward chain, after its door's checks (#2905). */
export type ForwardState = (
  routeName: string,
  routeParams: Params,
  routeSearch: SearchParams,
) => SimpleState;

/** Some keys of each channel, with their values. */
type KeysByChannel = Readonly<Record<Channel, ReadonlyMap<string, unknown>>>;

/** The keys a reload gives back and the state does not carry. */
function addedKeys(state: Bags, back: Bags): KeysByChannel {
  const added = (channel: Channel): Map<string, unknown> => {
    const given = definedEntries(state[channel]);

    return new Map(
      [...definedEntries(back[channel])].filter(([key]) => !given.has(key)),
    );
  };

  return { params: added("params"), search: added("search") };
}

/** A bag without some of its keys. */
function withoutKeys<Bag extends object>(
  bag: Bag,
  keys: ReadonlyMap<string, unknown>,
): Bag {
  return Object.fromEntries(
    entriesOf(bag).filter(([name]) => !keys.has(name)),
  ) as Bag;
}

/**
 * The keys a reload adds that the forward chain gives back alike when it runs
 * once more, over the reload without them: those are the interceptors', even
 * where the codec adds the same value. A throw while the chain runs, or while
 * its answer is read or compared, gives none back.
 */
function creditedKeys(
  back: State,
  forward: ForwardState,
  added: KeysByChannel,
): KeysByChannel {
  if (added.params.size + added.search.size === 0) {
    return added;
  }

  try {
    const answer = forward(
      back.name,
      withoutKeys(back.params, added.params),
      withoutKeys(back.search, added.search),
    );
    const givenBack = (channel: Channel): Map<string, unknown> => {
      // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition -- an interceptor can answer without a query bag, and `PluginApi.forwardState` hands that back as it is
      const carried = definedEntries(answer[channel] ?? {});

      return new Map(
        [...added[channel]].filter(
          ([key, value]) =>
            carried.has(key) && areParamValuesEqual(carried.get(key), value),
        ),
      );
    };

    return { params: givenBack("params"), search: givenBack("search") };
  } catch {
    return { params: new Map(), search: new Map() };
  }
}

/** One state's round trip through a reload of its path. */
interface RoundTrip {
  readonly state: Bags;
  readonly codec: RouteCodec;
  readonly pathSlots: readonly string[];
  readonly encoded: Bags;
  readonly back: State;
  /** A second reload of the same path, read once, and only when asked. */
  readonly readAgain: () => Bags | undefined;
  /** The keys a reload adds that are the interceptors' (`creditedKeys`). */
  readonly credited: KeysByChannel;
  /** The router's query format, as `getOptions()` hands it out (#3037). */
  readonly queryFormat: QueryParamsOptions | undefined;
}

/**
 * Whether the encoder prints a decoded value as it printed the given one. The
 * value is encoded in the state in place of the given one, so a key the reload
 * loses does not fail the comparison of another. A value the encoder refuses
 * beside the given ones counts as printed differently.
 */
function printsAlike(
  trip: RoundTrip,
  channel: Channel,
  key: string,
  value: unknown,
): boolean {
  const printed = tryCodecPass(trip.codec.encode, {
    ...trip.state,
    [channel]: { ...trip.state[channel], [key]: value },
  });

  return (
    printed !== undefined &&
    areParamValuesEqual(trip.encoded[channel][key], printed[channel][key])
  );
}

/**
 * `added` for a key a reload gives back and the state does not carry, unless
 * it is the interceptors' (`creditedKeys`).
 */
function addedKey(
  trip: RoundTrip,
  channel: Channel,
  key: string,
): Loss | undefined {
  return trip.credited[channel].has(key) ? undefined : "added";
}

/**
 * What the round trip did to a key the state carries, `undefined` when a reload
 * gives it back. When a reload returns an object that prints alike without
 * comparing equal, the URL cannot carry the difference, and a second reload of
 * the same path tells a value the decoder does not return from one with no key.
 */
function lossOf(
  trip: RoundTrip,
  channel: Channel,
  key: string,
  given: unknown,
  value: unknown,
): Loss | undefined {
  if (!holdsObject(value)) {
    return areParamValuesEqual(given, value) ? undefined : "changed";
  }

  if (!printsAlike(trip, channel, key, value)) {
    return "changed";
  }

  if (areParamValuesEqual(given, value)) {
    return undefined;
  }

  return areParamValuesEqual(value, trip.readAgain()?.[channel][key])
    ? "undecoded"
    : "keyless";
}

/**
 * Whether the query format prints no key for the value the encoder leaves
 * under a `search` key, by core's own rule (#3037). The URL then carries
 * nothing for it, whichever codec the route has. A path slot is printed by the
 * path, not by the query format.
 */
function formatErases(trip: RoundTrip, channel: Channel, key: string): boolean {
  const printed = trip.encoded[channel][key];

  return (
    channel === "search" &&
    printed !== undefined &&
    printsNoQueryKey(key, printed, trip.queryFormat)
  );
}

/**
 * A key the reload drops or changes is the format's loss when the format
 * erased its value. A key the reload adds is no value the URL held, and an
 * `undecoded` or `keyless` value prints as the given one did, so the URL could
 * not carry the difference whatever the format does.
 */
function attributed(
  trip: RoundTrip,
  channel: Channel,
  key: string,
  loss: Loss,
): Loss {
  return (loss === "dropped" || loss === "changed") &&
    formatErases(trip, channel, key)
    ? "erased"
    : loss;
}

/** What the round trip did to the keys of one channel. */
function channelLosses(
  trip: RoundTrip,
  channel: Channel,
): [Channel, string, Loss][] {
  const given = definedEntries(trip.state[channel]);
  const back = definedEntries(trip.back[channel]);
  const losses: [Channel, string, Loss][] = [];

  for (const [key, value] of back) {
    const loss = given.has(key)
      ? lossOf(trip, channel, key, given.get(key), value)
      : addedKey(trip, channel, key);

    if (loss !== undefined) {
      losses.push([channel, key, attributed(trip, channel, key, loss)]);
    }
  }

  for (const key of given.keys()) {
    if (
      !back.has(key) &&
      (channel === "search" || trip.pathSlots.includes(key))
    ) {
      losses.push([channel, key, attributed(trip, channel, key, "dropped")]);
    }
  }

  return losses;
}

/**
 * The keys a reload of a state's path does not give back as the state carries
 * them. The reload is the router's own `matchPath`, so the router's query
 * formats parse the URL, `decodeParams` and the `forwardState` interceptors
 * run, and the route's defaults merge, as on a real reload. A value comes back
 * when `areParamValuesEqual` says so — the rule `areStatesEqual(…, false)`
 * compares values by (#1554, #2905) — and an object only when the encoder
 * also prints it as it printed the given value, because the reloaded page
 * prints its links from what the reload decodes.
 *
 * ⚑ **A params key outside `pathSlots` is never reported as dropped.** It is
 * app-level data no URL carries (#1553), and the undeclared-key diagnostic
 * reports it. A `state.search` key the reload does not give back is a loss:
 * under `default` / `strict` the mode gate keeps no name the build would not
 * print (#1575), and a loss is judged below as the format's or the codec's.
 *
 * ⚑ **A loss the query format makes is the format's** (#3037). A key the
 * reload drops or changes, whose value the codec leaves as one the format
 * prints as no key — an empty array, or `null` under `nullFormat: "hidden"` —
 * is `erased`, judged by core's rule rather than a copy of it.
 *
 * ⚠ **A value the format prints changed is still reported as the codec's**: a
 * list holding `null` beside a value comes back without the `null` under
 * `nullFormat: "hidden"` or `arrayFormat: "comma"`.
 *
 * ⚠ **What an interceptor does differently on a reload is reported as the
 * codec's**, except a key the reload adds that the chain gives back from the
 * reload without the keys it adds. A reload runs the forward chain over what
 * the URL hands it, such as a number the query format types.
 *
 * ⚠ **A key an interceptor derives from one the codec adds is reported as the
 * codec's too**: without the codec's key, the chain does not give it back.
 *
 * ⚠ **The interceptors run again on the reload**, once more when it adds keys,
 * and once more when an object prints alike without comparing equal.
 *
 * ⚠ **Each reload runs `encodeParams` too**, over what it decoded: a match
 * prints the state it hands out, and throws when that state does not print.
 *
 * ⚠ A path that matches no route, or another route, has no keys to compare.
 */
function roundTripLosses(
  state: State,
  codec: RouteCodec,
  pathSlots: readonly string[],
  back: State | undefined,
  reload: ReloadPath,
  forward: ForwardState,
  queryFormat: QueryParamsOptions | undefined,
): [Channel, string, Loss][] {
  if (back?.name !== state.name) {
    return [];
  }

  const encoded = codecPass(codec.encode, state);

  if (encoded === undefined) {
    return [];
  }

  let again: { readonly state: Bags | undefined } | undefined;
  const readAgain = (): Bags | undefined => {
    again ??= { state: tryReload(reload, state.path) };

    return again.state;
  };
  const trip: RoundTrip = {
    state,
    codec,
    pathSlots,
    encoded,
    back,
    readAgain,
    credited: creditedKeys(back, forward, addedKeys(state, back)),
    queryFormat,
  };

  return [...channelLosses(trip, "params"), ...channelLosses(trip, "search")];
}

/** What the route's codec must do about a changed or dropped key. */
function remedyFor(codec: RouteCodec): string {
  if (codec.decode === undefined) {
    return "The route has an encodeParams and no decodeParams to undo it.";
  }

  return codec.encode === undefined
    ? "With no encodeParams, decodeParams must return each value so that it prints as the URL shows it."
    : "decodeParams must undo encodeParams.";
}

function describeLoss(
  routeName: string,
  channel: Channel,
  key: string,
  loss: Loss,
  codec: RouteCodec,
): string {
  const head = `Route "${routeName}": its codec`;
  const changes =
    `${head} changes "${key}" in state.${channel}, so a link and a reload of the same URL ` +
    `commit different values.`;

  switch (loss) {
    case "added": {
      return (
        `${head} adds "${key}" to state.${channel}, so a link commits a state without it and ` +
        `a reload of the same URL commits one with it. Derive "${key}" in a forwardState ` +
        `interceptor instead: navigate and matchPath both run it.`
      );
    }
    case "changed": {
      return `${changes} ${remedyFor(codec)}`;
    }
    case "undecoded": {
      return (
        `${changes} encodeParams prints both as one piece of the URL, so a link must pass ` +
        `the value decodeParams returns for that piece.`
      );
    }
    case "keyless": {
      return (
        `${changes} Two reloads of one URL decode values that never compare equal: give ` +
        `the value a key — a Date, or a plain object JSON.stringify prints in full.`
      );
    }
    case "erased": {
      return (
        `Route "${routeName}": the query format prints no key for the value of "${key}", so a ` +
        `reload of the URL a link builds does not give back its value in state.${channel}. Have ` +
        `decodeParams or defaultSearch give that value back when the URL has no "${key}" key, ` +
        `or have encodeParams print it as text that decodeParams turns back.`
      );
    }
    case "dropped": {
      return (
        `${head} drops "${key}" from state.${channel}, so a reload of the URL a link builds ` +
        `loses it. ${remedyFor(codec)}`
      );
    }
  }
}

/** What a reload runs, with the halves of the codec the route has. */
function reloadSteps(codec: RouteCodec): string {
  const steps =
    "the forwardState interceptors over that URL, then prints the state they make";

  if (codec.decode === undefined) {
    return `${steps} through encodeParams, with no decodeParams to undo it`;
  }

  return codec.encode === undefined
    ? `decodeParams and ${steps}`
    : `decodeParams and ${steps} through encodeParams`;
}

/**
 * The warning for a reload that throws. It names each callback the reload runs
 * rather than the codec: any of them can throw there, and so can the print of
 * the state they make.
 */
function describeReloadThrow(routeName: string, codec: RouteCodec): string {
  return (
    `Route "${routeName}": a reload of the URL a link builds throws. The reload runs ` +
    `${reloadSteps(codec)}; the error follows.`
  );
}

/**
 * The warning for a URL the route's own `decodeParams` declines. `back` is what
 * a reload of it commits: the route of a catch-all, or the one it forwards to.
 */
function describeDeclined(state: State, back: State | undefined): string {
  const outcome =
    back === undefined
      ? "matches no route"
      : `goes to a catch-all and opens route "${back.name}"`;

  return (
    `Route "${state.name}": its decodeParams answers noMatch() for "${state.path}", the URL a link ` +
    `builds, so a reload of that URL ${outcome}. Navigate with params whose URL decodeParams ` +
    `takes, or have it take every URL a link to the route builds.`
  );
}

/**
 * The codec round-trip diagnostic (#2905).
 *
 * `navigate` takes params in the form the route's `decodeParams` returns and
 * never runs it, so a link commits the caller's params and a reload of the same
 * URL commits what the decoder makes of them. The two agree only when the
 * decoder undoes `encodeParams` and adds no key. Core raises `CODEC_ROUND_TRIP`
 * once per state a committing producer builds, for a route that has a codec;
 * this reloads the state's path and warns about each key the reload does not
 * give back.
 *
 * ⚑ **A reload that throws is reported (#2386)**, with what it threw as the
 * warning's argument, and nothing else of that state is judged. The decoder,
 * an interceptor and the encoder can throw there, and so can a check that
 * refuses what they return, this plugin's included. A reload throws too when
 * the state it makes does not print: without a path param its route declares,
 * say.
 *
 * ⚠ **A state is judged before its navigation commits.** On the navigation
 * that removes a param an interceptor carries over from the state the router
 * is on — persistent-params-plugin's included — the interceptors still carry
 * its previous value: a key the codec adds with that value goes unreported,
 * where the URL leaves a default out, a key can be reported though a reload
 * after the commit matches the state, and the reload can throw on the value
 * the navigation removes.
 *
 * ⚑ **A URL the route's own decoder declines is reported (#3017)**: the
 * decoder answers `noMatch()`, so a reload goes to a catch-all or matches no
 * route. The keys it brings back are not compared: the codec made none of them.
 *
 * ⚠ **A URL that reloads onto another route, or onto none, is reported only
 * when the route's own decoder declines it or the reload throws**, and under
 * the route of the link: a reload that throws hands back no route.
 *
 * ⚠ **A reload that fails past `matchPath` is not reported** — a guard that
 * refuses it, or a check at `start:entry`.
 *
 * ⚠ **The diagnostic must never be worse than its own absence.** The codecs
 * and the interceptors are application code, and what they throw past the
 * first reload is left to the real calls, `buildPath` and `matchPath`. Let
 * through, it reaches core's emitter, which logs it as this listener's error
 * while the navigation commits.
 *
 * De-duplicated per `route + channel + key`, and per route for a reload that
 * throws and for a URL its decoder declines, once per registration, i.e. per
 * ROUTER, by the factory shape of its siblings above (#1583).
 */
export function createCodecRoundTripReporter(
  logger: RouterLogger,
  reload: ReloadPath,
  forward: ForwardState,
  queryFormat: QueryParamsOptions | undefined,
): ReportCodecRoundTrip {
  const reported = new Set<string>();
  const reloadThrew = new Set<string>();
  const urlDeclined = new Set<string>();

  return function reportCodecRoundTrip(state, codec, pathSlots): void {
    let back: Reload;

    try {
      back = reload(state.path);
    } catch (error) {
      if (!reloadThrew.has(state.name)) {
        reloadThrew.add(state.name);
        logger.warn("router", describeReloadThrow(state.name, codec), error);
      }

      // What the gate of `roundTripLosses` answers too: no route came back.
      return;
    }

    const ownDeclined = back.declined.some(
      ([routeName, path]) => routeName === state.name && path === state.path,
    );

    if (ownDeclined) {
      if (!urlDeclined.has(state.name)) {
        urlDeclined.add(state.name);
        logger.warn("router", describeDeclined(state, back.state));
      }

      return;
    }

    let losses: [Channel, string, Loss][];

    try {
      losses = roundTripLosses(
        state,
        codec,
        pathSlots,
        back.state,
        reload,
        forward,
        queryFormat,
      );
    } catch {
      return;
    }

    for (const [channel, key, loss] of losses) {
      const seen = `${state.name} ${channel} ${key}`;

      if (reported.has(seen)) {
        continue;
      }

      reported.add(seen);
      logger.warn(
        "router",
        describeLoss(state.name, channel, key, loss, codec),
      );
    }
  };
}
