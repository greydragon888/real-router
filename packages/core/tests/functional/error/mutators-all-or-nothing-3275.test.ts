// #3275 — a `RouterError` mutator call refused by the method, or stopped by a
// read of the caller's object that throws, has written nothing: the call
// decides about every field before its first write.
//
// `setAdditionalFields` writes a bag; `setCode` writes `code` and, while the
// message is a code value, `message`; `setErrorInstance` writes `message`,
// `cause` and `stack`. A refused row puts a write the call accepts before the
// one it refuses, so the call has to decide about all of them before its first
// write; where the error refuses the first field the call writes, the cell
// holds the refusal's text instead. Two kinds of write are refused: a reserved
// name (`code`, `segment`, `path`) in a bag, on any error; and a key the error
// does not take a write to — a field core locked on a shared error, a
// getter-only field of its own, a key a non-extensible error cannot add.
// Before either, `setAdditionalFields` refuses a value that is not a plain
// object: a string's or an array's own keys are indices, and a class
// instance's are its class's fields, which the call would write as the bag's.
//
// ⚑ A shared error is one instance per loaded copy of core, so a key a refused
// call wrote would reach every later router that rejects with that error. A
// bag a cell hands one therefore carries a key or a value no other cell
// writes, and the cell compares the error before and after the call rather
// than asking about one key.
import { describe, expect, it } from "vitest";

import { createRouter, errorCodes, RouterError } from "@real-router/core";
import { getPluginApi } from "@real-router/core/api";

import { CONTAINER_SHAPES, countingBag } from "../../helpers/hostileBags";

const ROUTES = [
  { name: "home", path: "/home" },
  { name: "other", path: "/other" },
];

/** The head of every refusal each door raises. */
const DOOR = "[RouterError.setAdditionalFields]";
const SET_CODE = "[RouterError.setCode]";
const ERROR_INSTANCE = "[RouterError.setErrorInstance]";

/** Each own key of the error, how it is held, and what it reads. */
function observe(error: RouterError): Map<PropertyKey, unknown> {
  return new Map(
    Reflect.ownKeys(error).map((key) => [
      key,
      [Object.getOwnPropertyDescriptor(error, key), Reflect.get(error, key)],
    ]),
  );
}

/** A fresh error carrying a custom field that a refused call must not rewrite. */
function annotated(): RouterError {
  const error = new RouterError("ERR");

  error.setAdditionalFields({ t: 0 });

  return error;
}

/** What the call threw, so a cell can read both its class and its text. */
function thrownBy(call: () => void): unknown {
  try {
    call();
  } catch (error) {
    return error;
  }

  throw new Error("expected the call to throw, it returned");
}

function refusalOf(target: RouterError, bag: Record<string, unknown>): unknown {
  return thrownBy(() => {
    target.setAdditionalFields(bag);
  });
}

/** A foreign error whose `key` throws `thrown` when it is read. */
function foreignThrowingAt(key: "cause" | "stack", thrown: Error): Error {
  const foreign = new Error("foreign", { cause: "why" });

  Object.defineProperty(foreign, key, {
    get: () => {
      throw thrown;
    },
  });

  return foreign;
}

/**
 * An error whose `slot` the application moved onto the chain: the subclass
 * deletes the own slot, and its prototype answers the name with a getter alone.
 */
function movedOntoChain(slot: string): RouterError {
  class Moved extends RouterError {
    constructor() {
      super(errorCodes.ROUTE_NOT_FOUND);
      Reflect.deleteProperty(this, slot);
    }
  }

  Object.defineProperty(Moved.prototype, slot, {
    get: () => errorCodes.ROUTE_NOT_FOUND,
    configurable: true,
  });

  return new Moved();
}

async function rejection(run: () => Promise<unknown>): Promise<RouterError> {
  try {
    await run();
  } catch (error) {
    return error as RouterError;
  }

  throw new Error("expected a rejection, got none");
}

async function startedRouter() {
  const router = createRouter(ROUTES);

  await router.start("/home");

  return router;
}

/** A foreign error for `setErrorInstance`, with all three fields it reads. */
const FOREIGN = new Error("foreign", { cause: "why" });

