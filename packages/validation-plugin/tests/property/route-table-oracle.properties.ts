import { isDeepStrictEqual } from "node:util";

import { fc, test } from "@fast-check/vitest";
import { createRouter, noMatch } from "@real-router/core";
import { getPluginApi, getRoutesApi } from "@real-router/core/api";
import { describe, expect, it } from "vitest";

import { validationPlugin } from "@real-router/validation-plugin";

import { NUM_RUNS } from "./helpers";

import type { Params, Route, Router, State } from "@real-router/core";

/**
 * The plugin's verdict on a route table, held to bare core's (#2577).
 *
 * A case builds a table under a root path, runs one operation at one of seven
 * doors and starts the router, once with the plugin and once without. The
 * plugin comes before the operation or after it, and the router may be created
 * with a `defaultRoute` of its table. Three things are owed:
 *
 * - the two routers give one verdict, at the same call and in the same words, and
 *   a refusal is core's own on both: core alone judges a table, and every route
 *   of a case is a valid one;
 * - a table they take works: every route builds through `buildNavigationState`
 *   with its own params, and the path it builds matches back to the same route
 *   with the same ones. A route's own params are the `:param`s bound on the way
 *   to it and the splat its URL ends with. A route with an index route under it
 *   yields its URL to that one, and that one is judged like any other;
 * - a table they refuse does not. Registration judges no callback, so the same
 *   table with each `forwardTo` a callback answering the same name is refused
 *   for something else, or it holds a route that does not work.
 */

// =============================================================================
// Generator
// =============================================================================

const PARAMS = ["id", "user-id", "ид", "1d"] as const;

type Param = (typeof PARAMS)[number];

/** The root paths; `*` stands for the first of the two names of the case. */
const ROOTS = ["", "/app", "/:lang", "/:lang?*", "?*"] as const;

type PathKind =
  | "static"
  | "param"
  | "splat"
  | "query"
  | "markedQuery"
  | "absolute"
  | "absoluteParam"
  // `~/a/x`, `~/a/:id` and `~/a/x/*id`: URLs of the routes under a splat of `a`.
  | "intoSplat"
  | "intoSplatParam"
  | "intoSplatRest"
  // Index routes; with children, the first two are groups without a path.
  | "empty"
  | "emptyQuery"
  | "slash";

type Codec = "decodeParams" | "encodeParams";

/** One of the two param names a case is drawn with, so that its routes meet. */
type NamePick = 0 | 1;

interface Shape {
  readonly kind: PathKind;
  readonly param: NamePick;
  /** Whether an absolute path repeats the param of a root path that binds one. */
  readonly repeatsRoot: boolean;
  readonly defaults: {
    readonly key: NamePick;
    readonly value: string | null | undefined;
  } | null;
  readonly codec: Codec | null;
  readonly children: readonly Shape[];
}

interface ForwardPick {
  readonly target: number;
  readonly short: boolean;
}

interface PatchShape {
  readonly route: number;
  /**
   * Whether the patch sets the route's forward, takes it away, leaves it, hands
   * an empty string, which leaves it too (#1797), or names no route.
   */
  readonly forward: "set" | "clear" | "leave" | "empty" | "nowhere";
  readonly target: number;
  readonly defaults: NamePick | null;
  /** The codec the patch takes away, or gives to a route without it. */
  readonly codec: Codec | null;
}

/** The doors a whole table comes through, and those that change one. */
const TABLE_DOORS = ["createRouter", "setRootPath"] as const;
const CHANGE_DOORS = [
  "add",
  "addUnderParent",
  "replace",
  "update",
  "remove",
] as const;

type Door = (typeof TABLE_DOORS | typeof CHANGE_DOORS)[number];

/**
 * Whether the plugin comes before the operation or after it. After it, the
 * installation meets a table that has changed since the router was created.
 */
const INSTALLED = ["before", "after"] as const;

type Installed = (typeof INSTALLED)[number];

/** What a further route takes, a batch route's or one's it would join. */
interface Twin {
  readonly of: "batch" | "table";
  readonly shares: "name" | "path";
}

interface CaseInput {
  readonly door: Door;
  readonly root: (typeof ROOTS)[number];
  readonly names: readonly Param[];
  readonly table: readonly Shape[];
  readonly batch: readonly Shape[];
  readonly forwards: readonly (ForwardPick | null)[];
  readonly twin: Twin | null;
  /** The parent of `addUnderParent`, and the route of `remove`. */
  readonly routePick: number;
  readonly patch: PatchShape;
  /** The route of the table that `defaultRoute` names, or none. */
  readonly defaultPick: number | null;
}

const namePickArbitrary = fc.constantFrom<NamePick[]>(0, 1);

const codecArbitrary = fc.constantFrom<(Codec | null)[]>(
  null,
  null,
  null,
  null,
  null,
  null,
  "decodeParams",
  "encodeParams",
);

const defaultsArbitrary = fc.oneof(
  { arbitrary: fc.constant(null), weight: 3 },
  {
    arbitrary: fc.record({
      key: namePickArbitrary,
      value: fc.constantFrom("7", "7", "7", "7", "", null, undefined),
    }),
    weight: 1,
  },
);

const shapeArbitrary = (
  kinds: readonly PathKind[],
  children: fc.Arbitrary<readonly Shape[]>,
): fc.Arbitrary<Shape> =>
  fc.record({
    kind: fc.constantFrom(...kinds),
    param: namePickArbitrary,
    repeatsRoot: fc.constantFrom(true, true, true, false),
    defaults: defaultsArbitrary,
    codec: codecArbitrary,
    children,
  });

// A parameterised path twice as often as any other kind: the mechanisms under
// test all need a param on one end of a forward or above a `~` route.
const TOP_KINDS: readonly PathKind[] = [
  "static",
  "param",
  "param",
  "splat",
  "query",
  "markedQuery",
  "absolute",
];
const CHILD_KINDS: readonly PathKind[] = [
  ...TOP_KINDS,
  "absoluteParam",
  "empty",
  "emptyQuery",
  "slash",
];

const topShapeArbitrary = shapeArbitrary(
  TOP_KINDS,
  fc.oneof(
    { arbitrary: fc.constant([]), weight: 3 },
    {
      arbitrary: fc.array(shapeArbitrary(CHILD_KINDS, fc.constant([])), {
        minLength: 1,
        maxLength: 2,
      }),
      weight: 2,
    },
  ),
);

/**
 * A splat with a route or two under it, and a route at a URL they can have
 * (#3381). Drawn apart, the three hardly ever meet.
 */
const splatTableArbitrary = fc.tuple(
  shapeArbitrary(
    ["splat"],
    fc.array(shapeArbitrary(["static", "param", "splat"], fc.constant([])), {
      minLength: 1,
      maxLength: 2,
    }),
  ),
  shapeArbitrary(
    ["intoSplat", "intoSplatParam", "intoSplatRest"],
    fc.constant([]),
  ),
);

const pickArbitrary = fc.nat({ max: 30 });

