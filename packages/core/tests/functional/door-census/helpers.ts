import { readFileSync } from "node:fs";

import * as ts from "typescript";

/**
 * What the door census reads off a component file or a `declare module` block,
 * shared by `application`, `core-config` and `total`.
 *
 * ⚑ **Where a component prop's value goes (#2343, #2342).** A prop is a DOOR
 * when its value reaches a router call or a decision about one, and RENDER
 * PLUMBING when it reaches only the renderer. A prop that reaches core only as
 * an untouched argument of a router method is a SITE: the crossing is the core
 * method's, and counting the prop beside it counts one crossing twice.
 *
 * The trace follows the value inside one component file:
 *
 * - **through locals** — a declaration, a class field or an assignment whose
 *   value mentions a traced name carries that name on;
 * - **through an event** — a handler that a prop holds can call off the event it
 *   is handed, and the component reads the event's `defaultPrevented`;
 * - **into a router call** — a call on the router, a call or a JSX element
 *   handed the router, or a hook that reads the router from context;
 * - **into a decision** — the condition of an `if` or a `?:` that holds a router
 *   call in a branch, or that returns before one later in the same function.
 *
 * ⚠ Names, not bindings: the walk keys a local by its text, so two locals of one
 * name in one file share what they carry. It over-reaches rather than under-reaches.
 * ⚠ A default the component writes is read only where a destructuring writes it;
 * the other shapes reach core through a helper and need it nowhere today.
 */
export type Reach = "door" | "plumbing" | "site";

/** How a component names its props. */
export type Seeds =
  /** `({ a, b: c = d, ...rest }) =>`, or Svelte's `let { … } = $props()`. */
  | { readonly kind: "destructure" }
  /** Angular: `readonly a = input(…)`, read as `this.a`. */
  | { readonly kind: "inputs" }
  /** `props.a`, `local.a`. */
  | { readonly kind: "member"; readonly objects: readonly string[] };

/** Hooks that read the router from context rather than being handed it. */
const CONTEXT_HOOKS = new Set(["useIsActiveRoute", "useRouteNode"]);

interface Seed {
  readonly prop: string;
  readonly defaulted: boolean;
}

interface RouterCall {
  readonly node: ts.Node;
  readonly args: readonly ts.Expression[];
  /** The callee is a method of the router itself. */
  readonly direct: boolean;
}

/** Traced key — a local's name, or `obj.name` — to the props it carries. */
type Carried = Map<string, Set<string>>;

const byName = (left: string, right: string): number =>
  left.localeCompare(right);

function sourceOf(
  file: string,
  text = readFileSync(file, "utf8"),
): ts.SourceFile {
  if (!file.endsWith(".svelte")) {
    return ts.createSourceFile(
      file,
      text,
      ts.ScriptTarget.Latest,
      true,
      file.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
    );
  }

  const open = text.indexOf(">", text.indexOf("<script"));
  const close = text.indexOf("</script>");

  if (open === -1 || close <= open) {
    throw new Error(`${file} has no <script> block`);
  }

  return ts.createSourceFile(
    `${file}.ts`,
    text.slice(open + 1, close),
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TS,
  );
}

function walk(node: ts.Node, visit: (node: ts.Node) => void): void {
  visit(node);
  ts.forEachChild(node, (child) => {
    walk(child, visit);
  });
}

/** Is this identifier a READ of a value, rather than a name being declared? */
function isReference(id: ts.Identifier): boolean {
  const parent = id.parent;

  if (
    (ts.isPropertyAccessExpression(parent) && parent.name === id) ||
    (ts.isPropertyAssignment(parent) && parent.name === id) ||
    (ts.isJsxAttribute(parent) && parent.name === id)
  ) {
    return false;
  }

  if (ts.isImportSpecifier(parent) || ts.isImportClause(parent)) {
    return false;
  }

  if (ts.isBindingElement(parent)) {
    return parent.name !== id && parent.propertyName !== id;
  }

  // A declaration's NAME is no read; its initializer is.
  return !(
    (ts.isVariableDeclaration(parent) ||
      ts.isParameter(parent) ||
      ts.isPropertyDeclaration(parent) ||
      ts.isMethodDeclaration(parent) ||
      ts.isFunctionDeclaration(parent) ||
      ts.isClassDeclaration(parent)) &&
    parent.name === id
  );
}

