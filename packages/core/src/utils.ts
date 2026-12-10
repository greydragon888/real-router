/**
 * Subpath export: core's own DISCIPLINE primitives.
 *
 * ⚑ This is not "core's utils" and deliberately does not grow into one. It
 * carries core's own DISCIPLINE primitives — the rules a plugin has to obey for
 * the same reason core does, published so there is one implementation rather
 * than one per package. A candidate earns its place by being such a rule, not
 * by being useful.
 *
 * **INGESTION (#1852)** — a bag handed in contributes DATA, and nothing else. No
 * trap, no accessor, no inherited member of it — and no accessor an application
 * put on the DESTINATION's prototype chain — may change what ends up stored.
 *
 * The router obeys that rule at every write of its own — the set is DERIVED by
 * `tests/functional/computed-key-write-authority-1852.test.ts`, not listed here,
 * so no count in prose can go stale against it. Why a PLUGIN has to obey it too
 * is the README's "Ingestion primitives" section, which owns that explanation —
 * pointed at rather than restated, because a rule with two homes goes stale in
 * one of them.
 *
 * ⚠ What that section does not carry is the measured blast radius, and the two
 * shipped plugins fail DIFFERENTLY on one and the same input:
 * `persistent-params` loses a key from the URL with no error at all, while
 * `search-schema` throws out of the navigation.
 *
 * **Why it is published rather than copied.** A copy per package is exactly how
 * this class acquired its earlier partial fixes — #855, #1191 and #1788 each
 * special-cased the literal `"__proto__"` in one file, none of them closed the
 * class, and all three had to be replaced here. The primitive ships once.
 *
 * ⚠ **Why the plugins cannot just use `Object.create(null)` instead.** They can,
 * semantically: a plugin's record never escapes — core copies it into a bag of
 * its own, so a prototype-less one does not reach `state.params` (measured).
 * What stops it is the price. V8 keeps such an object in dictionary mode, so the
 * cost lands on every later READ: measured end-to-end, `buildPath` through
 * `persistent-params` went **+19.5 %**, the same shape the same change measures
 * inside core — the figures are in `putField`'s docblock and are not repeated
 * here, because a number repeated is a number that goes stale in more than one
 * place. `putField` asks the chain once and pays only
 * where it answers.
 *
 * ⚠ No SSR helper belongs here: SSR-specific content lives in
 * `@real-router/ssr-utils` (#1543). This subpath holds core's own discipline,
 * applied inside core first.
 *
 * ⚠ **Nothing written in THIS file reaches a consumer.** A re-export's docblock
 * is not emitted — `dist/esm/utils.d.mts` is the re-export lines and nothing
 * else — while the declaration sites' own docblocks ship in full. So a contract
 * a plugin has to obey belongs where the function is DECLARED; what belongs
 * here is why the subpath carries the entry at all.
 */

export { copyFields, putField } from "./utils/ingest";

/**
 * **ADOPT (#2187)** — the read twin of the write rule above: judge the caller's
 * SHAPE, copy its VALUES. A bag handed in may answer twice, so the read a
 * validator judges and the read the consumer stores have to be the same read;
 * a copy is what makes them one.
 *
 * Carried here because a plugin faces that where core does — at a bag it did
 * not build. What comes back BY REFERENCE, and why a caller without a
 * validating door below it has to refuse such a value rather than write to it,
 * is stated at the declaration, which is the copy that ships.
 */
export { adoptChannel } from "./helpers";

/**
 * **HAND-OUT (#1960 / #1964)** — an error a package THREW is not the thrower's to
 * keep mutable. One instance reaches every consumer of a dispatch — measured on
 * `onTransitionError`, the same object is handed to every plugin hook — so an
 * in-place write by one of them rewrites what the next one reads.
 *
 * Published because the three doors that reject from OUTSIDE core (a `usePlugin`
 * after start, an unmatched popstate, a Navigation API rollback) need the rule
 * core applies to its own throws, and an inline `Object.freeze` per site would
 * put the reason in three places.
 *
 * ⚠ Only for an error the caller CONSTRUCTED. Freezing a foreign error on the
 * way through is the hazard, not the fix — the same boundary core's own use of
 * it observes.
 */
export { freezeThrownError } from "./RouterError";

/**
 * **REFUSAL (#2487)** — a refusal opens with a bracketed pointer naming the call
 * the caller made, and that pointer is an address a reader follows into their own
 * code and into the wiki. A head written once per THROW drifts — #2456, #2459,
 * #2399, #2461, #2477.
 *
 * Published because the plugin raises refusals a consumer reads the same way core
 * does, and a head written per throw is what drifted. Why the head is bound once
 * per door, and why the raiser returns rather than throws, is stated at the
 * declaration — the copy that ships.
 */
export { internalDefect, raiser } from "./RouterError";

/**
 * **THENABLE (#3109)** — a callback may return a thenable whatever its type
 * declares, and its rejection is the callback failing. The rule: read `then`
 * once, settle a promise of your own through the function read, and report
 * the rejection where the callback's synchronous throw is reported.
 *
 * Published because a plugin calls application code where core does — hooks,
 * loaders, schemas — and inspects what it returns by this function alone;
 * `thenable-layout-authority-3110.test.ts` holds that layout. What the
 * function reads and answers is stated at the declaration, the copy that ships.
 */
export { adoptThenable } from "./utils/thenable";

/**
 * **UNAWAITED (#3196)** — a promise handed to the application is either awaited
 * or dropped, and a dropped rejection core does not expect is a fault someone
 * has to see. The rule: the promise never reaches the platform as unhandled,
 * and its rejection is logged only when nothing subscribed to it.
 *
 * Published because a package hands out promises of its own — its refusals, an
 * `async` body — and a copy of `start()`'s net is how the policy drifts from
 * core's. `start()` calls this function; what counts as a subscription, and
 * which promises it must not wrap, is stated at the declaration.
 */
export { reportUnawaited } from "./utils/reportUnhandled";

/**
 * **EXPECTED (#3196)** — one answer to "is this rejection a fault?", which every
 * net of core asks. Published as a function, not as the codes it reads: a
 * package composes its own "expected" from it rather than copying a list, and
 * the code set stays core's to change.
 */
export { isExpectedRejection } from "./namespaces/NavigationNamespace/constants";