const caseArbitrary: fc.Arbitrary<CaseInput> = fc.record({
  // Twice the weight for a door that changes a table: the cases whose table is
  // refused before the change judge nothing there.
  door: fc.constantFrom<Door[]>(
    ...TABLE_DOORS,
    ...CHANGE_DOORS,
    ...CHANGE_DOORS,
  ),
  root: fc.constantFrom(...ROOTS),
  names: fc.shuffledSubarray([...PARAMS], { minLength: 2, maxLength: 2 }),
  table: fc.oneof(
    {
      arbitrary: fc.array(topShapeArbitrary, { minLength: 2, maxLength: 3 }),
      weight: 4,
    },
    { arbitrary: splatTableArbitrary, weight: 1 },
  ),
  batch: fc.array(topShapeArbitrary, { minLength: 1, maxLength: 2 }),
  forwards: fc.array(
    fc.oneof(
      { arbitrary: fc.constant(null), weight: 1 },
      {
        arbitrary: fc.record({
          target: pickArbitrary,
          short: fc.constantFrom(false, false, false, true),
        }),
        weight: 1,
      },
    ),
    { minLength: 16, maxLength: 16 },
  ),
  // `table` twice: it finds a route at two doors alone, and under a parent that
  // has no route of its own it finds none.
  twin: fc.oneof(
    { arbitrary: fc.constant(null), weight: 9 },
    {
      arbitrary: fc.record<Twin>({
        of: fc.constantFrom("batch", "table", "table"),
        shares: fc.constantFrom("name", "path"),
      }),
      weight: 4,
    },
  ),
  routePick: pickArbitrary,
  patch: fc.record({
    route: pickArbitrary,
    forward: fc.constantFrom(
      "set",
      "set",
      "set",
      "clear",
      "leave",
      "empty",
      "nowhere",
    ),
    target: pickArbitrary,
    defaults: fc.option(namePickArbitrary, { nil: null }),
    codec: codecArbitrary,
  }),
  defaultPick: fc.option(pickArbitrary, { nil: null }),
});

// =============================================================================
// A case, made concrete
// =============================================================================

/** Stands for a codec, so that a case stays data until a router takes it. */
const CODEC = "codec";

interface RouteDef {
  name: string;
  path: string;
  forwardTo?: string | undefined;
  defaultParams?: Params | undefined;
  decodeParams?: typeof CODEC | undefined;
  encodeParams?: typeof CODEC | undefined;
  children?: RouteDef[];
}

/** What `update` writes to a route; `null` takes the field away. */
type Patch = {
  [K in "forwardTo" | "defaultParams" | Codec]?: NonNullable<
    RouteDef[K]
  > | null;
};

type Operation =
  | { readonly door: "createRouter" | "setRootPath" }
  | { readonly door: "add" | "replace"; readonly batch: RouteDef[] }
  | {
      readonly door: "addUnderParent";
      readonly batch: RouteDef[];
      readonly parent: string;
    }
  | { readonly door: "update"; readonly name: string; readonly patch: Patch }
  | { readonly door: "remove"; readonly name: string };

interface Case {
  readonly rootPath: string;
  readonly table: RouteDef[];
  readonly operation: Operation;
  /** A name of `table`; empty for none. */
  readonly defaultRoute: string;
  readonly installed: Installed;
}

/** The page a table starts with, and the plainest target of a forward. */
const HOME: RouteDef = { name: "home", path: "/" };
const TABLE_NAMES = ["a", "b", "c"] as const;
const BATCH_NAMES = ["m", "n"] as const;
// Under a parent, a batch route may share its short name with a top-level one.
const BATCH_NAMES_UNDER_PARENT = ["m", "a"] as const;
const CHILD_NAMES = ["x", "y"] as const;
const TWIN_NAME = "t";

/** What every route of a case is drawn against. */
type Scope = Pick<CaseInput, "root" | "names">;

function pathOf(
  name: string,
  { kind, param: pick, repeatsRoot }: Shape,
  { root, names }: Scope,
): string {
  const param = names[pick];
  const repeated = root.startsWith("/:lang") && repeatsRoot ? "/:lang" : "";

  switch (kind) {
    case "static": {
      return `/${name}`;
    }
    case "param": {
      return `/${name}/:${param}`;
    }
    case "splat": {
      return `/${name}/*${param}`;
    }
    case "query": {
      return `/${name}?${param}`;
    }
    case "markedQuery": {
      return `/${name}?:${param}`;
    }
    case "absolute": {
      return `~/${name}${repeated}`;
    }
    case "absoluteParam": {
      return `~/${name}${repeated}/:${param}`;
    }
    case "intoSplat": {
      return `~${repeated}/${TABLE_NAMES[0]}/${CHILD_NAMES[pick]}`;
    }
    case "intoSplatParam": {
      return `~${repeated}/${TABLE_NAMES[0]}/:${param}`;
    }
    case "intoSplatRest": {
      return `~${repeated}/${TABLE_NAMES[0]}/${CHILD_NAMES[pick]}/*${param}`;
    }
    case "empty": {
      return "";
    }
    case "emptyQuery": {
      return `?${param}`;
    }
    case "slash": {
      return "/";
    }
  }
}

function routeOf(name: string, shape: Shape, scope: Scope): RouteDef {
  const route: RouteDef = { name, path: pathOf(name, shape, scope) };

  if (shape.defaults !== null) {
    route.defaultParams = {
      [scope.names[shape.defaults.key]]: shape.defaults.value,
    };
  }

  if (shape.codec !== null) {
    route[shape.codec] = CODEC;
  }

  if (shape.children.length > 0) {
    route.children = routesOf(shape.children, CHILD_NAMES, scope);
  }

  return route;
}

function routesOf(
  shapes: readonly Shape[],
  names: readonly string[],
  scope: Scope,
): RouteDef[] {
  return shapes.map((shape, i) => routeOf(names[i], shape, scope));
}

function walk(
  routes: readonly RouteDef[],
  prefix: string,
  visit: (route: RouteDef, fullName: string) => void,
): void {
  for (const route of routes) {
    const fullName = prefix === "" ? route.name : `${prefix}.${route.name}`;

    visit(route, fullName);
    walk(route.children ?? [], fullName, visit);
  }
}

/** Every route by its full name, a top-level one named under `prefix`. */
function byName(
  routes: readonly RouteDef[],
  prefix = "",
): Map<string, RouteDef> {
  const found = new Map<string, RouteDef>();

  walk(routes, prefix, (route, fullName) => {
    found.set(fullName, route);
  });

  return found;
}

const fullNamesOf = (routes: readonly RouteDef[], prefix = ""): string[] => [
  ...byName(routes, prefix).keys(),
];

/**
 * Gives the routes static forwards among `names` and the home page, one pick per
 * route in walk order, starting at pick `from`. Returns the next pick. Under a
 * parent a pick may name its target by the short name.
 */
function assignForwards(
  picks: CaseInput["forwards"],
  from: number,
  routes: readonly RouteDef[],
  names: readonly string[],
  parent = "",
): number {
  const targets = [HOME.name, ...names];
  let next = from;

  walk(routes, parent, (route, fullName) => {
    const pick = picks[next % picks.length];

    next++;

    if (pick === null) {
      return;
    }

    const target = targets[pick.target % targets.length];

    if (target !== fullName) {
      route.forwardTo =
        parent !== "" && pick.short
          ? target.slice(target.lastIndexOf(".") + 1)
          : target;
    }
  });

  return next;
}

