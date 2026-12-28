// packages/core/src/RouterError.ts

import { errorCodes, UNSAFE_KEY } from "./constants";
import { recordConstruction } from "./navigationEnds";
import { perBuildBase } from "./perBuild";
import { putField } from "./utils/ingest";
import { isPlainBag, shapeOf } from "./utils/plainBag";

/** Captured like the deciding seven, but this one BUILDS the guarantee (#2073). */
const freeze = Object.freeze;

const objectEntries = Object.entries;
const objectValues = Object.values;

// ⚑ Captured at module load, for the reason `helpers.ts` states over its own
// three: an application can re-point an intrinsic after boot. `hasOwn` gates a
// PUBLIC read (#1829), and `getOwnPropertyDescriptor` and `isExtensible` decide
// which writes `setCode`, `setErrorInstance` and `setAdditionalFields` refuse
// (#3275).
//
// ⚠ The built-ins `setAdditionalFields` calls in both its checking pass and its
// writing pass — `Set#has`, the array iterator — are looked up when they run,
// and one re-pointed after boot can answer the two passes differently, so the
// call can throw having written. That input is unsupported: `Set#has` and the
// iterator are outside what `captured-intrinsics-authority-1971.test.ts` makes
// a module capture.
const hasOwn = Object.hasOwn;
const getOwnPropertyDescriptor = Object.getOwnPropertyDescriptor;
const isExtensible = Object.isExtensible;

// Pre-compute Set of error code values for O(1) lookup in setCode()
// This avoids creating array and doing linear search on every setCode() call
const errorCodeValues = new Set(objectValues(errorCodes));

// Reserved built-in properties - throw error if user tries to set these
const reservedProperties = new Set(["code", "segment", "path"]);

// Reserved method names - silently ignore attempts to overwrite these
const reservedMethods = new Set([
  "setCode",
  "setErrorInstance",
  "setAdditionalFields",
  "hasField",
  "getField",
  "toJSON",
]);

/** Whether a custom-field loop writes `key` rather than skipping it. */
const writesField = (key: string): boolean =>
  key !== UNSAFE_KEY && !reservedMethods.has(key);

/**
 * Why `putField(error, key, …)` would refuse to write `key`, or `undefined`
 * when it writes it (#3275). `putField` assigns to an own key and to a key the
 * chain lacks, and defines an own key over an inherited one: an assignment
 * fails on an own data key that is not writable and on an own accessor without
 * a setter, and creating a key fails, by either branch, on an error that is
 * not extensible.
 *
 * ⚠ The descriptor's OWN fields only. It inherits from `Object.prototype`, so
 * `writable` read off an accessor's descriptor, or `set` off a data one, would
 * answer whatever `Object.prototype` holds under that name.
 */
function refusedWrite(error: RouterError, key: string): string | undefined {
  const slot = getOwnPropertyDescriptor(error, key);

  if (slot === undefined) {
    return isExtensible(error) ? undefined : "the error is not extensible";
  }

  const writable = hasOwn(slot, "set")
    ? slot.set !== undefined
    : slot.writable === true;

  return writable ? undefined : "it is read-only";
}

/**
 * Refuses `key` with the reason `refusedWrite` gives. A mutator asks this of
 * every key it writes before it writes the first, and writes each through
 * `putField`, the write `refusedWrite` judges (#3275).
 */
function assertWritable(at: Raiser, error: RouterError, key: string): void {
  const refusal = refusedWrite(error, key);

  if (refusal !== undefined) {
    throw at.type`Cannot set property "${key}": ${refusal}`;
  }
}

/**
 * Mark a `RouterError` at the moment it stops being core's to change — the
 * throw — as one core built: `navigationEnds.ts` keeps a navigation's end only
 * when core built it.
 *
 * ⚑ The error stays open. A platform tool writes into an error it handles —
 * Node's `fetch` captures a stack trace onto the reason of an aborted signal,
 * Bluebird's long stack traces define `stack` and add a flag on a rejection
 * value — and throws on an error that is not extensible (#2775).
 *
 * ⚠ Only for errors core CONSTRUCTED. A re-thrown foreign error is not marked:
 * `isNavigationEnd` tells a value core built from one the application handed in.
 */
