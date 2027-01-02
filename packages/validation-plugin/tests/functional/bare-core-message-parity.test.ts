import { constants, createRouter } from "@real-router/core";
import { getPluginApi, getRoutesApi } from "@real-router/core/api";
import { describe, expect, it } from "vitest";

import { validationPlugin } from "@real-router/validation-plugin";

import type { Route } from "@real-router/core";
import type { RoutesApi } from "@real-router/core/api";

/**
 * A route-CRUD door must refuse a non-string route name with the SAME message
 * whether or not this plugin is installed (#1896).
 *
 * Core's always-on backstops deliberately mirror this plugin's wording — #1047
 * for the reserved `@@` prefix, #1896 for the type — so that the production
 * posture (`__DEV__ && validationPlugin()`) does not change which error a
 * consumer reads. The mirroring is a convention with two copies of the string
 * and nothing holding them together, which is exactly the shape that drifts;
 * this pins it.
 *
 * ⚠ **A dotted name has ONE string**, in core's
 * `engine/validation/route-name.ts` (`assertNoDottedRouteName`), which bare-core
 * registration and the `validateRoute` this plugin runs both call — there is no
 * second one to hold against it.
 *
 * ⚑ **The reserved-prefix copy speaks at `replace`.** There the plugin's
 * batch check refuses before core does and names the door called, while core
 * names `addRoute`, so the door heads tell the two strings apart and the cell
 * below compares the wording after them.
 *
 * ⚑ It lives HERE and not in core because core devDepends only on
 * `@real-router/ssr-utils` — the two layers can only be compared from this side.
 */
const ROUTES = [{ name: "home", path: "/home" }];

function bare(): RoutesApi {
  return getRoutesApi(createRouter(ROUTES, {}));
}

function withPlugin(): RoutesApi {
  const router = createRouter(ROUTES, {});

  router.usePlugin(validationPlugin());

  return getRoutesApi(router);
}

/** Where core asks the checks about a batch or an update. */
const TABLE_POSITIONS = [
  "addRoute:batch",
  "replaceRoutes:batch",
  "updateRoute:entry",
] as const;

/**
 * What a door answers over `table`: the refusal with its class, so that a
 * `ReferenceError` is not an `Error`, and with whose it is when a check of the
 * plugin refuses. A check registered after the plugin's own is asked once they
 * have all let the call through, and core judges the table after that.
 */
function answerOver(
  table: Route[],
  validated: boolean,
  run: (api: RoutesApi) => void,
): string {
  const router = createRouter(table);
  let isPastPlugin = !validated;

  if (validated) {
    router.usePlugin(validationPlugin());

    for (const position of TABLE_POSITIONS) {
      getPluginApi(router).addCheck(position, () => {
        isPastPlugin = true;
      });
    }
  }

  try {
    run(getRoutesApi(router));

    return "accepted";
  } catch (error) {
    return isPastPlugin ? String(error) : `by the plugin: ${String(error)}`;
  }
}

function messageOf(run: () => unknown): string {
  try {
    run();

    return "NO THROW";
  } catch (error) {
    return (error as Error).message;
  }
}

const DOORS: readonly [string, (api: RoutesApi, name: unknown) => unknown][] = [
  [
    "add",
    (api, name) => {
      api.add([{ name, path: "/kid" }] as never);
    },
  ],
  [
    "replace",
    (api, name) => {
      api.replace([{ name, path: "/kid" }] as never);
    },
  ],
  [
    "remove",
    (api, name) => {
      api.remove(name as never);
    },
  ],
  [
    "update",
    (api, name) => {
      api.update(name as never, { defaultParams: {} });
    },
  ],
];

