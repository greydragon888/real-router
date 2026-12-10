// packages/core/src/channels/modeGate.ts

import { EMPTY_SEARCH } from "../constants";
import { putField } from "../utils/ingest";

import type { SearchParams } from "../types";

const objectEntries = Object.entries;

// ⚑ Captured at module load, for the reason `helpers.ts` states over its own
// three: a guarantee is only as strong as the intrinsic it reads WHEN IT RUNS,
// and an application can re-point `Object.freeze` after boot. Measured with the
// global neutered: this site handed back an UNFROZEN `state.search`, and the
// cell that pins the capture next door stayed green because its arc gets
// `search` from the channel merge, whose freeze was already captured (#1928
// walked the level above and found this one).
const freeze = Object.freeze;

/**
 * The mode gate (#1575): the query channel restricted to the key names the
 * active `queryParamsMode` will actually PRINT.
 *
 * Under `loose` the build prints undeclared keys too, so the whole bag is
 * admitted and the caller skips this entirely (`admitsUndeclaredQuery()`).
 * The premise has an exception, which `INVARIANTS.md` canonicalize #6 names
 * (#2892).
 * Under `default` / `strict` the build prints declared names only — so an
 * undeclared key that survived into `state.search` here could never appear in
 * `state.path`, and the two channels of one state would disagree. Filtering at
 * the merge, on BOTH directions, keeps such a NAME out. It reads names, not
 * values: a value the query format prints as no key, and a key the route's
 * `encodeParams` leaves out, pass it (`INVARIANTS.md` makeState #6).
 *
 * A DROP, not a move: the key does not migrate to `state.params` (that would
 * re-create the channel ambiguity #1553 is about) — it simply is not state.
 * `validation-plugin` reports the drop; bare core is silent by the same
 * always-on-fixes / opt-in-diagnoses split as the channel guard.
 *
 * Returns the input bag unchanged when nothing is dropped, so the common case
 * (a route whose query keys are all declared) allocates nothing.
 *
 * ⚠ `printedNames` is the route's declarations AS PRINTED — path-slot
 * collisions LEFT IN (#1932). Handed the channel-OWNERSHIP registry instead,
 * this gate drops the query twin of `/items/:id?id`, a name the build prints:
 * the one shape where the two lists disagree is the one where filtering by the
 * wrong one drops a printed name.
 *
 * ⚑ The write goes through `putField` (#1852), and neither argument for
 * omitting a guard holds — worth recording, because each is plausible and
 * neither names the hazard.
 *
 * Reachability ("no foreign input can get here") is refuted directly: the
 * upstream copy it trusts has a hole, and through that hole this line is
 * reached. Ownership ("every bag this gate is handed is one core BUILT")
 * survives that refutation and is true —
 * `pipeline/canonicalize` passes the output of `mergeQueryChannel`, and every one
 * of its exits is core's own object. What ownership does NOT survive is the
 * ambient prototype: whose bag the SOURCE is says nothing about what
 * `Object.prototype` carries under the name being written, and the accumulator
 * here is a plain `{}` whatever the source was. Measured on a `?page` route with
 * an ambient accessor: `navigate` rejected with a `TypeError` from this line.
 *
 * ⚠ So the general lesson stands, one level deeper than the obvious reading. A
 * claim about who OWNS the source object survives a hole upstream where a claim about
 * REACH does not — but neither one licenses a plain store under a key the author
 * did not choose, because the destination's chain is the third party to the
 * argument and belongs to the application.
 *
 * @internal
 */
export function admittedSearch<S extends SearchParams>(
  search: S,
  printedNames: readonly string[],
  onDropped?: (key: string) => void,
): S {
  let admitted: Record<string, unknown> | undefined;
  let dropped = false;

  // `Object.entries` (own enumerable only) rather than `for…in` + `Object.hasOwn`
  // — the same idiom the deleted `separateChannels` used, and it keeps the guard branch
  // out of the file instead of leaving one no test can reach.
  for (const [key, value] of objectEntries(search)) {
    if (printedNames.includes(key)) {
      admitted ??= {};
      // ⚑ The key is one the ROUTE declares with `?`, so it is exactly the kind
      // of ordinary name an application puts on `Object.prototype` (#1852).
      // Measured on a plain `?page` route with an ambient accessor: `navigate`
      // rejected with `TypeError: Cannot set property page …` from this line.
      putField(admitted, key, value);
    } else {
      dropped = true;
      // The drop is silent in bare core. Reported from HERE rather than
      // re-derived by the caller so the report can never disagree with what
      // was actually dropped, and so the scan happens once. `canonicalize`
      // supplies the callback, and it reports only while something listens to
      // the drop kind.
      onDropped?.(key);
    }
  }

  if (!dropped) {
    return search;
  }

  // Frozen, because this is the ONLY branch that hands back a bag the caller did
  // not already freeze: `search` arrives frozen from `mergeQueryChannel`, and the
  // no-drop branch returns it untouched. Nothing downstream re-merges or
  // re-freezes the query channel (`materialize` publishes it as it receives
  // it), so on the drop path this freeze is the one that keeps `state.search`
  // frozen.
  return freeze(admitted ?? EMPTY_SEARCH) as S;
}