export function markThrownError<E extends RouterError>(error: E): E {
  recordConstruction(error);

  return error;
}

/**
 * Returns `error` unchanged.
 *
 * @deprecated A `RouterError` the router hands out stays open, so an error
 * needs nothing before it is thrown: throw the one you built.
 */
export function freezeThrownError<E extends RouterError>(error: E): E {
  return error;
}

/**
 * Lock the fields of a `RouterError` every router in the process shares — one
 * of the cached errors core rejects with — and leave the object open.
 *
 * ⚑ A field core wrote refuses a write, so a write to `code` cannot reach every
 * consumer in the process, across routers and SSR requests (#1606). `stack` and
 * extensibility stay, for the tools `markThrownError` names; an addition to a
 * shared error is read by every later consumer of it.
 *
 * Its callers run while core's modules are evaluated, so the intrinsics it
 * reads are the ones in place when core loads.
 */
export function lockSharedError(error: RouterError): void {
  for (const key of Reflect.ownKeys(error)) {
    // V8 installs `stack` as an own accessor, and a tool redefines it.
    if (key !== "stack") {
      Object.defineProperty(error, key, {
        writable: false,
        configurable: false,
      });
    }
  }
}

const RouterErrorBase = perBuildBase(
  "RouterError",
  class extends Error {},
) as ErrorConstructor;

export class RouterError extends RouterErrorBase {
  [key: string]: unknown;

  // Using public properties to ensure structural compatibility
  // with the `RouterError` interface in `types/base.ts`
  readonly segment: string | undefined;
  readonly path: string | undefined;

  // Note: code appears to be writable but setCode() should be used
  // to properly update both code and message together
  code: string;

  /**
   * Creates a new RouterError instance.
   *
   * The options object accepts built-in fields (message, segment, path)
   * and any additional custom fields, which will all be attached to the error instance.
   *
   * @param code - The error code (e.g., "ROUTE_NOT_FOUND", "CANNOT_ACTIVATE")
   * @param options - Optional configuration object
   * @param options.message - Custom error message (defaults to code if not provided)
   * @param options.segment - The route segment where the error occurred
   * @param options.path - The full path where the error occurred
   *
   * @example
   * ```typescript
   * // Basic error
   * const err1 = new RouterError("ROUTE_NOT_FOUND");
   *
   * // Error with custom message
   * const err2 = new RouterError("ERR", { message: "Something went wrong" });
   *
   * // Error with context and custom fields
   * const err3 = new RouterError("CANNOT_ACTIVATE", {
   *   message: "Insufficient permissions",
   *   segment: "admin",
   *   path: "/admin/users",
   *   userId: "123"  // custom field
   * });
   * ```
   */
  constructor(
    code: string,
    {
      message,
      segment,
      path,
      ...rest
    }: {
      [key: string]: unknown;
      message?: string | undefined;
      segment?: string | undefined;
      path?: string | undefined;
    } = {},
  ) {
    super(message ?? code);

    // Subclasses don't auto-set `name`; without this `error.name` inherits
    // "Error", breaking `error.name === "RouterError"` checks at catch sites that
    // can't `instanceof` across bundle boundaries.
    this.name = "RouterError";

    this.code = code;
    this.segment = segment;
    this.path = path;

    // Assign custom fields, checking reserved properties and filtering out reserved method names
    // Issue #39: Throw for reserved properties to match setAdditionalFields behavior
    for (const [key, value] of objectEntries(rest)) {
      if (reservedProperties.has(key)) {
        throw atRouterError.type`Cannot set reserved property "${key}"`;
      }

      // ⚑ `UNSAFE_KEY` skipped for the reason the state channels give (#1852):
      // this instance is a container core hands out and `toJSON` serializes, so
      // an own `"__proto__"` on it is a prototype-swap primitive for whoever
      // merges or re-parses the error — an options bag parsed from JSON would
      // carry the key into `JSON.stringify(err)`.
      //
      // ⚠ Plain assignment is the alternative that looks equivalent and is
      // worse than losing the key: measured, `new RouterError("X", bag)` swaps
      // the INSTANCE's prototype and `instanceof RouterError` answers `false`.
      // `putField` keeps the instance intact; the skip keeps the key off a
      // container someone will merge.
      if (writesField(key)) {
        // ⚑ `putField` (#1852). The target is `this`, whose chain runs
        // `RouterError.prototype → Error.prototype → Object.prototype`, and the
        // key comes from the caller's bag. `reservedProperties` / `reservedMethods`
        // above filter by NAME and therefore cannot see an ambient one: measured,
        // an accessor under a custom field name threw out of the constructor,
        // and a setter left the field non-own while reading back the hijacked
        // value.
        putField(this as unknown as Record<string, unknown>, key, value);
      }
    }
  }