/** One write to each kind of slot a refused call could leave written. */
const OBSERVED_WRITES = [
  {
    label: "a new key",
    write: (error: RouterError) => {
      error.setAdditionalFields({ added: 1 });
    },
  },
  {
    label: "the enumerable `t`",
    write: (error: RouterError) => {
      error.setAdditionalFields({ t: 1 });
    },
  },
  {
    label: "the non-enumerable `message`",
    write: (error: RouterError) => {
      error.message = "other";
    },
  },
  {
    label: "the `stack` accessor",
    write: (error: RouterError) => {
      error.stack = "other";
    },
  },
];

/** The pre-allocated errors, each reached through the door that hands it out. */
const SHARED = [
  {
    name: "SAME_STATES",
    code: errorCodes.SAME_STATES,
    produce: async () => {
      const router = await startedRouter();

      return rejection(() => router.navigate("home"));
    },
  },
  {
    name: "ALREADY_STARTED",
    code: errorCodes.ROUTER_ALREADY_STARTED,
    produce: async () => {
      const router = await startedRouter();

      return rejection(() => router.start("/home"));
    },
  },
  {
    name: "NOT_STARTED",
    code: errorCodes.ROUTER_NOT_STARTED,
    produce: () => rejection(() => createRouter(ROUTES).navigate("home")),
  },
  {
    name: "NOT_STARTED inside start()",
    code: errorCodes.ROUTER_NOT_STARTED,
    produce: async () => {
      const router = createRouter(ROUTES);
      let refused: Promise<RouterError> | undefined;

      getPluginApi(router).addInterceptor("start", (next, path) => {
        refused = rejection(() => router.navigate("other"));

        return next(path);
      });
      await router.start("/home");

      return refused!;
    },
  },
];

/** A reserved name after a key the call accepts, on an error built by hand. */
const RESERVED_LATE = [
  { label: "a field, then `path`", bag: { t: 1, path: "/x" }, key: "path" },
  { label: "a field, then `code`", bag: { t: 1, code: "C" }, key: "code" },
  {
    label: "a field, then `segment`",
    bag: { t: 1, segment: "s" },
    key: "segment",
  },
  {
    label: "fields on both sides of `path`",
    bag: { a: 1, path: "/x", b: 2 },
    key: "path",
  },
  {
    label: "a skipped method name and a field, then `path`",
    bag: { toJSON: 5, t: 1, path: "/x" },
    key: "path",
  },
];

/**
 * What each shared error is handed: `bag` takes a key of the cell's own, and
 * `refusal` is the text the call throws.
 */
const SHARED_BAGS = [
  {
    label: "a field, then the reserved `path`",
    bag: (key: string) => ({ [key]: 1, path: "/x" }),
    refusal: 'Cannot set reserved property "path"',
  },
  {
    label: "a field, then the locked `message`",
    bag: (key: string) => ({ [key]: 1, message: "m" }),
    refusal: 'Cannot set property "message": it is read-only',
  },
  {
    label: "a field, then the locked `name`",
    bag: (key: string) => ({ [key]: 1, name: "N" }),
    refusal: 'Cannot set property "name": it is read-only',
  },
  {
    label: "the open `stack`, then the locked `message`",
    bag: (key: string) => ({ stack: key, message: "m" }),
    refusal: 'Cannot set property "message": it is read-only',
  },
  {
    // A reserved name decides the refusal even after a key the error locks.
    label: "a field and the locked `message`, then the reserved `code`",
    bag: (key: string) => ({ [key]: 1, message: "Not found", code: "E404" }),
    refusal: 'Cannot set reserved property "code"',
  },
  {
    label: "the locked `message` first, then a field",
    bag: (key: string) => ({ message: "m", [key]: 1 }),
    refusal: 'Cannot set property "message": it is read-only',
  },
];

/** A class instance: its own enumerable field is one its class declares. */
class Fields {
  readonly field: string;

  constructor(field: string) {
    this.field = field;
  }
}

/**
 * What each shared error is handed instead of a bag: `value` takes a key of
 * the cell's own, and `shape` is how the refusal names it.
 */