/** `name` for a local, `obj.name` for a member of a local or of `this`. */
function keyOf(node: ts.Node): string | undefined {
  if (ts.isIdentifier(node)) {
    return isReference(node) ? node.text : undefined;
  }

  if (
    ts.isPropertyAccessExpression(node) &&
    (ts.isIdentifier(node.expression) ||
      node.expression.kind === ts.SyntaxKind.ThisKeyword)
  ) {
    return `${node.expression.getText()}.${node.name.text}`;
  }

  return undefined;
}

function unwrap(node: ts.Expression): ts.Expression {
  let current = node;

  while (
    ts.isParenthesizedExpression(current) ||
    ts.isAsExpression(current) ||
    ts.isNonNullExpression(current) ||
    ts.isSatisfiesExpression(current)
  ) {
    current = current.expression;
  }

  return current;
}

function isRouterRef(node: ts.Expression): boolean {
  const bare = unwrap(node);

  return (
    (ts.isIdentifier(bare) && bare.text === "router" && isReference(bare)) ||
    (ts.isPropertyAccessExpression(bare) && bare.name.text === "router")
  );
}

/** The props a component destructures: `({ a, b: c = d })`, or `$props()`. */
function destructuredSeeds(sf: ts.SourceFile): Map<string, Seed> {
  let pattern: ts.ObjectBindingPattern | undefined;

  walk(sf, (node) => {
    if (
      pattern === undefined &&
      ts.isObjectBindingPattern(node) &&
      (ts.isParameter(node.parent) ||
        (ts.isVariableDeclaration(node.parent) &&
          node.parent.initializer !== undefined &&
          ts.isCallExpression(node.parent.initializer) &&
          node.parent.initializer.expression.getText() === "$props"))
    ) {
      pattern = node;
    }
  });

  const out = new Map<string, Seed>();

  for (const element of pattern?.elements ?? []) {
    if (element.dotDotDotToken === undefined && ts.isIdentifier(element.name)) {
      out.set(element.name.text, {
        prop: (element.propertyName ?? element.name).getText(),
        defaulted: element.initializer !== undefined,
      });
    }
  }

  return out;
}

/** Angular's signal inputs, read as `this.a`. */
function inputSeeds(sf: ts.SourceFile): Map<string, Seed> {
  const out = new Map<string, Seed>();

  walk(sf, (node) => {
    if (
      ts.isPropertyDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.initializer !== undefined &&
      ts.isCallExpression(node.initializer) &&
      node.initializer.expression.getText().split(".", 1)[0] === "input"
    ) {
      out.set(`this.${node.name.text}`, {
        prop: node.name.text,
        defaulted: false,
      });
    }
  });

  return out;
}

/** Every `obj.a` read off one of the named prop objects. */
function memberSeeds(
  sf: ts.SourceFile,
  objects: readonly string[],
): Map<string, Seed> {
  const out = new Map<string, Seed>();

  walk(sf, (node) => {
    if (
      ts.isPropertyAccessExpression(node) &&
      ts.isIdentifier(node.expression) &&
      objects.includes(node.expression.text)
    ) {
      out.set(node.getText(), { prop: node.name.text, defaulted: false });
    }
  });

  return out;
}

function readSeeds(sf: ts.SourceFile, seeds: Seeds): Map<string, Seed> {
  switch (seeds.kind) {
    case "destructure": {
      return destructuredSeeds(sf);
    }
    case "inputs": {
      return inputSeeds(sf);
    }
    default: {
      return memberSeeds(sf, seeds.objects);
    }
  }
}

function seedsOf(sf: ts.SourceFile, seeds: Seeds): Map<string, Seed> {
  const out = readSeeds(sf, seeds);

  // ⚠ Anti-vacuum: a component whose prop shape changed would trace nothing,
  // and "no prop reaches the router" must not read like a verdict.
  if (out.size === 0) {
    throw new Error(`${sf.fileName}: no props found to trace`);
  }

  return out;
}