  /**
   * Updates the error code and conditionally updates the message.
   *
   * If the current message is one of the standard error code values
   * (e.g., "ROUTE_NOT_FOUND", "SAME_STATES"), it will be replaced with the new code.
   * This allows keeping error messages in sync with codes when using standard error codes.
   *
   * If the message is custom (not a standard error code), it will be preserved.
   *
   * Both fields are checked before either is written: the call throws
   * `TypeError`, having written nothing, when the error does not take a write
   * to `code`, or to a `message` it would replace — a field core locked on a
   * shared error, for one.
   *
   * @param newCode - The new error code to set
   * @throws {TypeError} If the error does not take a write to a field the call writes
   *
   * @example
   * // Message follows code (standard error code as message)
   * const err = new RouterError("ROUTE_NOT_FOUND", { message: "ROUTE_NOT_FOUND" });
   * err.setCode("CUSTOM_ERROR"); // message becomes "CUSTOM_ERROR"
   *
   * @example
   * // Custom message is preserved
   * const err = new RouterError("ERR", { message: "Custom error message" });
   * err.setCode("NEW_CODE"); // message stays "Custom error message"
   */
  setCode(newCode: string): void {
    // Only update message if it's a standard error code value (not a custom message)
    const rewritesMessage = errorCodeValues.has(this.message);

    // Both slots are judged before either is written (#3275).
    assertWritable(atSetCode, this, "code");

    if (rewritesMessage) {
      assertWritable(atSetCode, this, "message");
    }

    const target = this as unknown as Record<string, unknown>;

    putField(target, "code", newCode);

    if (rewritesMessage) {
      putField(target, "message", newCode);
    }
  }

  /**
   * Copies properties from another Error instance to this RouterError.
   *
   * This method updates the message, cause, and stack trace from the provided error.
   * Useful for wrapping native errors while preserving error context.
   *
   * The three are read from `err`, and checked, before the first is written:
   * the call throws, having written nothing, when a read of `err` throws, or
   * with `TypeError` when this error does not take a write to one of them — a
   * field core locked on a shared error, a `cause` a non-extensible error
   * cannot add.
   *
   * @param err - The Error instance to copy properties from
   * @throws {TypeError} If err is null or undefined
   * @throws {TypeError} If the error does not take a write to `message`, `cause` or `stack`
   *
   * @example
   * ```typescript
   * const routerErr = new RouterError("TRANSITION_ERR");
   * try {
   *   // some operation that might fail
   * } catch (nativeErr) {
   *   routerErr.setErrorInstance(nativeErr);
   *   throw routerErr;
   * }
   * ```
   */
  setErrorInstance(err: Error): void {
    // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition
    if (!err) {
      throw atSetErrorInstance.type`err parameter is required and must be an Error instance`;
    }

    // The foreign error is read before any slot is judged, so none of its code
    // runs between the checks and the writes (#3275).
    const { message, cause } = err;
    const stack = err.stack ?? "";

    assertWritable(atSetErrorInstance, this, "message");
    assertWritable(atSetErrorInstance, this, "cause");
    assertWritable(atSetErrorInstance, this, "stack");

    const target = this as unknown as Record<string, unknown>;

    putField(target, "message", message);
    // ⚑ `cause` is not an own slot from construction — this class passes the
    // `Error` constructor no `cause` — so this write can meet the chain (#2142).
    // ⚠ Measured on the plain form: an ambient `Object.prototype.cause` setter
    // took the value and left `cause` absent, and a getter-only one made this
    // line THROW — from inside the method that wraps a native failure into the
    // router's own error, so the throw would replace the error being reported.
    putField(target, "cause", cause);
    putField(target, "stack", stack);
  }

