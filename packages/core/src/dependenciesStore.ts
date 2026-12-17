import { ingestDependencies } from "./guards";
import { dropUnsafeKey } from "./helpers";

import type { DefaultDependencies, DiagnosticEventMap } from "./types";
import type { Limits } from "./types/internal";

/** Captured like the deciding seven, but these BUILD the guarantee (#2072). */
const objectCreate = Object.create;
const freeze = Object.freeze;

/** Captured for the reason `routesStore.ts` gives for its own copy (#1971). */
const defineProperty = Object.defineProperty;

/** The diagnostic kinds the dependency doors raise (#2388). */
export type DependencyDiagnosticKind =
  | "SET_DEPENDENCY_COUNT"
  | "SET_DEPENDENCIES_COUNT"
  | "SET_DEPENDENCY_OVERWRITE"
  | "SET_DEPENDENCIES_OVERWRITE"
  | "REMOVE_DEPENDENCY_MISSING";

/**
 * What the dependency doors report through. `Router` builds it over its event
 * bus and hands it in with the store.
 *
 * ⚑ Narrow on purpose: its type admits the dependency kinds and no other,
 * and it subscribes nothing.
 */
export interface DependencyDiagnostics {
  readonly emit: <K extends DependencyDiagnosticKind>(
    key: K,
    ...args: DiagnosticEventMap[K]
  ) => void;
  /**
   * How many handlers a kind has. A door computes what a report carries only
   * when this or a check at the matching position says someone reads it.
   */
  readonly listenerCount: (key: DependencyDiagnosticKind) => number;
}

/**
 * The router's dependency record — plain data the router owns itself, with no
 * namespace in front of it. Every operation on it that core runs for its own
 * sake lives in this module; the edits a caller asks for live in
 * `getDependenciesApi`.
 *
 * ⚠ `limits` is read by `getDependenciesApi` for the count check and handed
 * out as `PluginApi.getResolvedLimits()`.
 */
export interface DependenciesStore<
  Dependencies extends DefaultDependencies = DefaultDependencies,
> {
  dependencies: Partial<Dependencies>;
  limits: Limits;
  // ⚑ The one reference the doors reach. Its slot is sealed in
  // `createDependenciesStore`, so replacing it through `dependenciesGetStore()`
  // is refused instead of re-pointing a door's reports.
  readonly diagnostics: DependencyDiagnostics;
}

/**
 * The write that installs ONE judged dependency into the store.
 *
 * ⚑ A plain assignment, and the store's PROTOTYPE is what makes it right: the
 * destination is built with `Object.create(null)` below, so there is no
 * inherited setter for `"__proto__"` to dispatch into and the key lands as an
 * ordinary own property. That is the exemption the SAST rule's own message
 * names, and it is load-bearing rather than incidental — `set("__proto__", v)`
 * is a supported call whose value `has`/`get` return, and `getAll()` is the
 * door that withholds it on the way out (#1823).
 *
 * ⚑ It is a FUNCTION so that the paragraph above has ONE owner. Both doors that
 * take a judged pair into this store — `createDependenciesStore` below and
 * `setAll` in `getDependenciesApi` — write through it, so the reasoning and the
 * suppression exist once instead of once per site (#2091), and
 * `computed-key-write-authority-1852` pins the resulting SET of sites.
 *
 * ⚠ `putField` is deliberately not used, and the axis is the TARGET rather than
 * the door. Its define branch tests `key in target`, which is false for every
 * name where there is no prototype chain — so on this store the branch cannot
 * run, and routing through it costs 1.26–1.34× on the write for a guarantee the
 * store already holds by construction (#2116). `cloneRouter` takes the same
 * judged pairs and DOES call `putField`, because it stages into a plain `{}`
 * where that branch is live.
 *
 * ⚠ `setDependency`'s single-name door is not this function: it types its
 * target `Record<PropertyKey, unknown>` because a symbol name reaches it
 * untouched, and narrowing to `string` there would be false about symbols.
 */
export function storeDependency(
  target: Record<string, unknown>,
  key: string,
  value: unknown,
): void {
  // nosemgrep: unguarded-computed-key-write
  target[key] = value;
}

/**
 * THE read behind every `getDependency` the router hands to application code.
 *
 * ⚑ It asks the SLOT at call time. A reader holding the record itself keeps
 * answering from the one {@link clearDependencies} discarded.
 *
 * ⚠ The doors' writes do the opposite on purpose: `setDependency` captures the
 * record once, so a teardown mid-call sends its write to the discarded object
 * (#1859).
 */