describe("bare core matches the validated build, message for message (#1896)", () => {
  it("covers every route-CRUD door that both layers can see", () => {
    // Anti-vacuum: an emptied table would assert nothing and stay green.
    expect(DOORS).toHaveLength(4);
  });

  it.each(DOORS)("%s: a non-string route name", (_door, call) => {
    const nonString = { toString: () => "kid" };

    const withoutPlugin = messageOf(() => call(bare(), nonString));
    const validated = messageOf(() => call(withPlugin(), nonString));

    // CONTROL first: the equality below is true when BOTH sides answer
    // "NO THROW", so it needs a companion that fails in that state. ⚑ One
    // assert, not two — a `not.toBe("NO THROW")` beside this was measured
    // INERT (removing it left the suite green, because this line reds on the
    // same state and says more), i.e. a planted equivalent mutant.
    expect(withoutPlugin).toContain("must be a string");
    expect(withoutPlugin).toBe(validated);
    // And the message names the DOOR, not a private local — the whole point of
    // #1896, and the half that a plain equality between the two layers cannot
    // see (both could drift to the same wrong string).
    expect(withoutPlugin).toMatch(/^\[router\.[a-zA-Z]+Route]/);
  });

  it.each([
    ...DOORS,
    [
      "replace (a child)",
      (api: RoutesApi, name: unknown) => {
        api.replace([
          { name: "kid", path: "/kid", children: [{ name, path: "/k" }] },
        ] as never);
      },
    ] as const,
  ])(
    "%s: both layers refuse a reserved @@ name with one wording",
    (door, call) => {
      // ⚠ The door core NAMES, which is not always the door called: its refusal
      // for a batch lives inside the add path, so `replace` reports `addRoute`.
      // This plugin's copy refuses a `replace` batch first and names
      // `replaceRoutes`; `validator-boundary-authority-2322` owns that divergence.
      const heads: Record<string, readonly [string, string]> = {
        add: ["addRoute", "addRoute"],
        replace: ["addRoute", "replaceRoutes"],
        "replace (a child)": ["addRoute", "replaceRoutes"],
        remove: ["removeRoute", "removeRoute"],
        update: ["updateRoute", "updateRoute"],
      };
      const [bareHead, validatedHead] = heads[door];
      const reserved = "@@internal";
      const wording = `Route name "${reserved}" uses the reserved "@@" prefix. Routes with this prefix are internal and cannot be modified through the public API.`;

      expect(messageOf(() => call(bare(), reserved))).toBe(
        `[router.${bareHead}] ${wording}`,
      );
      expect(messageOf(() => call(withPlugin(), reserved))).toBe(
        `[router.${validatedHead}] ${wording}`,
      );
    },
  );

  it("createRouter: the door no validator can reach, so bare core is the only message", () => {
    // ⚑ Not a parity cell — there is nothing to compare against. The plugin is
    // installed through `usePlugin`, i.e. AFTER construction, so a non-string
    // route name in the initial route array is refused by core or by nothing.
    const nonString = { toString: () => "kid" };

    expect(
      messageOf(() => {
        const router = createRouter([
          { name: nonString, path: "/kid" },
        ] as never);

        router.usePlugin(validationPlugin());
      }),
    ).toBe("[router.addRoute] Route name must be a string, got object");
  });

  it("add: both layers refuse `forwardTo: 42` with one sentence under two prefixes (#2394, #2459)", () => {
    // ⚑ Two code paths, not one: with the plugin installed its own check
    // refuses first, so the validated message never reaches core's copy.
    const refuse = (api: RoutesApi): string =>
      messageOf(() => {
        api.add([{ name: "kid", path: "/kid", forwardTo: 42 }] as never);
      });

    // ⚑ **The relation is the SENTENCE, not a concatenation (#2459).** This
    // cell could read `[router.addRoute] ${bare}` and mean it only while core's
    // copy carried nothing in front of it. Both are prefixed now, and they
    // differ by the rule rather than by drift: core's raiser serves three
    // registration doors so it names the facade, this plugin's validator is
    // reached from one so it names that door. Comparing the sentences is what
    // the cell was always about.
    const sentenceOf = (message: string): string =>
      message.replace(/^\[[^\]]+\] /u, "");

    const bareMessage = refuse(bare());
    const validatedMessage = refuse(withPlugin());

    // CONTROL — a prefix really was stripped on each side. Without this, two
    // unprefixed strings would satisfy the equality below and the cell would
    // pass while asserting nothing about the relation.
    expect(sentenceOf(bareMessage)).not.toBe(bareMessage);
    expect(sentenceOf(validatedMessage)).not.toBe(validatedMessage);

    expect(sentenceOf(bareMessage)).toBe(
      'forwardTo must be a string or function for route "kid", got number',
    );
    expect(sentenceOf(validatedMessage)).toBe(sentenceOf(bareMessage));

    // And the prefixes themselves, each named rather than inferred.
    expect(bareMessage).toBe(`[router] ${sentenceOf(bareMessage)}`);
    expect(validatedMessage).toBe(
      `[router.addRoute] ${sentenceOf(bareMessage)}`,
    );
  });

  describe("add: both layers refuse a codec that is not a function with one sentence (#2397)", () => {
    // ⚑ One predicate, two callers: core's registration and this plugin's
    // `validateRoute` both call `assertRouteCodecIsFunction`, so the template
    // cannot drift. What each caller passes can — the route's name and which
    // codec it checks first — and those are what these cells hold together.
    const CODEC_CASES: [
      label: string,
      add: (api: RoutesApi) => void,
      sentence: string,
    ][] = [
      [
        "a route nested through { parent }",
        (api) => {
          api.add([{ name: "c", path: "/c", decodeParams: 42 }] as never, {
            parent: "home",
          });
        },
        'Route "home.c" decodeParams must be a function',
      ],
      [
        "a route nested through children",
        (api) => {
          api.add([
            {
              name: "q",
              path: "/q",
              children: [{ name: "c", path: "/c", encodeParams: 42 }],
            },
          ] as never);
        },
        'Route "q.c" encodeParams must be a function',
      ],
      [
        "a route with both codecs wrong",
        (api) => {
          api.add([
            { name: "u", path: "/u", decodeParams: 42, encodeParams: 42 },
          ] as never);
        },
        'Route "u" encodeParams must be a function',
      ],
      // A value with no `constructor` — this plugin's async checks run before
      // its shape check and must not be the thing that throws.
      [
        "a null-prototype decodeParams",
        (api) => {
          api.add([
            { name: "x", path: "/x", decodeParams: Object.create(null) },
          ] as never);
        },
        'Route "x" decodeParams must be a function',
      ],
      [
        "a null-prototype encodeParams",
        (api) => {
          api.add([
            { name: "x", path: "/x", encodeParams: Object.create(null) },
          ] as never);
        },
        'Route "x" encodeParams must be a function',
      ],
    ];

    it("covers every case", () => {
      expect(CODEC_CASES).toHaveLength(5);
    });

    it.each(CODEC_CASES)("%s", (_label, add, sentence) => {
      const bareMessage = messageOf(() => {
        add(bare());
      });
      const validatedMessage = messageOf(() => {
        add(withPlugin());
      });

      // The sentence is named, not only compared, so the two cannot drift to
      // the same wrong string together.
      expect(bareMessage).toBe(`[router] ${sentence}`);
      expect(validatedMessage).toBe(`[router.addRoute] ${sentence}`);
    });
  });

  describe("a forwardTo target is core's question, with the plugin and without it (#3063, #2577)", () => {
    // ⚑ One judge: core asks the matcher it has built, and the plugin asks
    // nothing about a target. A second judge would get the NAME SPACE wrong —
    // the table a `replace` discards, the parent a batch is added under, a short
    // name — so each door is asked about every name below, and both answers are
    // held to the list as well as to each other.
    const TABLE: Route[] = [
      { name: "a", path: "/a", children: [{ name: "x", path: "/x" }] },
      { name: "b", path: "/b" },
    ];
    const batch = (forwardTo: string): Route[] => [
      { name: "n", path: "/n", forwardTo },
      { name: "m", path: "/m", children: [{ name: "x", path: "/x" }] },
    ];
    const NAMES = [
      "a",
      "a.x",
      "x",
      "m",
      "m.x",
      "a.m",
      "a.m.x",
      "ghost",
      constants.UNKNOWN_ROUTE,
    ];

    const FORWARD_DOORS: {
      door: string;
      source: string;
      /** The names of `NAMES` the resulting table holds. */
      held: string[];
      register: (api: RoutesApi, forwardTo: string) => void;
    }[] = [
      {
        door: "add",
        source: "n",
        held: ["a", "a.x", "m", "m.x"],
        register: (api, forwardTo) => {
          api.add(batch(forwardTo));
        },
      },
      {
        door: "add under { parent }",
        source: "a.n",
        held: ["a", "a.x", "a.m", "a.m.x"],
        register: (api, forwardTo) => {
          api.add(batch(forwardTo), { parent: "a" });
        },
      },
      {
        door: "replace",
        source: "n",
        held: ["m", "m.x"],
        register: (api, forwardTo) => {
          api.replace(batch(forwardTo));
        },
      },
      {
        door: "update",
        source: "b",
        held: ["a", "a.x"],
        register: (api, forwardTo) => {
          api.update("b", { forwardTo });
        },
      },
    ];

    it("covers every door both layers can see", () => {
      expect(FORWARD_DOORS).toHaveLength(4);
    });

    it.each(FORWARD_DOORS)("$door", ({ source, held, register }) => {
      const answers = (validated: boolean): string[] =>
        NAMES.map((target) =>
          answerOver(TABLE, validated, (api) => {
            register(api, target);
          }),
        );
      const expected = NAMES.map((target) =>
        held.includes(target)
          ? "accepted"
          : `Error: [router] forwardTo target "${target}" does not exist for route "${source}"`,
      );

      // Anti-vacuum: with no name to ask about, the two lists below are equal.
      expect(NAMES.filter((target) => held.includes(target))).toStrictEqual(
        held,
      );
      expect(answers(false)).toStrictEqual(expected);
      expect(answers(true)).toStrictEqual(expected);
    });

    it("update: an empty target says nothing, and the route keeps its forward (#1797)", () => {
      const kept: unknown[] = [];
      const update = (api: RoutesApi): void => {
        api.update("b", { forwardTo: "a" });
        api.update("b", { forwardTo: "" });
        kept.push(api.get("b")?.forwardTo);
      };

      expect(answerOver(TABLE, false, update)).toBe("accepted");
      expect(answerOver(TABLE, true, update)).toBe("accepted");
      expect(kept).toStrictEqual(["a", "a"]);
    });
  });

  describe("what a route meets in the table is core's question too (#2577)", () => {
    // ⚑ The plugin judges one route at a time. Two routes of one name or at one
    // URL, a forward chain that closes and a parent that is not there are facts
    // about the table core builds, so the refusal is core's whether or not the
    // plugin is installed.
    const TABLE: Route[] = [
      { name: "home", path: "/" },
      {
        name: "users",
        path: "/users",
        children: [
          { name: "list", path: "/list" },
          { name: "view", path: "/view", forwardTo: "home" },
        ],
      },
    ];
    const TWICE: Route[] = [
      { name: "x", path: "/x" },
      { name: "x", path: "/y" },
    ];
    const ONE_PATH: Route[] = [
      { name: "x", path: "/x" },
      { name: "y", path: "/x" },
    ];
    const CIRCLE: Route[] = [
      { name: "x", path: "/x", forwardTo: "y" },
      { name: "y", path: "/y", forwardTo: "x" },
    ];
    /** A chain longer than core follows. */
    const TOO_LONG: Route[] = Array.from({ length: 102 }, (_, i) => ({
      name: `n${i}`,
      path: `/n${i}`,
      ...(i < 101 && { forwardTo: `n${i + 1}` }),
    }));
    const atOneUrl = (first: string, second: string): string =>
      `[router] Duplicate route path: routes "${first}" and "${second}" resolve to the same URL, and only one of them would open. Give them distinct paths.`;

    const CASES: [
      label: string,
      run: (api: RoutesApi) => void,
      refusal: string,
    ][] = [
      [
        "add: a name the table holds",
        (api) => {
          api.add({ name: "home", path: "/h" });
        },
        '[router.addRoute] Route "home" already exists',
      ],
      [
        "add under { parent }: a name the parent holds",
        (api) => {
          api.add({ name: "list", path: "/l" }, { parent: "users" });
        },
        '[router.addRoute] Route "users.list" already exists',
      ],
      [
        "add under { parent }: a parent the table does not hold",
        (api) => {
          api.add({ name: "x", path: "/x" }, { parent: "ghost" });
        },
        '[router.addRoute] Parent route "ghost" does not exist',
      ],
      [
        "add: one name twice",
        (api) => {
          api.add(TWICE);
        },
        '[router.addRoute] Duplicate route "x" in batch',
      ],
      [
        "add under { parent }: one name twice",
        (api) => {
          api.add(TWICE, { parent: "users" });
        },
        '[router.addRoute] Duplicate route "users.x" in batch',
      ],
      [
        "replace: one name twice",
        (api) => {
          api.replace(TWICE);
        },
        '[router.addRoute] Duplicate route "x" in batch',
      ],
      [
        "add: a path the table holds",
        (api) => {
          api.add({ name: "x", path: "/users" });
        },
        atOneUrl("users", "x"),
      ],
      [
        "add under { parent }: a path the parent holds",
        (api) => {
          api.add({ name: "x", path: "/list" }, { parent: "users" });
        },
        atOneUrl("users.list", "users.x"),
      ],
      [
        "add: one path twice",
        (api) => {
          api.add(ONE_PATH);
        },
        atOneUrl("x", "y"),
      ],
      [
        "add under { parent }: one path twice",
        (api) => {
          api.add(ONE_PATH, { parent: "users" });
        },
        atOneUrl("users.x", "users.y"),
      ],
      [
        "replace: one path twice",
        (api) => {
          api.replace(ONE_PATH);
        },
        atOneUrl("x", "y"),
      ],
      [
        "add: a chain that closes inside the batch",
        (api) => {
          api.add(CIRCLE);
        },
        "[router] Circular forwardTo: x → y → x",
      ],
      [
        "replace: a chain that closes",
        (api) => {
          api.replace(CIRCLE);
        },
        "[router] Circular forwardTo: x → y → x",
      ],
      [
        "add: a chain that is too long",
        (api) => {
          api.add(TOO_LONG);
        },
        `[router] forwardTo chain exceeds maximum depth (100): ${TOO_LONG.slice(
          0,
          101,
        )
          .map(({ name }) => name)
          .join(" → ")}`,
      ],
      [
        "update: a chain that closes through the table",
        (api) => {
          api.update("home", { forwardTo: "users.view" });
        },
        "[router] Circular forwardTo: users.view → home → users.view",
      ],
    ];

    const answers = (run: (api: RoutesApi) => void): string[] =>
      [false, true].map((validated) => answerOver(TABLE, validated, run));

    it("covers every case", () => {
      expect(CASES).toHaveLength(15);
    });

    it.each(CASES)("%s", (_label, run, refusal) => {
      expect(answers(run)).toStrictEqual([
        `Error: ${refusal}`,
        `Error: ${refusal}`,
      ]);
    });

    it("CONTROL — the second answer is a router's that carries the plugin, and a refusal of its own is told from core's", () => {
      expect(
        answers((api) => {
          api.add({ name: "x", path: "/x", defaultParams: [] as never });
        }),
      ).toStrictEqual([
        "accepted",
        'by the plugin: TypeError: [router.addRoute] defaultParams must be an object for route "x", got array[0]',
      ]);
    });
  });
});