  /**
   * Adds custom fields to the error object.
   *
   * This method allows attaching arbitrary data to the error for debugging or logging purposes.
   * All fields become accessible as properties on the error instance and are included in JSON serialization.
   *
   * Reserved method names (setCode, setErrorInstance, setAdditionalFields, hasField, getField, toJSON)
   * are automatically filtered out to prevent accidental overwriting of class methods.
   *
   * Every field is checked before the first is written: the call throws
   * `TypeError`, having written nothing, when a key is reserved (`code`,
   * `segment`, `path`) or names a field the error does not take a write to — a
   * field core locked on a shared error, a getter-only field of its own, a new
   * key on an error that is not extensible. Before any field, it throws
   * `TypeError` when `fields` is not a plain object — an array, a string, a
   * class instance, `null`.
   *
   * @param fields - Object containing custom fields to add to the error
   * @throws {TypeError} If `fields` is not a plain object, a key is reserved, or the error does not take a write to it
   *
   * @example
   * ```typescript
   * const err = new RouterError("CANNOT_ACTIVATE");
   * err.setAdditionalFields({
   *   userId: "123",
   *   attemptedRoute: "/admin",
   *   reason: "insufficient permissions"
   * });
   *
   * console.log(err.userId); // "123"
   * console.log(JSON.stringify(err)); // includes all custom fields
   * ```
   */
  setAdditionalFields(fields: Record<string, unknown>): void {
    // A string's or an array's own keys are indices, and a class instance's are
    // its class's fields: none of them names a field the caller chose (#3275).
    if (!isPlainBag(fields)) {
      throw atSetAdditionalFields.type`fields must be a plain object, got ${shapeOf(
        fields,
      )}`;
    }

    const entries = objectEntries(fields);

    // ⚑ Every key is judged before the first write, so a call this method
    // refuses has written nothing (#3275). A reserved name refuses the bag
    // whatever else it holds, before the error is asked about any key.
    for (const [key] of entries) {
      if (reservedProperties.has(key)) {
        throw atSetAdditionalFields.type`Cannot set reserved property "${key}"`;
      }
    }

    for (const [key] of entries) {
      if (writesField(key)) {
        assertWritable(atSetAdditionalFields, this, key);
      }
    }

    // ⚑ `UNSAFE_KEY` skipped, and `putField` rather than assignment, for the
    // reasons the constructor's own field loop states (#1852). Not restated
    // here — one mechanism, one explanation.
    for (const [key, value] of entries) {
      if (writesField(key)) {
        putField(this as unknown as Record<string, unknown>, key, value);
      }
    }
  }

  /**
   * Checks if a custom field exists on the error object.
   *
   * This method checks for both custom fields added via setAdditionalFields()
   * and built-in fields (code, message, segment, etc.).
   *
   * @param key - The field name to check
   * @returns `true` if the field exists, `false` otherwise
   *
   * @example
   * ```typescript
   * const err = new RouterError("ROUTE_NOT_FOUND", {
   *   segment: "users",
   *   path: "/users/7",
   * });
   * err.setAdditionalFields({ userId: "123" });
   *
   * err.hasField("code");    // true
   * err.hasField("segment"); // true
   * err.hasField("path");    // true
   * err.hasField("userId");  // true
   * err.hasField("unknown"); // false
   * ```
   */
  hasField(key: string): boolean {
    // ⚑ `hasOwn`, not `in` (#1829). `in` walks the prototype chain, so this
    // answered `true` for `Object.prototype`'s twelve members and for the
    // class's own six methods — eighteen names for an error carrying ONE field
    // and `toString` / `constructor` are ordinary strings arriving from a config
    // key, a route param name or a serialized payload.
    //
    // ⚠ NOT `toJSON`'s `excludeKeys`, which the issue proposed. Measured against
    // the docstring above: that set excludes `code`, `segment` and `path`,
    // which this method documents as answering `true`. The two functions ask
    // different questions (what to SERIALIZE vs what the error CARRIES), so
    // agreeing on those three is the contract and diverging on `message` /
    // `stack` / `name` is not drift.
    return hasOwn(this, key);
  }