const NOT_A_BAG = [
  { label: "a string", value: (key: string) => key, shape: "string" },
  {
    label: "an array",
    value: (key: string) => [key],
    shape: "a non-plain object",
  },
  {
    label: "a class instance",
    value: (key: string) => new Fields(key),
    shape: "a non-plain object",
  },
  { label: "a number", value: () => 3275, shape: "number" },
  { label: "null", value: () => null, shape: "null" },
  { label: "undefined", value: () => undefined, shape: "undefined" },
];

/**
 * A descriptor field `Object.prototype` can carry, and a read-only slot a
 * descriptor read through the chain would call writable.
 */
const POLLUTED = [
  {
    label: "a getter-only field, while `Object.prototype` carries `writable`",
    field: "writable",
    value: true,
    slot: { get: () => 404 },
  },
  {
    label: "a read-only data field, while `Object.prototype` carries `set`",
    field: "set",
    value: () => undefined,
    slot: { value: 404, writable: false },
  },
];

/** Calls that meet two refused keys, and the refusal each one raises. */
const FIRST_REFUSAL = [
  {
    label: "setAdditionalFields, two reserved names",
    make: () => annotated(),
    call: (error: RouterError) => {
      error.setAdditionalFields({ path: "/x", code: "C" });
    },
    refusal: `${DOOR} Cannot set reserved property "path"`,
  },
  {
    label: "setAdditionalFields, two keys a frozen error refuses",
    make: () => Object.freeze(annotated()),
    call: (error: RouterError) => {
      error.setAdditionalFields({ message: "m", added: 1 });
    },
    refusal: `${DOOR} Cannot set property "message": it is read-only`,
  },
  {
    label: "setErrorInstance, a frozen error",
    make: () => Object.freeze(annotated()),
    call: (error: RouterError) => {
      error.setErrorInstance(FOREIGN);
    },
    refusal: `${ERROR_INSTANCE} Cannot set property "message": it is read-only`,
  },
];

/** The fields `setErrorInstance` reads from a foreign error after `message`. */
const THROWING_READS = ["cause", "stack"] as const;

/** The slots `setCode` writes by name. */
const SET_CODE_SLOTS = ["code", "message"] as const;

/** The slots `setErrorInstance` writes by name. */
const ERROR_INSTANCE_SLOTS = ["message", "cause", "stack"] as const;

