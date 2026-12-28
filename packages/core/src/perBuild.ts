// packages/core/src/perBuild.ts

/**
 * What the copies of one build of core hold in common.
 *
 * One page or one process can load this package twice though it is installed
 * once: Vite's dev server pre-bundles the root entry and serves a subpath an
 * adapter imports as it is, and Node loads one file for `import` and another
 * for `require`. Core knows a router, a codec's answer or a navigation's end by
 * the identity of an object, so the collections it keeps them in are one per
 * BUILD: the first copy to load puts its own on `globalThis`, and every later
 * copy takes them from there.
 *
 * ⚑ A build is the version AND a fingerprint of the sources
 * (`scripts/build-name.mjs`), which the bundler writes in: a copy reads what
 * another one wrote, so the two have to agree on its shape. Copies of two builds
 * share nothing, and so do copies run from the sources, which name no build.
 *
 * ⚠ Any code on the page can reach what is kept here.
 */

/** Captured at module load: it decides what `instanceof` answers. */
const { getPrototypeOf } = Reflect;
const ordinaryHasInstance = Function.prototype[Symbol.hasInstance];

declare const __CORE_BUILD__: string | undefined;

const build =
  typeof __CORE_BUILD__ === "undefined" ? undefined : __CORE_BUILD__;

const values = adoptValues();

/**
 * The values this build keeps. A global object that is not extensible leaves
 * each copy with its own.
 */
function adoptValues(): Map<string, unknown> {
  const own = new Map<string, unknown>();

  if (build === undefined) {
    return own;
  }

  const key = Symbol.for(`@real-router/core@${build}`);
  const present = (globalThis as Record<symbol, unknown>)[key];

  if (present !== undefined) {
    return present as Map<string, unknown>;
  }

  Reflect.defineProperty(globalThis, key, { value: own });

  return own;
}

/**
 * The value every copy of this build knows as `name`: `own` of the first copy
 * to ask for it.
 */
export function perBuild<Value extends object | symbol>(
  name: string,
  own: Value,
): Value {
  const present = values.get(name);

  if (present !== undefined) {
    return present as Value;
  }

  values.set(name, own);

  return own;
}

/** This build: one symbol for all its copies, whose description names it. */
export const BUILD: symbol = perBuild(
  "build",
  Symbol(build ?? "a source checkout"),
);

/**
 * A base for one class of core, so that `instanceof` gives one answer whichever
 * copy's class it is asked of. A class that extends the base itself answers for
 * the bases of all copies, so a base takes one class; any other, a subclass for
 * one, answers as the platform does.
 *
 * ⚠ Each copy extends a base of its own. Two copies can be compiled to different
 * syntax, and a class compiled to a function cannot extend one that is not.
 *
 * ⚠ The copies share the prototypes, and weakly: a class holds the scope of its
 * module, and a development server can load core anew on every save.
 *
 * ⚠ `Symbol.hasInstance` is put on the base and not written in the class: a
 * static method under a computed key makes some minifiers keep what the class
 * refers to in a bundle that never uses the class, and compiled to ES5 it is an
 * assignment, which throws.
 */
export function perBuildBase<Base extends abstract new () => object>(
  name: string,
  own: Base,
): Base {
  const prototypes = perBuild(name, new WeakSet<object>());

  function hasInstance(this: object, value: unknown): boolean {
    if (ordinaryHasInstance.call(this, value)) {
      return true;
    }

    if (getPrototypeOf(this) !== own) {
      return false;
    }

    // The platform's walk again, with a set in place of the one prototype. A
    // value that is not an object is walked as its wrapper, no instance either.
    let link = new Object(value) as object | null;

    while (link !== null && !prototypes.has(link)) {
      link = getPrototypeOf(link);
    }

    return link !== null;
  }

  prototypes.add(own.prototype as object);
  Object.defineProperty(own, Symbol.hasInstance, { value: hasInstance });

  return own;
}
