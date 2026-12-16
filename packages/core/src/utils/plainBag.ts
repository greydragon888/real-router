// packages/core/src/utils/plainBag.ts
//
// The shape a door asks of a caller's bag before it reads one entry (#2243,
// #3275). `guards.ts` and `RouterError.ts` both ask it, and `guards.ts` imports
// `RouterError.ts`, so the predicate lives in neither.

/** Captured at module load, for the reason `guards.ts` states over its own (#1971). */
const getPrototypeOf = Object.getPrototypeOf;
const ObjectCtor = Object;

/**
 * Is this a plain bag — an object whose own enumerable keys are the caller's,
 * rather than indices or an instance's fields?
 *
 * It is asked by `guardDependencyShape` for a dependency bag,
 * `assertExtensionsShape` for `extendRouter` and
 * `RouterError#setAdditionalFields` for an error's custom fields;
 * `plain-bag-door-parity-2243.test.ts` holds that list to this function's
 * calls. Each renders its own refusal; the PREDICATE is shared, because the
 * reasoning below has one open hole and two copies of it would be two places
 * to close.
 */
export function isPlainBag(bag: unknown): boolean {
  // ⚑ `Array.isArray` BEFORE the prototype read, and it is the only term here a
  // `Proxy` cannot answer for (#2282). The read below asks the target through a
  // trap the caller may write, so one `getPrototypeOf` lie walks an array — and
  // its INDICES, which `extendRouter` then copies onto the router — past a gate
  // that refuses the same array bare. `IsArray` unwraps proxies to the target,
  // so it survives the lie. Spelled raw, matching `guardRouteStructure`'s
  // "non-array object" check in `guards.ts`.
  if (!bag || typeof bag !== "object" || Array.isArray(bag)) {
    return false;
  }

  // ⚑ The PROTOTYPE, not `bag.constructor` (#1858). `constructor` is an
  // ordinary dependency name — `set("constructor", v)` stores it and `has`/`get`
  // agree — so a predicate reading it back depends on a name the CALLER
  // controls, and `cloneRouter` re-guards the bag it rebuilds. Such a predicate
  // is forgeable both ways: `Object.assign(Object.create(null),
  // { constructor: Object })` would pass it while a bare `Object.create(null)`
  // would not, so it admits neither exactly the plain objects nor exactly the
  // others.
  //
  // The instance is what the caller writes to; the PROTOTYPE is not, so asking
  // it the same question is out of reach of an ordinary dependency name.
  //
  // `null` is admitted deliberately: `Object.create(null)` is a plain bag with
  // no prototype to inherit through, and the dependency store itself is built
  // that way. Refusing it was an accident of the old spelling.
  //
  // ⚠ The two rows above are the INTENDED differences, not the only ones.
  // "Differs on exactly two rows and agrees on the rest" holds over ten
  // hand-picked shapes and is false over the family. The others:
  //
  //   Object.setPrototypeOf([1, 2], null)              refused -> ACCEPTED
  //   array / Map / class instance whose OWN
  //     `constructor` is forged to `Object`            accepted -> REFUSED
  //   Proxy answering `get` and `getPrototypeOf`
  //     inconsistently                                 moves in BOTH directions
  //
  // The middle row is a tightening and the top one is harmless (only own
  // enumerable string keys are ever copied), but none of them was intended, and
  // a comment that under-reports its own blast radius is worse than one that
  // says nothing. What the change really does is move the caller-controlled lie
  // from the `get` trap to the `getPrototypeOf` trap.
  //
  // ⚠ This predicate DISAGREES with its sibling: `engine/validation/route-batch`
  // asks `proto !== Object.prototype && proto !== null` for the same question
  // about route objects, so `Object.create({ … })` is a plain object here and is
  // not one there. Deliberate, and it is the reason the sibling's spelling was
  // not reused: it would refuse the bag #1799 / #1823 need to REACH the copy
  // loop, where an inherited key is dropped rather than the bag rejected. If the
  // two are ever unified, that is the constraint to unify around.
  //
  // ⚠ A `Proxy` decides what this read returns, so the predicate is not
  // proxy-proof and must not be documented as one. `Array.isArray` above closes
  // the one admitted shape that CARRIES a consequence — own keys that are
  // indices. Measured, the same lie also admits a class instance, a `Map` and a
  // `Date`: the last two have no own enumerable keys, so nothing is copied, and
  // the first carries names its own author declared.
  //
  // ⚠ `getPrototypeOf` and `Object` are both captured; `Object.prototype` needs
  // no capture — it is `writable: false, configurable: false`, and neither
  // `Reflect.setPrototypeOf` nor `__proto__` assignment can move it. But the
  // read below is `proto.constructor`, which resolves through
  // `Object.prototype.constructor` — writable, configurable, and NOT closeable
  // without comparing prototype identity, which the paragraph above rules out.
  // Re-point it and every plain bag is refused. That hole is open, in both this
  // spelling and the one it replaced, and it is stated here rather than left for
  // the next reader to find.
  const proto = getPrototypeOf(bag) as { constructor?: unknown } | null;

  return proto === null || proto.constructor === ObjectCtor;
}

/**
 * How to name a refused argument. `typeof` alone answers `"object"` for an array
 * and for a class instance — the two shapes whose caller most needs to hear WHY,
 * since they did pass an object.
 */
export function shapeOf(value: unknown): string {
  if (value === null) {
    return "null";
  }

  return typeof value === "object" ? "a non-plain object" : typeof value;
}