describe("setAdditionalFields writes its whole bag or nothing (#3275)", () => {
  it("CONTROL — the tables register the cells they claim", () => {
    // `it.each([])` registers nothing in silence; the counts live outside.
    expect(OBSERVED_WRITES).toHaveLength(4);
    expect(RESERVED_LATE).toHaveLength(5);
    expect(SHARED).toHaveLength(4);
    expect(SHARED_BAGS).toHaveLength(6);
    expect(NOT_A_BAG).toHaveLength(6);
    expect(POLLUTED).toHaveLength(2);
    expect(FIRST_REFUSAL).toHaveLength(3);
    expect(THROWING_READS).toHaveLength(2);
    expect(SET_CODE_SLOTS).toHaveLength(2);
    expect(ERROR_INSTANCE_SLOTS).toHaveLength(3);
  });

  it.each(OBSERVED_WRITES)(
    "CONTROL — `observe` sees a write to $label",
    ({ write }) => {
      // The cells that hold a refused call to nothing written compare two
      // snapshots, so a snapshot that missed a write would pass all of them.
      const error = annotated();
      const before = observe(error);

      write(error);

      expect(observe(error)).not.toStrictEqual(before);
    },
  );

  it.each(SHARED)(
    "CONTROL — the $name error is one object, whichever router hands it out",
    async ({ code, produce }) => {
      // The cells below call these errors shared; two routers decide it.
      const first = await produce();

      expect(first.code).toBe(code);
      await expect(produce()).resolves.toBe(first);
    },
  );

  it("CONTROL — the producers hand out as many errors as there are rows", async () => {
    const errors = await Promise.all(SHARED.map(({ produce }) => produce()));

    expect(new Set(errors).size).toBe(SHARED.length);
  });

  describe("a reserved name after a key the call accepts", () => {
    it.each(RESERVED_LATE)(
      "$label: throws and leaves the error as it was",
      ({ bag, key }) => {
        const error = annotated();
        const before = observe(error);
        const thrown = refusalOf(error, bag);

        expect(observe(error)).toStrictEqual(before);
        expect(thrown).toBeInstanceOf(TypeError);
        expect(thrown).toHaveProperty(
          "message",
          `${DOOR} Cannot set reserved property "${key}"`,
        );
      },
    );
  });

  describe.each(SHARED)("the shared $name error", ({ name, produce }) => {
    it.each(SHARED_BAGS)(
      "$label: throws and leaves it as it was",
      async ({ label, bag, refusal }) => {
        const error = await produce();
        const before = observe(error);
        const thrown = refusalOf(error, bag(`${name} · ${label}`));

        expect(observe(error)).toStrictEqual(before);
        expect(thrown).toBeInstanceOf(TypeError);
        expect(thrown).toHaveProperty("message", `${DOOR} ${refusal}`);
      },
    );

    it.each(NOT_A_BAG)(
      "$label instead of a bag: throws and leaves it as it was",
      async ({ label, value, shape }) => {
        const error = await produce();
        const before = observe(error);
        const thrown = thrownBy(() => {
          error.setAdditionalFields(value(`${name} · ${label}`) as never);
        });

        expect(observe(error)).toStrictEqual(before);
        expect(thrown).toBeInstanceOf(TypeError);
        expect(thrown).toHaveProperty(
          "message",
          `${DOOR} fields must be a plain object, got ${shape}`,
        );
      },
    );
  });

  describe("a key an error the application altered does not take", () => {
    it("a sealed error: an existing field, then a key it cannot add", () => {
      const error = annotated();

      Object.seal(error);
      const before = observe(error);
      const thrown = refusalOf(error, { message: "m", added: 1 });

      expect(observe(error)).toStrictEqual(before);
      expect(thrown).toBeInstanceOf(TypeError);
      expect(thrown).toHaveProperty(
        "message",
        `${DOOR} Cannot set property "added": the error is not extensible`,
      );
    });

    it("a sealed error: an existing field, then an inherited name", () => {
      const error = annotated();

      Object.seal(error);
      const before = observe(error);
      const thrown = refusalOf(error, { message: "m", toString: "x" });

      expect(observe(error)).toStrictEqual(before);
      expect(thrown).toBeInstanceOf(TypeError);
      expect(thrown).toHaveProperty(
        "message",
        `${DOOR} Cannot set property "toString": the error is not extensible`,
      );
    });

    it("a field, then a getter-only field", () => {
      const error = annotated();

      Object.defineProperty(error, "status", {
        get: () => 404,
        enumerable: true,
        configurable: true,
      });
      const before = observe(error);
      const thrown = refusalOf(error, { t: 1, status: 500 });

      expect(observe(error)).toStrictEqual(before);
      expect(thrown).toBeInstanceOf(TypeError);
      expect(thrown).toHaveProperty(
        "message",
        `${DOOR} Cannot set property "status": it is read-only`,
      );
    });

    it.each(POLLUTED)("$label", ({ field, value, slot }) => {
      // A descriptor has `writable` of its own only for data and `set` only
      // for an accessor, so reading the other one answers whatever
      // `Object.prototype` holds under that name.
      const error = annotated();

      Object.defineProperty(error, "status", {
        ...slot,
        enumerable: true,
        configurable: true,
      });
      const before = observe(error);
      let thrown: unknown;

      Reflect.set(Object.prototype, field, value);

      try {
        thrown = refusalOf(error, { t: 1, status: 500 });
      } finally {
        Reflect.deleteProperty(Object.prototype, field);
      }

      expect(observe(error)).toStrictEqual(before);
      expect(thrown).toHaveProperty(
        "message",
        `${DOOR} Cannot set property "status": it is read-only`,
      );
    });
  });

  describe("the checks do not look up their two intrinsics at call time", () => {
    it("re-pointed `getOwnPropertyDescriptor` and `isExtensible` change no answer", () => {
      const error = annotated();
      const realDescriptor = Object.getOwnPropertyDescriptor;
      const realExtensible = Object.isExtensible;

      Object.preventExtensions(error);
      const before = observe(error);
      let thrown: unknown;

      Object.getOwnPropertyDescriptor = () => undefined;
      Object.isExtensible = () => true;

      try {
        thrown = refusalOf(error, { message: "m", added: 1 });
      } finally {
        Object.getOwnPropertyDescriptor = realDescriptor;
        Object.isExtensible = realExtensible;
      }

      expect(observe(error)).toStrictEqual(before);
      expect(thrown).toHaveProperty(
        "message",
        `${DOOR} Cannot set property "added": the error is not extensible`,
      );
    });
  });

  describe("the caller's bag is read once, before any check", () => {
    it("a bag the call writes", () => {
      const { bag, reads } = countingBag({ t: 1, message: "m" });

      annotated().setAdditionalFields(bag);

      expect(reads).toStrictEqual({ t: 1, message: 1 });
    });

    it("a bag the call refuses", () => {
      const { bag, reads } = countingBag({ t: 1, added: 2 });

      expect(() => {
        Object.seal(annotated()).setAdditionalFields(bag);
      }).toThrow('Cannot set property "added": the error is not extensible');
      expect(reads).toStrictEqual({ t: 1, added: 1 });
    });

    it("its keys are listed once", () => {
      let listings = 0;
      const bag = new Proxy(
        { t: 1, u: 2 },
        {
          ownKeys: (target) => {
            listings += 1;

            return Reflect.ownKeys(target);
          },
        },
      );

      annotated().setAdditionalFields(bag);

      expect(listings).toBe(1);
    });
  });

  it("every container shape: the checks see the entries the writes see", () => {
    // One fingerprint per shape: the keys an accepted bag adds, and what a bag
    // carrying a refused key does to a sealed error, which it must leave as it
    // was. A shape whose keys the read does not return is neither written nor
    // refused.
    const baseline = new Set(Reflect.ownKeys(annotated()));
    const fingerprint = (
      wrap: (source: Record<string, unknown>) => Record<string, unknown>,
    ) => {
      const accepted = annotated();

      accepted.setAdditionalFields(wrap({ t: 1, u: 2 }));
      const refused = [
        { t: 1, path: "/x" },
        { t: 1, added: 1 },
      ].map((bag) => {
        const sealed = Object.seal(annotated());
        const before = observe(sealed);
        let text: string | null = null;

        try {
          sealed.setAdditionalFields(wrap(bag));
        } catch (error) {
          text = (error as Error).message.slice(DOOR.length + 1);
        }

        expect(observe(sealed)).toStrictEqual(before);

        return text;
      });

      return {
        added: Reflect.ownKeys(accepted).filter((key) => !baseline.has(key)),
        t: accepted.t,
        refused,
      };
    };
    const written = {
      added: ["u"],
      t: 1,
      refused: [
        'Cannot set reserved property "path"',
        'Cannot set property "added": the error is not extensible',
      ],
    };
    const unread = {
      added: [],
      t: 0,
      refused: [null, null],
    };

    expect(
      Object.fromEntries(
        CONTAINER_SHAPES.map(([label, wrap]) => [label, fingerprint(wrap)]),
      ),
    ).toStrictEqual({
      "own enumerable (control)": written,
      "inherited through the prototype": unread,
      "own non-enumerable": unread,
      "pass-through Proxy (a reactive store)": written,
      "null-prototype": written,
      "an own __proto__ key, as JSON.parse yields": written,
    });
  });

  describe("controls: what the call keeps accepting", () => {
    it("a reserved name first leaves the error as it was", () => {
      const error = annotated();
      const before = observe(error);

      expect(() => {
        error.setAdditionalFields({ path: "/x", t: 1 });
      }).toThrow('Cannot set reserved property "path"');
      expect(observe(error)).toStrictEqual(before);
    });

    it("an own field, the own `stack` and an inherited name are all written", () => {
      const error = annotated();

      error.setAdditionalFields({
        t: 1,
        message: "m",
        stack: "s",
        toString: "x",
      });

      expect(error.t).toBe(1);
      expect(error.message).toBe("m");
      expect(error.stack).toBe("s");
      expect(Object.hasOwn(error, "toString")).toBe(true);
    });

    it("a sealed error takes a write to a field it already has", () => {
      const error = annotated();

      Object.seal(error);
      error.setAdditionalFields({ t: 1, message: "m" });

      expect(error.t).toBe(1);
      expect(error.message).toBe("m");
    });

    it("an own accessor with a setter and no getter takes the write", () => {
      const error = annotated();
      const received: unknown[] = [];

      Object.defineProperty(error, "sink", {
        set: (value: unknown) => {
          received.push(value);
        },
        enumerable: true,
        configurable: true,
      });
      error.setAdditionalFields({ sink: 1 });

      expect(received).toStrictEqual([1]);
    });

    it("a frozen error is not asked about the keys the call skips", () => {
      const error = annotated();

      Object.freeze(error);
      const before = observe(error);

      error.setAdditionalFields(
        JSON.parse('{"toJSON":1,"__proto__":{"polluted":true}}') as Record<
          string,
          unknown
        >,
      );

      expect(observe(error)).toStrictEqual(before);
    });

    it.each(SHARED)(
      "the shared $name error takes a new field and its open `stack`",
      async ({ name, produce }) => {
        const error = await produce();
        const key = `${name} · accepted`;

        error.setAdditionalFields({ [key]: 1, stack: "s" });

        expect(error[key]).toBe(1);
        expect(error.stack).toBe("s");
      },
    );
  });
});