export function readDependency<
  Dependencies extends DefaultDependencies,
  K extends keyof Dependencies,
>(store: DependenciesStore<Dependencies>, name: K): Dependencies[K] {
  return store.dependencies[name] as Dependencies[K];
}

/**
 * Empties the store by REPLACING its record — `reset()` and `dispose()` both
 * clear through here.
 *
 * ⚑ The replacement is `Object.create(null)`, the prototype
 * {@link storeDependency}'s plain assignment relies on.
 *
 * ⚠ Replaced, never emptied key by key: a door that captured the old record
 * mid-call (#1859) has to land its write in the discarded object.
 */
export function clearDependencies<Dependencies extends DefaultDependencies>(
  store: DependenciesStore<Dependencies>,
): void {
  store.dependencies = objectCreate(null) as Partial<Dependencies>;
}

/**
 * A fresh container of the store's entries — what `getAll()` and
 * `getCloneState().dependencies` hand out.
 *
 * ⚑ A SPREAD, not a write loop: a spread DEFINES each key, while a `[[Set]]` of
 * an ordinary name that `Object.prototype` happens to carry as an accessor
 * throws instead of storing (#1852).
 *
 * ⚑ `dropUnsafeKey` withholds `"__proto__"` (#1823 / #1957). On this
 * null-prototype record it is an ordinary key, but the spread re-defines it on
 * a normal object, which makes the container a prototype-swap primitive for any
 * consumer that merges it.
 *
 * ⚠ So a dependency literally named `__proto__` reaches neither hand-out, and
 * therefore no clone. `get("__proto__")` still answers.
 */
export function snapshotDependencies<Dependencies extends DefaultDependencies>(
  store: DependenciesStore<Dependencies>,
): Record<string, unknown> {
  return dropUnsafeKey({ ...(store.dependencies as Record<string, unknown>) });
}

export function createDependenciesStore<
  Dependencies extends DefaultDependencies = DefaultDependencies,
>(
  initialDependencies: Partial<Dependencies>,
  limits: Limits,
  diagnostics: DependencyDiagnostics,
): DependenciesStore<Dependencies> {
  const dependencies = objectCreate(null) as Partial<Dependencies>;

  // ⚑ `Object.keys`, and read ONCE (#1816 / #1823 / #1799).
  //
  // The walk is THE SAME ONE the judge uses — literally the same loop
  // (#1861), not merely the same spelling — and that is the point: a
  // `for…in` walk filtered with `Object.hasOwn` enumerates the same set for a
  // plain object but NOT for a Proxy — `for…in` asks `ownKeys` plus the
  // chain, `hasOwn` asks the `getOwnPropertyDescriptor` trap, and a bag that
  // answers those two differently gets a key past the copy loop that the
  // guard never judged. Measured on such a walk: a forbidden getter reaches
  // the store and runs. Walking `ownKeys` once leaves nothing for the two
  // halves to disagree about. It is also faster — measured −18 % at one key
  // and −25 % at twenty.
  //
  // Read ONCE: reading each key twice — the `!== undefined` test and the value
  // stored — admits a key on one value and STORES another. Neither shape needs
  // inheritance to fire: a Proxy is enough.
  //
  // ⚑ The walk itself lives in `ingestDependencies` (#1860 / #1861), the ONE
  // door every dependency-bag entry point shares (`DOORS` in
  // `dependency-door-parity-1860.test.ts` lists them) — and it judges
  // and copies in a SINGLE pass, so this is also the only enumeration of the
  // caller's bag a router construction performs. Two walks — the constructor's
  // guard, then this loop — let a `Proxy` whose `ownKeys` answers differently
  // between them install a key nobody judged.
  const source = initialDependencies as Record<string, unknown>;
  const target = dependencies as Record<string, unknown>;

  ingestDependencies(source, (key, value) => {
    storeDependency(target, key, value);
  });

  const store: DependenciesStore<Dependencies> = {
    dependencies,
    limits,
    diagnostics: freeze(diagnostics),
  };

  // ⚑ The slot and the object behind it, both. `dependenciesGetStore()` hands
  // out the live store, so without the seal a write there re-points every
  // door's reports. `dependencies` and `limits` are data, not references, and
  // stay as they are.
  //
  // ⚠ `writable: false` only THROWS in strict mode; a sloppy-mode write is
  // ignored instead.
  defineProperty(store, "diagnostics", {
    writable: false,
    configurable: false,
  });

  return store;
}
