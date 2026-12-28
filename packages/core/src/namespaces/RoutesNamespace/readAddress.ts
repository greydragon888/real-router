// packages/core/src/namespaces/RoutesNamespace/readAddress.ts

import { errorCodes } from "../../constants";
import { perBuild } from "../../perBuild";
import { markThrownError, RouterError } from "../../RouterError";

import type { State } from "../../types";

/** An address read once: the state it matches, or what reading it threw. */
export interface AddressReading {
  readonly state: State | undefined;
  readonly thrown: AddressRefusal | undefined;
}

/** Why an address leads to no navigation. Boxed: a codec may throw `undefined`. */
export interface AddressRefusal {
  readonly error: unknown;
}

/**
 * An address whose reading gave no route's state: refused, or matched by no
 * route. A door hands it to `RouterInternals.navigateToState` in a state's
 * place.
 */
export interface UnresolvedAddress {
  readonly path: string;
  readonly refusal: AddressRefusal | undefined;
}

/**
 * The addresses {@link unresolvedAddress} made. Membership tells one from the
 * State a plugin hands the same door without reading that State, whose reads
 * are application code.
 */
const unresolved = perBuild("unresolvedAddresses", new WeakSet<object>());

/**
 * Reads the address a door brings: `start()` and `PluginApi.readPath`. A throw
 * is captured, and {@link refusalOf} decides what it ends in.
 */
export function readAddress(
  match: (path: string) => State | undefined,
  path: string,
): AddressReading {
  try {
    return { state: match(path), thrown: undefined };
  } catch (error: unknown) {
    return { state: undefined, thrown: { error } };
  }
}

/**
 * What refuses a reading: the throw, or `ROUTE_NOT_FOUND` when no route matches
 * and the router shows no not-found page. `undefined` when a route's state or
 * the not-found page answers the address.
 */
export function refusalOf(
  reading: AddressReading,
  allowNotFound: boolean,
  path: string,
): AddressRefusal | undefined {
  if (reading.state !== undefined || reading.thrown !== undefined) {
    return reading.thrown;
  }

  return allowNotFound
    ? undefined
    : {
        error: markThrownError(
          new RouterError(errorCodes.ROUTE_NOT_FOUND, { path }),
        ),
      };
}

export function unresolvedAddress(
  path: string,
  refusal: AddressRefusal | undefined,
): UnresolvedAddress {
  const address: UnresolvedAddress = { path, refusal };

  unresolved.add(address);

  return address;
}

export function isUnresolvedAddress(
  target: State | UnresolvedAddress,
): target is UnresolvedAddress {
  return unresolved.has(target);
}