/** The `update` of a case, against the routes of its table. */
function updateOf(
  routes: ReadonlyMap<string, RouteDef>,
  { patch: shape, names }: CaseInput,
): Operation {
  const routeNames = [...routes.keys()];
  const name = routeNames[shape.route % routeNames.length];
  const patch: Patch = {};

  if (shape.forward !== "leave") {
    const others = [HOME.name, ...routeNames].filter((other) => other !== name);

    patch.forwardTo = {
      set: others[shape.target % others.length],
      clear: null,
      empty: "",
      nowhere: "ghost",
    }[shape.forward];
  }

  if (shape.defaults !== null) {
    patch.defaultParams = { [names[shape.defaults]]: "7" };
  }

  if (shape.codec !== null) {
    patch[shape.codec] =
      routes.get(name)?.[shape.codec] === undefined ? CODEC : null;
  }

  return { door: "update", name, patch };
}

/**
 * A further route for `batch` that has the name of one of its own, or of one of
 * the `held` it joins, and a URL of its own; or that one's path, and a name of
 * its own.
 */
function twinsOf(
  twin: Twin | null,
  batch: readonly RouteDef[],
  held: readonly RouteDef[] = [],
): RouteDef[] {
  if (twin === null) {
    return [];
  }

  return { batch, table: held }[twin.of]
    .slice(0, 1)
    .map(({ name, path }) =>
      twin.shares === "name"
        ? { name, path: "/twin" }
        : { name: TWIN_NAME, path },
    );
}

/** The operation of a case, on a table that holds `drawn` besides the home page. */
function operationOf(
  input: CaseInput,
  drawn: readonly RouteDef[],
  firstPick: number,
): Operation {
  const { door, forwards: picks, routePick, twin } = input;
  const routes = byName(drawn);
  const tableNames = [...routes.keys()];

  switch (door) {
    case "createRouter":
    case "setRootPath": {
      return { door };
    }
    case "add":
    case "replace": {
      const batch = routesOf(input.batch, BATCH_NAMES, input);
      const own = fullNamesOf(batch);
      const names = door === "add" ? [...tableNames, ...own] : own;

      assignForwards(picks, firstPick, batch, names);
      batch.push(...twinsOf(twin, batch, door === "add" ? [HOME] : []));

      return { door, batch: door === "add" ? batch : [HOME, ...batch] };
    }
    case "addUnderParent": {
      const parent = tableNames[routePick % tableNames.length];
      const batch = routesOf(input.batch, BATCH_NAMES_UNDER_PARENT, input);
      const names = [...tableNames, ...fullNamesOf(batch, parent)];

      assignForwards(picks, firstPick, batch, names, parent);
      batch.push(...twinsOf(twin, batch, routes.get(parent)?.children ?? []));

      return { door, batch, parent };
    }
    case "update": {
      return updateOf(routes, input);
    }
    case "remove": {
      const targets = [...routes.values()].flatMap(
        ({ forwardTo }) => forwardTo ?? [],
      );
      // The end of a chain of two forwards, when there is one: its removal
      // leaves the first of them where the second began.
      const ends = targets.flatMap(
        (target) => routes.get(target)?.forwardTo ?? [],
      );
      const names = [ends, targets, tableNames].find(
        (candidates) => candidates.length > 0,
      )!;

      return { door, name: names[routePick % names.length] };
    }
  }
}

function caseOf(input: CaseInput, installed: Installed): Case {
  const { door, root, names, forwards: picks } = input;
  const drawn = routesOf(input.table, TABLE_NAMES, input);
  // `replace` discards the table it starts from, its forwards with it.
  const firstPick =
    door === "replace"
      ? 0
      : assignForwards(picks, 0, drawn, fullNamesOf(drawn));

  const table = [HOME, ...drawn];

  // The doors that judge the whole table; the others start from one they take.
  if (TABLE_DOORS.some((tableDoor) => tableDoor === door)) {
    table.push(...twinsOf(input.twin, drawn));
  }

  const tableNames = fullNamesOf(table);

  return {
    rootPath: root.replace("*", () => names[0]),
    table,
    operation: operationOf(input, drawn, firstPick),
    defaultRoute:
      input.defaultPick === null
        ? ""
        : tableNames[input.defaultPick % tableNames.length],
    installed,
  };
}

/** `routes` without `name`, what is under it and the forwards that lead there. */
function withoutRoute(
  routes: readonly RouteDef[],
  name: string,
  prefix = "",
): RouteDef[] {
  return routes.flatMap(({ forwardTo, children = [], ...kept }) => {
    const fullName = `${prefix}${kept.name}`;

    return fullName === name
      ? []
      : [
          {
            ...kept,
            forwardTo: `${forwardTo}.`.startsWith(`${name}.`)
              ? undefined
              : forwardTo,
            children: withoutRoute(children, name, `${fullName}.`),
          },
        ];
  });
}

/** The table an operation leaves when nothing refuses it. */
function tableAfter({ table, operation }: Case): RouteDef[] {
  const after = structuredClone(table);

  switch (operation.door) {
    case "createRouter":
    case "setRootPath": {
      return after;
    }
    case "add": {
      return [...after, ...structuredClone(operation.batch)];
    }
    case "replace": {
      return structuredClone(operation.batch);
    }
    case "addUnderParent": {
      const parent = byName(after).get(operation.parent)!;

      parent.children = [
        ...(parent.children ?? []),
        ...structuredClone(operation.batch),
      ];

      return after;
    }
    case "update": {
      const { name, patch } = operation;

      for (const [field, value] of Object.entries(patch)) {
        if (value !== "") {
          Object.assign(byName(after).get(name)!, {
            [field]: value ?? undefined,
          });
        }
      }

      return after;
    }
    case "remove": {
      return withoutRoute(after, operation.name);
    }
  }
}

// =============================================================================
// The two routers, and the one whose forwards nobody judges
// =============================================================================

/** How a table spells its forwards: by name, or as callbacks answering it. */
type Spelling = "name" | "callback";

const passThrough: NonNullable<Route["decodeParams"]> = (channels) => channels;

/** `fields` as one router takes them, sharing no object with another's. */
const handedOver = (fields: object, spelling: Spelling): object =>
  Object.fromEntries(
    Object.entries(fields)
      .filter(([, value]) => value !== undefined)
      .map(([field, value]: [string, unknown]) => {
        if (value === CODEC) {
          return [field, passThrough];
        }

        if (field === "children") {
          return [field, routesFrom(value as RouteDef[], spelling)];
        }

        return field === "forwardTo" && spelling === "callback"
          ? [field, () => value]
          : [field, structuredClone(value)];
      }),
  );

function routesFrom(
  routes: readonly RouteDef[],
  spelling: Spelling = "name",
): Route[] {
  return routes.map((route) => handedOver(route, spelling) as Route);
}

const OPTIONS = { allowNotFound: true, logger: { level: "none" } } as const;

/** A URL of no table, so that `start()` opens none of the routes it judges. */
const NOWHERE = "/none/of/the/table";

function operate(router: Router, operation: Operation): void {
  const routes = getRoutesApi(router);

  switch (operation.door) {
    case "createRouter":
    case "setRootPath": {
      return;
    }
    case "add": {
      routes.add(routesFrom(operation.batch));

      return;
    }
    case "addUnderParent": {
      routes.add(routesFrom(operation.batch), { parent: operation.parent });

      return;
    }
    case "replace": {
      routes.replace(routesFrom(operation.batch));

      return;
    }
    case "update": {
      routes.update(operation.name, handedOver(operation.patch, "name"));

      return;
    }
    case "remove": {
      routes.remove(operation.name);
    }
  }
}