describe("a call that meets two refused keys of one kind names the first (#3275)", () => {
  it.each(FIRST_REFUSAL)("$label", ({ make, call, refusal }) => {
    const error = make();
    const before = observe(error);
    const thrown = thrownBy(() => {
      call(error);
    });

    expect(observe(error)).toStrictEqual(before);
    expect(thrown).toHaveProperty("message", refusal);
  });
});

describe("setCode writes `code` and a code-valued `message`, or nothing (#3275)", () => {
  it("a code-valued `message` the application locked, after `code`", () => {
    const error = new RouterError(errorCodes.ROUTE_NOT_FOUND);

    Object.defineProperty(error, "message", { writable: false });
    const before = observe(error);
    const thrown = thrownBy(() => {
      error.setCode(errorCodes.SAME_STATES);
    });

    expect(observe(error)).toStrictEqual(before);
    expect(thrown).toBeInstanceOf(TypeError);
    expect(thrown).toHaveProperty(
      "message",
      `${SET_CODE} Cannot set property "message": it is read-only`,
    );
  });

  it.each(SHARED)(
    "the shared $name error refuses at its locked `code`",
    async ({ produce }) => {
      // Both fields `setCode` writes are locked here, so only the text can
      // tell the door's refusal from the engine's.
      const error = await produce();
      const thrown = thrownBy(() => {
        error.setCode("OTHER");
      });

      expect(thrown).toBeInstanceOf(TypeError);
      expect(thrown).toHaveProperty(
        "message",
        `${SET_CODE} Cannot set property "code": it is read-only`,
      );
    },
  );

  it.each(SET_CODE_SLOTS)(
    "a getter-only `%s` the application moved onto the chain takes the write",
    (slot) => {
      const error = movedOntoChain(slot);

      expect(Object.hasOwn(error, slot)).toBe(false);

      error.setCode("CUSTOM");

      expect([error.code, error.message]).toStrictEqual(["CUSTOM", "CUSTOM"]);
    },
  );

  describe("controls: what the call keeps accepting", () => {
    it("a sealed error takes both writes", () => {
      const error = Object.seal(new RouterError(errorCodes.ROUTE_NOT_FOUND));

      error.setCode(errorCodes.SAME_STATES);

      expect(error.code).toBe(errorCodes.SAME_STATES);
      expect(error.message).toBe(errorCodes.SAME_STATES);
    });

    it("a custom `message` the application locked is not asked about", () => {
      const error = new RouterError("ERR", { message: "custom" });

      Object.defineProperty(error, "message", { writable: false });
      error.setCode("NEW");

      expect(error.code).toBe("NEW");
      expect(error.message).toBe("custom");
    });

    it("reads the current `message` once", () => {
      const error = new RouterError(errorCodes.ROUTE_NOT_FOUND);
      let reads = 0;
      let held: unknown = errorCodes.ROUTE_NOT_FOUND;

      Object.defineProperty(error, "message", {
        get: () => {
          reads += 1;

          return held;
        },
        set: (value: unknown) => {
          held = value;
        },
        configurable: true,
      });
      error.setCode(errorCodes.SAME_STATES);

      expect([reads, held]).toStrictEqual([1, errorCodes.SAME_STATES]);
    });
  });
});