  /**
   * Retrieves a custom field value from the error object.
   *
   * This method can access both custom fields and built-in fields.
   * Returns `undefined` if the field doesn't exist.
   *
   * @param key - The field name to retrieve
   * @returns The field value, or `undefined` if it doesn't exist
   *
   * @example
   * ```typescript
   * const err = new RouterError("ERR");
   * err.setAdditionalFields({ userId: "123", role: "admin" });
   *
   * err.getField("userId"); // "123"
   * err.getField("role");   // "admin"
   * err.getField("code");   // "ERR" (built-in field)
   * err.getField("unknown"); // undefined
   * ```
   */
  getField(key: string): unknown {
    // Reachable without `hasField` — a consumer may just read — so the same gate
    // stands here rather than being implied by the predicate (#1829). Before
    // this, `getField("toString")` handed back the native function.
    return hasOwn(this, key) ? this[key] : undefined;
  }

  /**
   * Serializes the error to a JSON-compatible object.
   *
   * This method is automatically called by JSON.stringify() and includes:
   * - Built-in fields: code, message, segment (if set), path (if set)
   * - All custom fields added via setAdditionalFields() or constructor
   * - Excludes: stack trace (for security/cleanliness)
   *
   * @returns A plain object representation of the error, suitable for JSON serialization
   *
   * @example
   * ```typescript
   * const err = new RouterError("ROUTE_NOT_FOUND", {
   *   message: "Route not found",
   *   path: "/admin/users/123"
   * });
   * err.setAdditionalFields({ userId: "123" });
   *
   * JSON.stringify(err);
   * // {
   * //   "code": "ROUTE_NOT_FOUND",
   * //   "message": "Route not found",
   * //   "path": "/admin/users/123",
   * //   "userId": "123"
   * // }
   * ```
   */
  toJSON(): Record<string, unknown> {
    const result: Record<string, unknown> = {
      code: this.code,
      message: this.message,
    };

    if (this.segment !== undefined) {
      result.segment = this.segment;
    }
    if (this.path !== undefined) {
      result.path = this.path;
    }

    // add all public fields
    // Using Set.has() for O(1) lookup instead of Array.includes() O(n)
    // Overall complexity: O(n) instead of O(n*m)
    const excludeKeys = new Set([
      "code",
      "message",
      "segment",
      "path",
      "stack",
      // `name` is now an own enumerable prop (constructor sets it to
      // "RouterError"); it's class metadata, not a custom field — keep it out of
      // the serialized output (preserves toJSON shape).
      "name",
    ]);

    for (const key in this) {
      if (hasOwn(this, key) && !excludeKeys.has(key)) {
        // ⚑ `putField` (#1852): `result` is a fresh literal and the keys are the
        // user's own error fields. Measured, a setter under one of them made the
        // field vanish from the serialized output with no error at all.
        putField(result, key, this[key]);
      }
    }

    return result;
  }
}

/**
 * A receiver a reader can IMPORT, plus this package's own name for a refusal no
 * call reaches (#1845). The door beside it is an unconstrained `string`, so the
 * type is not the guard — `message-prefix-authority-1845` judges the argument.
 */
export type Receiver =
  "router" | "RouterError" | "cloneRouter" | "validation-plugin";

type Tag<E extends Error> = (
  strings: TemplateStringsArray,
  ...values: unknown[]
) => E;