interface Refusal {
  /** The call that refuses the case. */
  readonly call: Door | "usePlugin" | "start";
  readonly message: string;
  /** Whose refusal it is: core's own, or a check's of the plugin. */
  readonly by: "core" | "the plugin";
}

/** Where core asks the checks about the calls of a case. */
const POSITIONS = [
  "setRootPath:entry",
  "addRoute:batch",
  "replaceRoutes:batch",
  "updateRoute:entry",
  "removeRoute:entry",
  "start:entry",
] as const;

/**
 * The router a case leaves running, or what refused the case on the way. `null`
 * when that is the table another door starts from: `createRouter` and
 * `setRootPath` are the doors that judge it.
 */
async function outcomeOf(
  { rootPath, table, operation, defaultRoute, installed }: Case,
  withPlugin: boolean,
): Promise<Router | Refusal | null> {
  const { door } = operation;
  let call: Refusal["call"] = "createRouter";
  let isJudged = TABLE_DOORS.some((tableDoor) => tableDoor === door);
  const isRootSetLast = door === "setRootPath";
  // The calls that come before the plugin, and those it lets through: a check
  // registered after its own is asked once they all have.
  const passed = new Set<Refusal["call"]>([
    "createRouter",
    ...(isRootSetLast ? [] : (["setRootPath"] as const)),
    ...(installed === "after" ? [door] : []),
  ]);

  try {
    const router = createRouter(routesFrom(table), {
      ...OPTIONS,
      defaultRoute,
    });
    const api = getPluginApi(router);
    const setRoot = (): void => {
      call = "setRootPath";
      api.setRootPath(rootPath);
    };
    const install = (): void => {
      if (!withPlugin) {
        return;
      }

      call = "usePlugin";
      router.usePlugin(validationPlugin());

      for (const position of POSITIONS) {
        api.addCheck(position, () => {
          passed.add(call);
        });
      }
    };
    const change = (): void => {
      isJudged = true;
      call = door;
      operate(router, operation);
    };
    const before = isRootSetLast
      ? [install, setRoot, change]
      : [setRoot, install, change];

    for (const step of installed === "before"
      ? before
      : [setRoot, change, install]) {
      step();
    }

    call = "start";
    await router.start(NOWHERE);

    return router;
  } catch (error) {
    return isJudged
      ? {
          call,
          message: (error as Error).message,
          by: withPlugin && !passed.has(call) ? "the plugin" : "core",
        }
      : null;
  }
}

interface TreeNode {
  readonly path: string;
  readonly children: ReadonlyMap<string, TreeNode>;
}

function routeNamesOf(router: Router): string[] {
  const names: string[] = [];
  const visit = (node: TreeNode, prefix: string): void => {
    for (const [name, child] of node.children) {
      const fullName = prefix === "" ? name : `${prefix}.${name}`;

      names.push(fullName);
      visit(child, fullName);
    }
  };

  visit(getPluginApi(router).getTree(), "");

  return names;
}

interface Breakage {
  readonly route: string;
  readonly how: "build" | "unknown" | "match" | "roundtrip";
  readonly message: string;
}

/** The names of one marker a path binds: `:` params or `*` splats. */
const boundBy = (marker: ":" | "*", path: string): string[] =>
  path
    .split("?", 1)[0]
    .split("/")
    .filter((segment) => segment.startsWith(marker))
    .map((segment) => segment.slice(1));

/** The route `name` with every route above it, the root first. */
function nodesTo(router: Router, name: string): TreeNode[] {
  let node = getPluginApi(router).getTree() as TreeNode;
  const nodes = [node];

  for (const segment of name.split(".")) {
    node = node.children.get(segment)!;
    nodes.push(node);
  }

  return nodes;
}

const MISSING_PARAM = /Missing required param '([^']+)'/u;

const SPLAT_VALUE = "rest";

/**
 * The params of `name` a caller gives: every `:param` bound on the way to it,
 * the root path's included, and a splat where `buildPath` asks for it — bare
 * core's own word on what the URL carries.
 */
function ownParamsOf(router: Router, name: string): Params {
  const paths = nodesTo(router, name).map(({ path }) => path);
  const own: Params = {};

  for (const [i, param] of paths
    .flatMap((path) => boundBy(":", path))
    .entries()) {
    own[param] = `v${i}`;
  }

  // A `null` fills no slot, whatever the route's defaults hold.
  for (const splat of paths.flatMap((path) => boundBy("*", path))) {
    try {
      router.buildPath(name, { ...own, [splat]: own[splat] ?? null });
    } catch (error) {
      if (MISSING_PARAM.exec((error as Error).message)?.[1] === splat) {
        own[splat] = SPLAT_VALUE;
      }
    }
  }

  return own;
}

const isIndexPath = (path: string): boolean =>
  ["", "/"].includes(path.split("?", 1)[0]);

/** Whether `name` yields its URL to an index route under it. */
const yieldsToIndex = (router: Router, name: string): boolean =>
  [...nodesTo(router, name).at(-1)!.children.values()].some(({ path }) =>
    isIndexPath(path),
  );

/**
 * `state`, with a splat's value of one segment made longer: such a URL can be a
 * param route's beside the splat, and the longer ones are the splat's own.
 */
function pastParamRoutes(router: Router, state: State): State {
  const own = ownParamsOf(router, state.name);
  const splat = Object.keys(own).find((key) => own[key] === SPLAT_VALUE) ?? "";
  const value: unknown = state.params[splat];

  return typeof value === "string" && /^[^/]+$/u.test(value)
    ? getPluginApi(router).buildNavigationState(state.name, {
        ...state.params,
        [splat]: `${value}/${SPLAT_VALUE}`,
      })!
    : state;
}

/** Why `name` does not survive a build and a match, or `null` when it does. */
function breakageOf(router: Router, name: string): Breakage | null {
  const api = getPluginApi(router);
  const params = ownParamsOf(router, name);
  let state: ReturnType<typeof api.buildNavigationState>;

  try {
    state = api.buildNavigationState(name, params);
  } catch (error) {
    return { route: name, how: "build", message: (error as Error).message };
  }

  if (state === undefined) {
    return { route: name, how: "unknown", message: "" };
  }

  if (yieldsToIndex(router, state.name)) {
    return null;
  }

  const sent = pastParamRoutes(router, state);
  const matched = api.matchPath(sent.path);

  if (matched?.name !== sent.name) {
    return { route: name, how: "match", message: sent.path };
  }

  const lost = Object.keys(ownParamsOf(router, sent.name)).filter(
    (key) => matched.params[key] !== sent.params[key],
  );

  return lost.length > 0
    ? { route: name, how: "roundtrip", message: lost.join(", ") }
    : null;
}

const breakagesOf = (router: Router): Breakage[] =>
  routeNamesOf(router)
    .map((name) => breakageOf(router, name))
    .filter((breakage) => breakage !== null);