function propsIn(carried: Carried, node: ts.Node): Set<string> {
  const out = new Set<string>();

  const visit = (current: ts.Node): void => {
    // A type carries no value.
    if (ts.isTypeNode(current)) {
      return;
    }

    const key = keyOf(current);

    for (const prop of key === undefined ? [] : (carried.get(key) ?? [])) {
      out.add(prop);
    }

    ts.forEachChild(current, visit);
  };

  visit(node);

  return out;
}

function carry(carried: Carried, key: string, props: Set<string>): boolean {
  const held = carried.get(key) ?? new Set<string>();
  const before = held.size;

  for (const prop of props) {
    held.add(prop);
  }

  carried.set(key, held);

  return held.size > before;
}

function bind(
  carried: Carried,
  name: ts.BindingName,
  props: Set<string>,
): boolean {
  if (ts.isIdentifier(name)) {
    return carry(carried, name.text, props);
  }

  let grew = false;

  for (const element of name.elements) {
    if (
      !ts.isOmittedExpression(element) &&
      bind(carried, element.name, props)
    ) {
      grew = true;
    }
  }

  return grew;
}

/** Vue's `watch(() => [a, b], ([a2, b2]) => …)` hands the tuple on by position. */
function carryTuple(carried: Carried, call: ts.CallExpression): boolean {
  const [getter, callback] = call.arguments;
  const body =
    getter !== undefined &&
    ts.isArrowFunction(getter) &&
    ts.isExpression(getter.body)
      ? unwrap(getter.body)
      : undefined;
  const target =
    callback !== undefined &&
    (ts.isArrowFunction(callback) || ts.isFunctionExpression(callback))
      ? callback.parameters[0]?.name
      : undefined;

  if (
    body === undefined ||
    !ts.isArrayLiteralExpression(body) ||
    target === undefined ||
    !ts.isArrayBindingPattern(target)
  ) {
    return false;
  }

  let grew = false;

  for (const [i, element] of target.elements.entries()) {
    const value = body.elements[i];

    if (
      value !== undefined &&
      !ts.isOmittedExpression(element) &&
      bind(carried, element.name, propsIn(carried, value))
    ) {
      grew = true;
    }
  }

  return grew;
}

/** `onClick(event)`: `event.defaultPrevented` is the handler's answer. */
function carryPrevented(carried: Carried, call: ts.CallExpression): boolean {
  const props = propsIn(carried, call.expression);
  let grew = false;

  for (const arg of call.arguments) {
    const key = keyOf(unwrap(arg));

    if (key !== undefined && carry(carried, `${key}.defaultPrevented`, props)) {
      grew = true;
    }
  }

  return grew;
}

/** One step of the walk through locals: did any key carry a new prop? */
function carryStep(carried: Carried, node: ts.Node): boolean {
  if (ts.isVariableDeclaration(node) && node.initializer !== undefined) {
    return bind(carried, node.name, propsIn(carried, node.initializer));
  }

  if (
    ts.isPropertyDeclaration(node) &&
    ts.isIdentifier(node.name) &&
    node.initializer !== undefined
  ) {
    return carry(
      carried,
      `this.${node.name.text}`,
      propsIn(carried, node.initializer),
    );
  }

  if (
    ts.isBinaryExpression(node) &&
    node.operatorToken.kind === ts.SyntaxKind.EqualsToken
  ) {
    const key = keyOf(node.left);

    return (
      key !== undefined && carry(carried, key, propsIn(carried, node.right))
    );
  }

  return (
    ts.isCallExpression(node) &&
    (carryTuple(carried, node) || carryPrevented(carried, node))
  );
}

function propagate(sf: ts.SourceFile, carried: Carried): void {
  for (let grew = true; grew;) {
    grew = false;

    walk(sf, (node) => {
      if (carryStep(carried, node)) {
        grew = true;
      }
    });
  }
}