/** One member per constructor the refusal surface holds. */
export interface Raiser {
  /**
   * ⚠ `type` and `plain` also take `ErrorOptions` and RETURN the tag, because
   * `cause` cannot be attached afterwards: measured, the constructor defines it
   * non-enumerable and an assignment defines it enumerable.
   */
  type: Tag<TypeError> & ((options: ErrorOptions) => Tag<TypeError>);
  plain: Tag<Error> & ((options: ErrorOptions) => Tag<Error>);
  ref: Tag<ReferenceError>;
  range: Tag<RangeError>;
  /**
   * A coded `RouterError`, marked for the throw — so a site using this flavour
   * needs no `markThrownError` of its own. `fields` carries the bag's other
   * entries; `message` is not among them, since the template writes it.
   */
  code: (
    code: string,
    fields?: Readonly<Record<string, unknown>>,
  ) => Tag<RouterError>;
}

/** A refusal unreachable from caller input: no bracket, an explicit marker. */
export interface InternalDefect {
  plain: Tag<Error>;
}

const interpolate = (
  strings: TemplateStringsArray,
  values: readonly unknown[],
): string => {
  let text = strings[0];

  for (const [index, value] of values.entries()) {
    text += String(value) + strings[index + 1];
  }

  return text;
};

/**
 * Build the refusals of one door, so the head is written once per module rather
 * than once per throw (#2487).
 *
 * ```ts
 * const at = raiser("router", "buildPath");
 *
 * throw at.type`Missing required param '${name}'`;
 * throw at.code(errorCodes.ROUTE_NOT_FOUND, { routeName })`No route '${routeName}'`;
 * ```
 *
 * ⚠ It RETURNS the error rather than throwing it, so the site keeps `throw` —
 * which greps, narrows types natively, and leaves room to tag the error between
 * construction and throw, as the search-params config fault does.
 *
 * ⚠ Omit `door` only where several doors reach one raiser; a head that names a
 * door the caller never called is the defect this exists to remove.
 */
export function raiser(receiver: Receiver, door?: string): Raiser {
  // An empty door reads as the bare form rather than printing `[router.]`, a
  // head that looks like a door without naming one.
  const head =
    door === undefined || door === ""
      ? `[${receiver}] `
      : `[${receiver}.${door}] `;
  const message = (
    strings: TemplateStringsArray,
    values: readonly unknown[],
  ): string => head + interpolate(strings, values);

  const flavour = <E extends Error>(
    build: (text: string, options?: ErrorOptions) => E,
  ): Tag<E> & ((options: ErrorOptions) => Tag<E>) =>
    ((
      first: TemplateStringsArray | ErrorOptions,
      ...values: readonly unknown[]
    ) =>
      Array.isArray(first)
        ? build(message(first as TemplateStringsArray, values))
        : (strings: TemplateStringsArray, ...rest: readonly unknown[]) =>
            build(message(strings, rest), first as ErrorOptions)) as Tag<E> &
      ((options: ErrorOptions) => Tag<E>);

  return {
    type: flavour((text, options) => new TypeError(text, options)),
    plain: flavour((text, options) => new Error(text, options)),
    ref: (strings, ...values) => new ReferenceError(message(strings, values)),
    range: (strings, ...values) => new RangeError(message(strings, values)),
    code:
      (code, fields) =>
      (strings, ...values) =>
        markThrownError(
          new RouterError(code, {
            ...fields,
            message: message(strings, values),
          }),
        ),
  };
}
const atRouterError = raiser("RouterError");
const atSetCode = raiser("RouterError", "setCode");
const atSetErrorInstance = raiser("RouterError", "setErrorInstance");
const atSetAdditionalFields = raiser("RouterError", "setAdditionalFields");

/**
 * A defect a caller cannot provoke. Unbracketed on purpose: there is no door to
 * name, and a marker is greppable where a bare sentence is not (#1845).
 *
 * Frozen, because `/utils` exports this one object to every consumer (#2837).
 */
export const internalDefect: InternalDefect = freeze<InternalDefect>({
  plain: (strings, ...values) =>
    new Error(
      `Internal error (please report): ${interpolate(strings, values)}`,
    ),
});