const MISPLACED_PARAM = /declares `([^`]+)` as a query param/u;

/**
 * Whether a codec answers for what stops a forward: registration then promises
 * nothing about it, and neither does the oracle. Either codec may fill a param.
 * Only the source's may move one, and only one its URL carries.
 */
function isCodecAnswered(
  router: Router,
  { route, message }: Breakage,
): boolean {
  const routes = getRoutesApi(router);
  const source = routes.get(route);
  let end = source;

  while (typeof end?.forwardTo === "string") {
    end = routes.get(end.forwardTo);
  }

  if (end === source) {
    return false;
  }

  const isDecoded = source?.decodeParams !== undefined;
  const misplaced = MISPLACED_PARAM.exec(message)?.[1];

  return misplaced === undefined
    ? MISSING_PARAM.test(message) &&
        (isDecoded || end?.encodeParams !== undefined)
    : isDecoded && Object.hasOwn(ownParamsOf(router, route), misplaced);
}

/** Whether the table a case asks for works, its forwards judged by nobody. */
function worksUnjudged(testCase: Case): boolean {
  try {
    const router = createRouter(
      routesFrom(tableAfter(testCase), "callback"),
      OPTIONS,
    );

    getPluginApi(router).setRootPath(testCase.rootPath);

    return breakagesOf(router).length === 0;
  } catch {
    return false;
  }
}

// =============================================================================
// The verdict
// =============================================================================

type Verdict =
  | { readonly kind: "skipped" }
  | { readonly kind: "taken"; readonly router: Router }
  | ({ readonly kind: "refused" } & Refusal)
  | { readonly kind: "divergent"; readonly what: string };

const printed = (value: unknown): string =>
  JSON.stringify(value, (_key, item: unknown) =>
    item === undefined ? "<undefined>" : item,
  );

const divergent = (what: string): Verdict => ({ kind: "divergent", what });

const isRefusal = (outcome: Router | Refusal): outcome is Refusal =>
  "call" in outcome;

const worded = (outcome: Router | Refusal): string =>
  isRefusal(outcome)
    ? `refused by ${outcome.by} at ${outcome.call}: ${outcome.message}`
    : "taken";

const parted = (bare: Router | Refusal, plugged: Router | Refusal): Verdict =>
  divergent(`bare: ${worded(bare)}; with the plugin: ${worded(plugged)}`);

async function judge(testCase: Case): Promise<Verdict> {
  const bare = await outcomeOf(testCase, false);
  const plugged = await outcomeOf(testCase, true);

  if (bare === null || plugged === null) {
    return { kind: "skipped" };
  }

  if (isRefusal(bare)) {
    if (!isDeepStrictEqual(plugged, bare)) {
      return parted(bare, plugged);
    }

    // A refusal carries a bracketed head (`[router.addRoute] …`); an internal
    // error does not.
    if (!bare.message.startsWith("[")) {
      return divergent(`both throw ${bare.message}`);
    }

    return worksUnjudged(testCase)
      ? divergent(`both refuse a table that works: ${bare.message}`)
      : { kind: "refused", ...bare };
  }

  if (isRefusal(plugged)) {
    return parted(bare, plugged);
  }

  const broken = breakagesOf(bare).filter(
    (breakage) => !isCodecAnswered(bare, breakage),
  );

  return broken.length > 0
    ? divergent(`both take a table that does not work: ${printed(broken)}`)
    : { kind: "taken", router: bare };
}

// =============================================================================
// What a case is a witness of
// =============================================================================

const NON_WORD_PARAM = /:(?:user-id|ид|1d)/u;

/** The paths above a route: the root path, then each route it is under. */
function pathsAbove(
  paths: ReadonlyMap<string, string>,
  name: string,
): string[] {
  const segments = name.split(".").slice(0, -1);

  return [
    "",
    ...segments.map((_, i) => segments.slice(0, i + 1).join(".")),
  ].map((above) => paths.get(above) ?? "");
}

/** Whether the `~` route `name` leaves out a param bound above it. */
function dropsParam(paths: ReadonlyMap<string, string>, name: string): boolean {
  const kept = boundBy(":", paths.get(name) ?? "");

  return pathsAbove(paths, name)
    .flatMap((path) => boundBy(":", path))
    .some((param) => !kept.includes(param));
}

const UNDER_PARENT = "a forward inside a batch under a parent (#2566)";
const NON_WORD = "a forward with a param name that is not a word (#2569)";
const DROPPED_PARAM = "a `~` route that drops a param bound above it (#2570)";
const ROOT_PARAM =
  "a forward to a `~` route that repeats the root path's param (#2570)";
const INNER_SPLAT = "a forward to a route below a splat (#2570)";

/**
 * The shapes the fixed members of #2577 failed on: a forward inside a batch
 * under a parent (#2566), a forward with a param name that is not a word at
 * either end (#2569), a `~` route that drops a param bound above it, and a
 * forward to a route whose URL carries other params than the routes it is under
 * declare (#2570). Counted so that their return stays in reach.
 */
function witnessesOf(testCase: Case): string[] {
  const { rootPath, operation } = testCase;
  const routes = byName(tableAfter(testCase));
  const paths = new Map<string, string>([["", rootPath]]);
  const forwards: [string, string][] = [];

  for (const [name, { path, forwardTo }] of routes) {
    paths.set(name, path);

    if (forwardTo !== undefined) {
      forwards.push([name, forwardTo]);
    }
  }

  const targets = forwards.map(([, target]) => target);
  const parent = operation.door === "addUnderParent" ? operation.parent : null;
  const shapes: readonly (readonly [string, boolean])[] = [
    [
      UNDER_PARENT,
      parent !== null &&
        forwards.some((ends) =>
          ends.every((end) => end.startsWith(`${parent}.`)),
        ),
    ],
    [
      NON_WORD,
      forwards.flat().some((end) => NON_WORD_PARAM.test(paths.get(end) ?? "")),
    ],
    [
      DROPPED_PARAM,
      [...paths].some(
        ([name, path]) => path.startsWith("~") && dropsParam(paths, name),
      ),
    ],
    [
      ROOT_PARAM,
      boundBy(":", rootPath).length > 0 &&
        targets.some((target) => /^~.*\/:lang/u.test(paths.get(target) ?? "")),
    ],
    [
      INNER_SPLAT,
      targets.some((target) =>
        pathsAbove(paths, target).some((path) => boundBy("*", path).length > 0),
      ),
    ],
  ];

  return shapes.filter(([, met]) => met).map(([shape]) => shape);
}

const SPLAT_URL = "a page under a splat refused for its URL (#3381)";
const SPLAT_REST = "a catch-all under a splat refused for its URLs (#3381)";
const ONE_PLACE = "two index routes refused at one place (#3381)";
const YIELDED = "a route that yields its URL to its index route (#3381)";
const PATH_REPEATED = "a path written twice in one batch";
const PATH_HELD = "a path the table already holds";

const ONE_URL =
  /^\[router\] Duplicate route path: routes "([^"]+)" and "([^"]+)"/u;

/** Every route of the batch the case hands over, by its full name. */
function batchNamesOf({ table, operation }: Case): string[] {
  if (!("batch" in operation)) {
    return fullNamesOf(table);
  }

  return fullNamesOf(
    operation.batch,
    operation.door === "addUnderParent" ? operation.parent : "",
  );
}

/** What a refusal of two routes at one URL is counted under; none for another. */
function refusedPair(testCase: Case, { call, message }: Refusal): string[] {
  const table = byName(tableAfter(testCase));
  const names = ONE_URL.exec(message)?.slice(1) ?? [];
  const pair = names.map((name) => ({
    path: table.get(name)!.path,
    above: table.get(name.split(".").slice(0, -1).join("."))?.path,
  }));

  if (names.some((name) => name.split(".").at(-1) === TWIN_NAME)) {
    return [
      names.every((name) => batchNamesOf(testCase).includes(name))
        ? `${PATH_REPEATED}: ${call}`
        : `${PATH_HELD}: ${call}`,
    ];
  }

  const underSplat = pair.find(
    ({ path, above }) => above?.includes("*") && !path.startsWith("~"),
  );

  if (underSplat !== undefined) {
    return [underSplat.path.includes("*") ? SPLAT_REST : SPLAT_URL];
  }

  return pair.length > 0 && pair.every(({ path }) => isIndexPath(path))
    ? [ONE_PLACE]
    : [];
}

/** Whether a route of the table has an index route under it. */
const isYielding = (testCase: Case): boolean =>
  [...byName(tableAfter(testCase))].some(
    ([name, { path }]) => name.includes(".") && isIndexPath(path),
  );

const GONE_DEFAULT =
  "a default route gone from the table before the plugin comes (#3516)";

/** Whether the operation leaves a table that lacks the router's default. */
const hasGoneDefault = (testCase: Case): boolean =>
  testCase.defaultRoute !== "" &&
  !byName(tableAfter(testCase)).has(testCase.defaultRoute);

const BY_DEFAULT = "a forward whose param a default fills (#2572)";
const BY_ROOT = "a forward whose param the root path fills (#2572)";
const PAST_ROUTE = "a forward past a route it could not stop at (#2572)";

/**
 * What the forwards of a table that works would fail without. A judgement that
 * leaves one of them out refuses the table falsely.
 */
function followedThrough(testCase: Case): string[] {
  if (!worksUnjudged(testCase)) {
    return [];
  }

  const targets = new Set(
    [...byName(tableAfter(testCase)).values()].map((route) => route.forwardTo),
  );
  const edited = (edit: (route: RouteDef, name: string) => void): Case => {
    const table = tableAfter(testCase);

    walk(table, "", edit);

    return { ...testCase, table, operation: { door: "createRouter" } };
  };
  const ways: readonly (readonly [string, Case])[] = [
    [
      BY_DEFAULT,
      edited((route) => {
        delete route.defaultParams;
      }),
    ],
    [BY_ROOT, { ...testCase, rootPath: "" }],
    [
      PAST_ROUTE,
      edited((route, name) => {
        if (targets.has(name)) {
          delete route.forwardTo;
        }
      }),
    ],
  ];

  return ways.filter(([, rest]) => !worksUnjudged(rest)).map(([way]) => way);
}

/** What a table says of each route, in one form for a router's and a case's. */
const described = (
  routes: readonly (readonly [string, RouteDef | Route | undefined])[],
): object =>
  Object.fromEntries(
    routes.map(([name, route]) => [
      name,
      {
        forwardTo: route?.forwardTo,
        defaultParams: JSON.stringify(route?.defaultParams ?? {}),
        decodes: route?.decodeParams !== undefined,
        encodes: route?.encodeParams !== undefined,
      },
    ]),
  );

/** Whether the router holds the table its case asks for, as `tableAfter` has it. */
function isModelled(testCase: Case, router: Router): boolean {
  const routes = getRoutesApi(router);

  return isDeepStrictEqual(
    described(
      routeNamesOf(router).map((name) => [name, routes.get(name)] as const),
    ),
    described([...byName(tableAfter(testCase))]),
  );
}

/** What is wrong with a verdict, each with the case it is about. */
function faultsOf(testCase: Case, verdict: Verdict): string[] {
  const faults: string[] = [];

  if (verdict.kind === "divergent") {
    faults.push(verdict.what);
  } else if (verdict.kind === "taken") {
    if (witnessesOf(testCase).includes(DROPPED_PARAM)) {
      faults.push("both take a `~` route that drops a param bound above it");
    }

    if (!isModelled(testCase, verdict.router)) {
      faults.push("the router holds another table than `tableAfter` says");
    }
  }

  return faults.map((fault) => `${fault} — in ${printed(testCase)}`);
}

const NAME_REPEATED = "a name taken twice in one batch";
const NAME_HELD = "a name the table already holds";
const EMPTY_FORWARD = "an update that hands an empty forward (#1797)";

/** What a refusal of a name taken twice is counted under; none for another. */
const refusedName = ({ call, message }: Refusal): string[] =>
  [
    [NAME_REPEATED, /^\[[^\]]+\] Duplicate route "[^"]+" in batch$/u] as const,
    [NAME_HELD, /^\[[^\]]+\] Route "[^"]+" already exists$/u] as const,
  ]
    .filter(([, words]) => words.test(message))
    .map(([why]) => `${why}: ${call}`);

const handsEmptyForward = ({ operation }: Case): boolean =>
  operation.door === "update" && operation.patch.forwardTo === "";

const CIRCULAR = "a chain of forwards refused for its circle";
const NO_ROUTE = "a forward refused for a target no route has the name of";

/** What a refusal of where a forward leads is counted under; none for another. */
const refusedChain = ({ message }: Refusal): string[] =>
  [
    [CIRCULAR, "Circular forwardTo: "] as const,
    [NO_ROUTE, "does not exist for route"] as const,
  ]
    .filter(([, words]) => message.includes(words))
    .map(([why]) => why);

const UNFILLED = "a forward refused for a param nothing fills (#2572)";
const MISPLACED =
  "a forward refused for a name the target declares as query (#2572)";

/** What a refusal of a forward's params is counted under; none for another. */
function refusedForward({ call, message }: Refusal): string[] {
  const why = [
    [UNFILLED, "requires params ["],
    [MISPLACED, "whose `forwardTo` leads to it"],
  ].find(([, words]) => message.includes(words))?.[0];

  return why === undefined ? [] : [why, `refused forwards: ${call}`];
}

/**
 * What a case is counted towards. A table refused for another reason says
 * nothing of its forwards.
 *
 * A plugin that comes after the operation asked nothing at its door, and is on
 * neither router when that door refuses. Such a case counts for the table the
 * plugin met, and for nothing else.
 */
function countedFor(testCase: Case, verdict: Verdict): string[] {
  const { door } = testCase.operation;

  if (testCase.installed === "after") {
    return verdict.kind !== "refused" && hasGoneDefault(testCase)
      ? [GONE_DEFAULT]
      : [];
  }

  const reached = [verdict.kind, door];
  const shapes = witnessesOf(testCase);

  if (verdict.kind !== "refused") {
    return [
      ...reached,
      ...shapes,
      ...followedThrough(testCase),
      ...(isYielding(testCase) ? [YIELDED] : []),
      ...(handsEmptyForward(testCase) ? [EMPTY_FORWARD] : []),
    ];
  }

  const refused = [
    ...refusedName(verdict),
    ...refusedForward(verdict),
    ...refusedPair(testCase, verdict),
  ];

  return refused.length > 0
    ? [...reached, ...shapes, ...refused]
    : [
        ...reached,
        ...shapes.filter((shape) => shape === DROPPED_PARAM),
        ...refusedChain(verdict),
      ];
}

// =============================================================================
// Properties
// =============================================================================

describe("the plugin's verdict on a route table, held to bare core's (#2577)", () => {
  test.prop([caseArbitrary], { numRuns: NUM_RUNS.thorough * 5 })(
    "the two agree, take what works and refuse what does not",
    async (input) => {
      for (const installed of INSTALLED) {
        const testCase = caseOf(input, installed);
        const verdict = await judge(testCase);

        expect(faultsOf(testCase, verdict)).toStrictEqual([]);
      }
    },
  );

  it("both verdicts are common, and every door, refusal and shape is reached", async () => {
    const SAMPLES = 3000;
    const seen = new Map<string, number>();
    const faults: string[] = [];
    const count = (kinds: readonly string[]): void => {
      for (const kind of kinds) {
        seen.set(kind, (seen.get(kind) ?? 0) + 1);
      }
    };

    for (const input of await fc.sample(caseArbitrary, {
      numRuns: SAMPLES,
      seed: 2577,
    })) {
      for (const installed of INSTALLED) {
        const testCase = caseOf(input, installed);
        const verdict = await judge(testCase);

        if (verdict.kind === "skipped") {
          continue;
        }

        faults.push(...faultsOf(testCase, verdict));
        count(countedFor(testCase, verdict));
      }
    }

    const floors: readonly (readonly [string, number])[] = [
      ["taken", SAMPLES / 8],
      ["refused", SAMPLES / 10],
      ...[...TABLE_DOORS, ...CHANGE_DOORS].map(
        (door) => [door, SAMPLES / 30] as const,
      ),
      [UNDER_PARENT, SAMPLES / 300],
      [NON_WORD, SAMPLES / 20],
      [DROPPED_PARAM, SAMPLES / 100],
      [ROOT_PARAM, SAMPLES / 100],
      [INNER_SPLAT, SAMPLES / 100],
      [BY_DEFAULT, SAMPLES / 200],
      [BY_ROOT, SAMPLES / 300],
      [PAST_ROUTE, SAMPLES / 100],
      [UNFILLED, SAMPLES / 100],
      [MISPLACED, SAMPLES / 200],
      [SPLAT_URL, SAMPLES / 300],
      [SPLAT_REST, SAMPLES / 1000],
      [ONE_PLACE, SAMPLES / 300],
      [YIELDED, SAMPLES / 30],
      [EMPTY_FORWARD, SAMPLES / 200],
      [GONE_DEFAULT, SAMPLES / 100],
      [CIRCULAR, SAMPLES / 150],
      [NO_ROUTE, SAMPLES / 150],
      ...["createRouter", "add", "addUnderParent", "replace"].flatMap((door) =>
        [NAME_REPEATED, PATH_REPEATED].map(
          (twice) => [`${twice}: ${door}`, SAMPLES / 500] as const,
        ),
      ),
      ...[NAME_HELD, PATH_HELD].flatMap(
        (held) =>
          [
            [`${held}: add`, SAMPLES / 300],
            [`${held}: addUnderParent`, 1],
          ] as const,
      ),
      ...[...TABLE_DOORS, ...CHANGE_DOORS, "start"].map(
        (door) => [`refused forwards: ${door}`, SAMPLES / 1000] as const,
      ),
    ];

    expect(
      floors
        .filter(([kind, floor]) => (seen.get(kind) ?? 0) < floor)
        .map(([kind]) => kind),
    ).toStrictEqual([]);
    expect(faults).toStrictEqual([]);
  });
});

// =============================================================================
// Controls: the instrument, not the plugin
// =============================================================================

describe("the oracle (#2577)", () => {
  const bareRouterOf = (routes: readonly RouteDef[]): Router =>
    createRouter(routesFrom([HOME, ...routes]));
  /** What a case written by hand leaves plain. */
  const PLAIN = {
    rootPath: "",
    defaultRoute: "",
    installed: "before",
  } as const;
  const registered = (...table: RouteDef[]): Case => ({
    ...PLAIN,
    table,
    operation: { door: "createRouter" },
  });

  it("finds no breakage in a table whose forwards and paths work", () => {
    expect(
      breakagesOf(
        bareRouterOf([
          { name: "d", path: "/d/:id" },
          { name: "c", path: "/c/:id", forwardTo: "d" },
          { name: "p", path: "/p", children: [{ name: "k", path: "~/k" }] },
          // The URL of a route below a splat leaves the splat out.
          {
            name: "s",
            path: "/s/*rest",
            children: [
              { name: "x", path: "/x" },
              { name: "y", path: "~/y" },
            ],
          },
          { name: "e", path: "/e", forwardTo: "s.x" },
        ]),
      ),
    ).toStrictEqual([]);
  });

  it("finds a param the route's own URL reads back otherwise", () => {
    expect(
      breakagesOf(
        createRouter([
          {
            name: "c",
            path: "/c/:id",
            decodeParams: () => ({ params: { id: "other" }, search: {} }),
          },
        ]),
      ),
    ).toStrictEqual([{ route: "c", how: "roundtrip", message: "id" }]);
  });

  it("finds a URL that opens another route", () => {
    const declining = {
      decodeParams: () => {
        throw noMatch();
      },
    };

    expect(
      breakagesOf(
        createRouter([
          { name: "c", path: "/c/:id", ...declining },
          {
            name: "q",
            path: "/q",
            ...declining,
            children: [{ name: "i", path: "/" }],
          },
          {
            name: "p",
            path: "/p",
            children: [{ name: "i", path: "/", ...declining }],
          },
          {
            name: "k",
            path: "/k",
            ...declining,
            children: [{ name: "x", path: "/x" }],
          },
          { name: "rest", path: "/*rest" },
        ]),
      ),
    ).toStrictEqual([
      { route: "c", how: "match", message: "/c/v0" },
      { route: "p.i", how: "match", message: "/p" },
      { route: "k", how: "match", message: "/k" },
    ]);
  });

  it("judges a splat past the URLs of the param route beside it", () => {
    expect(
      breakagesOf(
        bareRouterOf([
          { name: "c", path: "/c/:id", forwardTo: "d" },
          { name: "d", path: "/d/*id" },
          { name: "e", path: "/d/:id" },
        ]),
      ),
    ).toStrictEqual([]);
  });

  it("gives a route the splat its own URL ends with", () => {
    const router = bareRouterOf([
      {
        name: "s",
        path: "/s/*rest",
        children: [{ name: "z", path: "/z/*tail" }],
      },
    ]);

    expect(ownParamsOf(router, "s")).toStrictEqual({ rest: "rest" });
    expect(ownParamsOf(router, "s.z")).toStrictEqual({ tail: "rest" });
  });

  it("counts a route as yielding its URL to an index route under it alone", () => {
    const page = (...children: RouteDef[]): Case =>
      registered({ name: "p", path: "/p", children }, HOME);

    expect(isYielding(page(HOME))).toBe(true);
    expect(isYielding(page({ name: "x", path: "/x" }))).toBe(false);
  });

  it("installs the plugin after the operation when the case says so", async () => {
    await expect(
      judge({
        ...PLAIN,
        installed: "after",
        table: [HOME],
        operation: {
          door: "add",
          batch: [{ name: "c", path: "/c", defaultParams: [] as never }],
        },
      }),
    ).resolves.toStrictEqual({
      kind: "divergent",
      what: 'bare: taken; with the plugin: refused by the plugin at usePlugin: [validation-plugin] validateRoutePropertiesStore: route "c" defaultParams must be a plain object, got array',
    });
  });

  it("hands both routers the default of the case", async () => {
    await expect(
      judge({ ...registered(HOME), defaultRoute: "ghost" }),
    ).resolves.toStrictEqual({
      kind: "divergent",
      what: 'both refuse a table that works: [router] defaultRoute "ghost" does not exist — declare the route, or pass a callback if it is added later',
    });
  });

  it("counts a plugin that comes after the operation for a gone default alone", async () => {
    const page: RouteDef = { name: "c", path: "/c" };
    const removed: Case = {
      ...PLAIN,
      table: [HOME, page],
      defaultRoute: page.name,
      operation: { door: "remove", name: page.name },
    };
    const refused: Case = {
      ...PLAIN,
      table: [HOME],
      defaultRoute: HOME.name,
      operation: { door: "replace", batch: [page, page] },
    };
    const countedAs = async (testCase: Case): Promise<string[]> =>
      countedFor(testCase, await judge(testCase));
    const afterIt = (testCase: Case): Promise<string[]> =>
      countedAs({ ...testCase, installed: "after" });

    await expect(
      Promise.all([
        countedAs(removed),
        afterIt(removed),
        afterIt({ ...removed, defaultRoute: HOME.name }),
        afterIt({ ...removed, defaultRoute: "" }),
        countedAs(refused),
        afterIt(refused),
      ]),
    ).resolves.toStrictEqual([
      ["taken", "remove"],
      [GONE_DEFAULT],
      [],
      [],
      ["refused", "replace", `${NAME_REPEATED}: replace`],
      [],
    ]);
  });

  it("counts a refusal of two routes at one URL by where they stand", async () => {
    const countedAs = async (...table: RouteDef[]): Promise<string[]> => {
      const testCase = registered(...table);

      return refusedPair(testCase, (await judge(testCase)) as Refusal);
    };
    const splat = (path: string): RouteDef => ({
      name: "a",
      path: "/a/*id",
      children: [{ name: "x", path }],
    });

    await expect(
      Promise.all([
        countedAs(splat("/x"), { name: "b", path: "/a/x" }),
        countedAs(splat("/x/*id"), { name: "b", path: "/a/x/*id" }),
        countedAs(splat("~/b"), { name: "b", path: "/b" }),
        countedAs({ name: "b", path: "" }, HOME),
        countedAs({ name: "b", path: "/b" }, { name: "c", path: "/b/" }),
        countedAs({ name: "b", path: "/b", forwardTo: "none" }),
      ]),
    ).resolves.toStrictEqual([
      [SPLAT_URL],
      [SPLAT_REST],
      [],
      [ONE_PLACE],
      [],
      [],
    ]);
  });

  it("tells a forward a navigation follows from one it cannot, with nobody to refuse either", () => {
    const source: RouteDef = { name: "c", path: "/c/:id", forwardTo: "d" };

    expect({
      filled: worksUnjudged(registered(source, { name: "d", path: "/d/:id" })),
      unfilled: worksUnjudged(
        registered(source, { name: "d", path: "/d/:id/:tab" }),
      ),
      misplaced: worksUnjudged(
        registered(source, { name: "d", path: "/d?id" }),
      ),
    }).toStrictEqual({ filled: true, unfilled: false, misplaced: false });
  });

  it("promises nothing about a forward a codec answers for", async () => {
    const codecs: readonly Pick<RouteDef, Codec>[] = [
      {},
      { decodeParams: CODEC },
      { encodeParams: CODEC },
    ];
    /** The verdict without a codec, with the source's and with the target's. */
    const verdictsOn = (
      page: Omit<RouteDef, "name">,
      source: Omit<RouteDef, "name">,
    ): Promise<string[]> =>
      Promise.all(
        codecs.map(async ({ decodeParams, encodeParams }) => {
          const { kind } = await judge(
            registered(
              { name: "d", ...page, encodeParams },
              { name: "c", ...source, forwardTo: "d", decodeParams },
            ),
          );

          return kind;
        }),
      );

    await expect(
      verdictsOn({ path: "/d/:id" }, { path: "/c" }),
    ).resolves.toStrictEqual(["refused", "taken", "taken"]);
    await expect(
      verdictsOn({ path: "/d?id" }, { path: "/c/:id" }),
    ).resolves.toStrictEqual(["refused", "taken", "refused"]);
    await expect(
      verdictsOn({ path: "/d?id" }, { path: "/c", defaultParams: { id: "7" } }),
    ).resolves.toStrictEqual(["refused", "refused", "refused"]);
  });

  it("excuses a codec for what it can change, and for nothing else", () => {
    const excused = (source: object, page: object): boolean[] => {
      const router = bareRouterOf([
        { name: "d", path: "/d/:id", ...page },
        { name: "c", path: "/c/:id", forwardTo: "d", ...source },
      ]);

      return [
        "Missing required param 'tab'",
        "declares `id` as a query param",
        "declares `tab` as a query param",
        "another route takes the URL",
      ].map((message) =>
        isCodecAnswered(router, { route: "c", how: "build", message }),
      );
    };

    expect({
      none: excused({}, {}),
      source: excused({ decodeParams: CODEC }, {}),
      target: excused({}, { encodeParams: CODEC }),
    }).toStrictEqual({
      none: [false, false, false, false],
      source: [true, true, false, false],
      target: [true, false, false, false],
    });
  });

  it("runs the plugin on one of the two routers: what it alone refuses is a divergence", async () => {
    await expect(
      judge({
        ...PLAIN,
        table: [HOME],
        operation: {
          door: "add",
          batch: [{ name: "c", path: "/c", defaultParams: [] as never }],
        },
      }),
    ).resolves.toStrictEqual({
      kind: "divergent",
      what: 'bare: taken; with the plugin: refused by the plugin at add: [router.addRoute] defaultParams must be an object for route "c", got array[0]',
    });
  });

  it("asks the plugin about the root path when that is set last", async () => {
    await expect(
      judge({
        ...PLAIN,
        rootPath: null as never,
        table: [HOME],
        operation: { door: "setRootPath" },
      }),
    ).resolves.toHaveProperty(
      "what",
      expect.stringContaining(
        "with the plugin: refused by the plugin at setRootPath: [router.setRootPath] rootPath must be a string, got null",
      ),
    );
  });

  it("tells whose refusal it is: the plugin's in core's own words is a divergence too", async () => {
    // Both refuse a reserved name, and the plugin's check is asked first.
    const words =
      '[router.removeRoute] Route name "@@home" uses the reserved "@@" prefix. Routes with this prefix are internal and cannot be modified through the public API.';

    await expect(
      judge({
        ...PLAIN,
        table: [HOME],
        operation: { door: "remove", name: "@@home" },
      }),
    ).resolves.toStrictEqual({
      kind: "divergent",
      what: `bare: refused by core at remove: ${words}; with the plugin: refused by the plugin at remove: ${words}`,
    });
  });
});