function routerCallOf(node: ts.Node): RouterCall | undefined {
  if (ts.isCallExpression(node)) {
    const callee = unwrap(node.expression);
    const direct =
      ts.isPropertyAccessExpression(callee) && isRouterRef(callee.expression);

    return direct ||
      node.arguments.some((arg) => isRouterRef(arg)) ||
      (ts.isIdentifier(callee) && CONTEXT_HOOKS.has(callee.text))
      ? { node, args: node.arguments, direct }
      : undefined;
  }

  if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
    const values = node.attributes.properties.flatMap((attribute) =>
      ts.isJsxAttribute(attribute) &&
      attribute.initializer !== undefined &&
      ts.isJsxExpression(attribute.initializer) &&
      attribute.initializer.expression !== undefined
        ? [attribute.initializer.expression]
        : [],
    );

    return values.some((value) => isRouterRef(value))
      ? { node, args: values, direct: false }
      : undefined;
  }

  return undefined;
}

function enclosingFunction(node: ts.Node): ts.Node {
  let current = node.parent;

  while (!ts.isSourceFile(current) && !ts.isFunctionLike(current)) {
    current = current.parent;
  }

  return current;
}

function containsReturn(node: ts.Node): boolean {
  let found = false;

  const visit = (current: ts.Node): void => {
    if (found || (current !== node && ts.isFunctionLike(current))) {
      return;
    }

    found = ts.isReturnStatement(current);
    ts.forEachChild(current, visit);
  };

  visit(node);

  return found;
}

const within = (outer: ts.Node, inner: ts.Node): boolean =>
  inner.pos >= outer.pos && inner.end <= outer.end;

/** Does this `if` or `?:` decide whether a router call runs? */
function decides(
  node: ts.ConditionalExpression | ts.IfStatement,
  calls: readonly RouterCall[],
): boolean {
  const holds = (branch: ts.Node | undefined): boolean =>
    branch !== undefined && calls.some((call) => within(branch, call.node));

  if (ts.isConditionalExpression(node)) {
    return holds(node.whenTrue) || holds(node.whenFalse);
  }

  const scope = enclosingFunction(node);

  return (
    holds(node.thenStatement) ||
    holds(node.elseStatement) ||
    (containsReturn(node.thenStatement) &&
      calls.some(
        (call) =>
          call.node.pos >= node.end && enclosingFunction(call.node) === scope,
      ))
  );
}

/** The strongest reach among those seen: a door, else a site, else plumbing. */
export function strongest(seen: ReadonlySet<Reach>): Reach {
  if (seen.has("door")) {
    return "door";
  }

  return seen.has("site") ? "site" : "plumbing";
}

/**
 * Trace every prop a component names; the verdict of each, by prop name.
 * `text` stands in for the file's content — a component written for a control.
 */
export function traceProps(
  file: string,
  seeds: Seeds,
  text?: string,
): Record<string, Reach> {
  const sf = sourceOf(file, text);
  const seeded = seedsOf(sf, seeds);
  const carried: Carried = new Map(
    [...seeded].map(([key, { prop }]) => [key, new Set([prop])]),
  );

  propagate(sf, carried);

  const calls: RouterCall[] = [];

  walk(sf, (node) => {
    const call = routerCallOf(node);

    if (call !== undefined) {
      calls.push(call);
    }
  });

  const reached = new Map<string, Set<Reach>>();
  const mark = (props: Set<string>, reach: Reach): void => {
    for (const prop of props) {
      reached.set(prop, (reached.get(prop) ?? new Set()).add(reach));
    }
  };

  for (const call of calls) {
    for (const arg of call.args) {
      const key = keyOf(unwrap(arg));
      const seed = key === undefined ? undefined : seeded.get(key);

      // An undefaulted prop handed whole to a router method passes through.
      if (call.direct && seed !== undefined && !seed.defaulted) {
        mark(new Set([seed.prop]), "site");
      } else {
        mark(propsIn(carried, arg), "door");
      }
    }
  }

  walk(sf, (node) => {
    if (ts.isIfStatement(node) && decides(node, calls)) {
      mark(propsIn(carried, node.expression), "door");
    } else if (ts.isConditionalExpression(node) && decides(node, calls)) {
      mark(propsIn(carried, node.condition), "door");
    }
  });

  return Object.fromEntries(
    [...seeded.values()].map(({ prop }) => [
      prop,
      strongest(reached.get(prop) ?? new Set()),
    ]),
  );
}