describe("setErrorInstance writes `message`, `cause` and `stack`, or nothing (#3275)", () => {
  it("a sealed error cannot add `cause`, after `message`", () => {
    const error = Object.seal(annotated());
    const before = observe(error);
    const thrown = thrownBy(() => {
      error.setErrorInstance(FOREIGN);
    });

    expect(observe(error)).toStrictEqual(before);
    expect(thrown).toBeInstanceOf(TypeError);
    expect(thrown).toHaveProperty(
      "message",
      `${ERROR_INSTANCE} Cannot set property "cause": the error is not extensible`,
    );
  });

  it("a `stack` a tool made getter-only, after `message` and `cause`", () => {
    const error = annotated();

    // A fresh accessor: one redefined over V8's own keeps its setter.
    delete error.stack;
    Object.defineProperty(error, "stack", {
      get: () => "kept",
      configurable: true,
    });
    const before = observe(error);
    const thrown = thrownBy(() => {
      error.setErrorInstance(FOREIGN);
    });

    expect(observe(error)).toStrictEqual(before);
    expect(thrown).toBeInstanceOf(TypeError);
    expect(thrown).toHaveProperty(
      "message",
      `${ERROR_INSTANCE} Cannot set property "stack": it is read-only`,
    );
  });

  it.each(THROWING_READS)(
    "a foreign error whose `%s` throws when read, on an error that would refuse `cause`",
    (key) => {
      // The reads come before every check, so the read's throw is the one
      // that surfaces.
      const error = Object.seal(annotated());
      const before = observe(error);
      const boom = new RangeError(key);
      const thrown = thrownBy(() => {
        error.setErrorInstance(foreignThrowingAt(key, boom));
      });

      expect(observe(error)).toStrictEqual(before);
      expect(thrown).toBe(boom);
    },
  );

  it.each(SHARED)(
    "the shared $name error refuses at its locked `message`",
    async ({ produce }) => {
      const error = await produce();
      const before = observe(error);
      const thrown = thrownBy(() => {
        error.setErrorInstance(FOREIGN);
      });

      expect(observe(error)).toStrictEqual(before);
      expect(thrown).toBeInstanceOf(TypeError);
      expect(thrown).toHaveProperty(
        "message",
        `${ERROR_INSTANCE} Cannot set property "message": it is read-only`,
      );
    },
  );

  it.each(ERROR_INSTANCE_SLOTS)(
    "a getter-only `%s` the application moved onto the chain takes the write",
    (slot) => {
      const error = movedOntoChain(slot);

      expect(Object.hasOwn(error, slot)).toBe(false);

      error.setErrorInstance(FOREIGN);

      expect([error.message, error.cause, error.stack]).toStrictEqual([
        FOREIGN.message,
        FOREIGN.cause,
        FOREIGN.stack,
      ]);
    },
  );

  describe("controls: what the call keeps accepting", () => {
    it("a sealed error that already holds `cause` takes all three", () => {
      const error = annotated();

      error.cause = 0;
      Object.seal(error);
      error.setErrorInstance(FOREIGN);

      expect(error.message).toBe("foreign");
      expect(error.cause).toBe("why");
      expect(error.stack).toBe(FOREIGN.stack);
    });

    it("reads each field of the foreign error once, `message` first", () => {
      const reads: string[] = [];
      const foreign = new Error("foreign");

      for (const key of ["message", "cause", "stack"] as const) {
        Object.defineProperty(foreign, key, {
          get: () => {
            reads.push(key);

            return key;
          },
        });
      }

      new RouterError("ERR").setErrorInstance(foreign);

      expect(reads).toStrictEqual(["message", "cause", "stack"]);
    });
  });
});