/** The verdicts grouped, each list sorted — the shape a cell pins. */
export function byReach(
  verdicts: Record<string, Reach>,
): Record<Reach, string[]> {
  const out: Record<Reach, string[]> = { door: [], plumbing: [], site: [] };

  for (const [prop, reach] of Object.entries(verdicts)) {
    out[reach].push(prop);
  }

  for (const list of Object.values(out)) {
    list.sort(byName);
  }

  return out;
}

/**
 * The components whose props the census counts, by the file each
 * implementation lives in (relative to the repository root) and how it names
 * its props.
 *
 * ⚑ The table names WHERE a component lives. Which of its props are doors is
 * `traceProps`' verdict, never a row here.
 */
export const COMPONENTS: Record<string, readonly (readonly [string, Seeds])[]> =
  {
    Link: [
      ["packages/angular/src/directives/RealLink.ts", { kind: "inputs" }],
      ["packages/preact/src/components/Link.tsx", { kind: "destructure" }],
      ["packages/react/src/components/Link.tsx", { kind: "destructure" }],
      [
        "packages/solid/src/components/Link.tsx",
        { kind: "member", objects: ["local", "props"] },
      ],
      ["packages/svelte/src/components/Link.svelte", { kind: "destructure" }],
      [
        "packages/vue/src/components/Link.ts",
        { kind: "member", objects: ["props"] },
      ],
    ],
    // ⚠ React's alone — the cell of `door-census/total` "counting the provider
    // from one adapter loses nothing" is what makes that sound.
    RouterProvider: [
      ["packages/react/src/RouterProvider.tsx", { kind: "destructure" }],
    ],
    InkLink: [
      ["packages/react/src/components/InkLink.tsx", { kind: "destructure" }],
    ],
    InkRouterProvider: [
      [
        "packages/react/src/components/InkRouterProvider.tsx",
        { kind: "destructure" },
      ],
    ],
    RouteView: [
      [
        "packages/preact/src/components/RouteView/RouteView.tsx",
        { kind: "destructure" },
      ],
      [
        "packages/react/src/components/modern/RouteView/RouteView.tsx",
        { kind: "destructure" },
      ],
      [
        "packages/solid/src/components/RouteView/RouteView.tsx",
        { kind: "member", objects: ["props"] },
      ],
      [
        "packages/vue/src/components/RouteView/RouteView.ts",
        { kind: "member", objects: ["props"] },
      ],
    ],
  };

/** The members one `declare module` interface adds, by name. */
function addedMembers(st: ts.InterfaceDeclaration): string[] {
  return st.members.flatMap((member) =>
    member.name !== undefined && ts.isIdentifier(member.name)
      ? [member.name.text]
      : [],
  );
}

/**
 * Members a package other than core merges into a core interface by
 * `declare module "@real-router/core…"`, by the interface they merge into.
 */
export function augmentations(
  root: string,
  files: readonly string[],
): Record<string, string[]> {
  const out = new Map<string, Set<string>>();

  for (const relative of files.filter(
    (file) => !file.startsWith("packages/core/"),
  )) {
    walk(sourceOf(`${root}/${relative}`), (node) => {
      if (
        ts.isModuleDeclaration(node) &&
        ts.isStringLiteral(node.name) &&
        node.name.text.startsWith("@real-router/core") &&
        node.body !== undefined &&
        ts.isModuleBlock(node.body)
      ) {
        for (const st of node.body.statements.filter((statement) =>
          ts.isInterfaceDeclaration(statement),
        )) {
          const held = out.get(st.name.text) ?? new Set<string>();

          for (const member of addedMembers(st)) {
            held.add(member);
          }

          out.set(st.name.text, held);
        }
      }
    });
  }

  return Object.fromEntries(
    [...out]
      .map(([target, members]): [string, string[]] => [
        target,
        [...members].toSorted(byName),
      ])
      .toSorted(([left], [right]) => byName(left, right)),
  );
}
