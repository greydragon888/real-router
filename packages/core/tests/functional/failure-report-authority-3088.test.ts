// The places in core that report a failed navigation (#3088).
//
// A failure leaves through one function, `failNavigation`: the caller and every
// observer receive one object, once. A door that reports on its own, or calls
// the exit twice, breaks that for its failures alone, and no behaviour test of
// another door sees it. So the calls that can report, the exit's own included,
// are found by their names and held by equality with the list below: a new one
// reds on the day it is written.
//
// ⚠ The scan reads NAMES. Out of its reach: a key held in a variable
// (`deps[key]()`), `Reflect.get`, and in a destructuring pattern a quoted key
// or, when it is an assignment, a nested pattern. An event the call writes
// neither by a name of core's tables nor as a string, and a `send` or an `emit`
// that is read without being called, are listed as unread. A `send` or an
// `emit` given an object literal or nothing is passed over: it names no event
// of these tables.

import { globSync, readFileSync } from "node:fs";
import path from "node:path";

import * as ts from "typescript";
import { describe, expect, it } from "vitest";

const SRC = path.resolve(__dirname, "../../src");

/** What reports a failure when called, whatever it is called on. */
const REPORTERS = new Set([
  "emitTransitionError",
  "failNavigation",
  "reportFailure",
  "routeTransitionError",
  "sendFail",
  "sendTransitionFail",
  "settleRejection",
]);

/** What reports one when given this event: by its key, or by its value. */
const EVENTS = new Map([
  ["send", new Set(["FAIL"])],
  ["emit", new Set(["TRANSITION_ERROR", "$$error"])],
]);

/** The tables core writes an event's key from. */
const EVENT_TABLES = new Set(["DIAGNOSTIC", "events", "routerEvents"]);

const NAVIGATION = "namespaces/NavigationNamespace";
const DOORS = `${NAVIGATION}/NavigationNamespace.ts`;
const EXECUTOR = `${NAVIGATION}/transition/executeNavigation.ts`;
const EXIT = `${NAVIGATION}/transition/errorHandling.ts`;
const BUS = "namespaces/EventBusNamespace/EventBusNamespace.ts";

/** Every place that may report, a row for each, and what it is. */
const PLACES: readonly (readonly [place: string, what: string])[] = [
  [
    `${EXECUTOR} › executeNavigation › failNavigation`,
    "the state already current",
  ],
  [
    `${EXECUTOR} › handleNavigateError › failNavigation`,
    "a failure on the synchronous arc",
  ],
  [
    `${EXECUTOR} › finishAsyncNavigation › failNavigation`,
    "a failure on the asynchronous arc",
  ],
  [
    `${NAVIGATION}/transition/navigateToNotFound.ts › commitNotFound › failNavigation`,
    "the 404 door: its refusal, or what a guard threw",
  ],
  [
    `${DOORS} › reportFailure › failNavigation`,
    "a failure that belongs to no navigation the machine adopted",
  ],
  [
    `${DOORS} › settleRejection › reportFailure`,
    "what a door throws before it has one, as the caller's rejection",
  ],
  [`${DOORS} › navigate › settleRejection`, "the door of that name"],
  [`${DOORS} › navigateToDefault › settleRejection`, "the door of that name"],
  [`${DOORS} › navigateToState › settleRejection`, "the door of that name"],
  [
    `${DOORS} › bootToState › reportFailure`,
    "what a start's navigation throws before its announce",
  ],
  [
    "Router.ts › navigate › settleRejection",
    "a descriptor field that throws as it is read",
  ],
  [
    "Router.ts › navigate › settleRejection",
    "a params bag that throws as it is adopted",
  ],
  [
    "Router.ts › emitTransitionError › reportFailure",
    "a plugin's report, behind its door",
  ],
  [`${EXIT} › failNavigation › routeTransitionError`, "the exit, in the band"],
  [`${EXIT} › routeTransitionError › sendTransitionFail`, "its FAIL"],
  [
    `${EXIT} › failNavigation › emitTransitionError`,
    "the exit, outside the band",
  ],
  [
    "Router.ts › #unwindFailedStart › sendFail",
    "a start that fails before its navigation: the FAIL edge out of STARTING",
  ],
  [
    "wiring/wireNamespaces.ts › sendTransitionFail › sendFail",
    "the exit's dependency, over the bus",
  ],
  [
    "wiring/wireNamespaces.ts › emitTransitionError › emitTransitionError",
    "the exit's dependency, over the bus",
  ],
  [
    "api/getPluginApi.ts › emitTransitionError › emitTransitionError",
    "the plugin's door, whose member in `Router.ts` calls the exit",
  ],
  [`${BUS} › sendFail › send(FAIL)`, "the definition"],
  [`${BUS} › emitTransitionError › emit(TRANSITION_ERROR)`, "the definition"],
  [
    `${BUS} › emitNavigationFail › emitTransitionError`,
    "the action of the band's FAIL edges",
  ],
  [
    `${BUS} › #setupFSMActions › emitTransitionError`,
    "the action of the FAIL edge out of STARTING",
  ],
];

/** The reads whose event is not written at a call, and what it is. */
const UNREAD = new Map([
  [`${BUS} › emitTreeChanged › emit(?)`, "the route tree's own channel"],
  [`${BUS} › emitDiagnostic › emit(?)`, "a diagnostic's key, by its type"],
  [
    "api/getRoutesApi.ts › emitChange › emit(?)",
    "the route tree's own channel",
  ],
]);

const byText = (left: string, right: string): number =>
  left < right ? -1 : Number(left > right);

/** The name a function-like `node` is known by, when it has one. */
function nameOf(node: ts.Node): string | undefined {
  if (
    ts.isFunctionDeclaration(node) ||
    ts.isMethodDeclaration(node) ||
    ts.isGetAccessorDeclaration(node) ||
    ts.isSetAccessorDeclaration(node)
  ) {
    return node.name?.getText();
  }

  if (ts.isConstructorDeclaration(node)) {
    return "constructor";
  }

  if (!ts.isFunctionExpression(node) && !ts.isArrowFunction(node)) {
    return undefined;
  }

  // An anonymous function takes the name of what it is assigned to.
  const holder = node.parent;

  return ts.isVariableDeclaration(holder) ||
    ts.isPropertyDeclaration(holder) ||
    ts.isPropertyAssignment(holder)
    ? holder.name.getText()
    : node.name?.getText();
}

function ownerOf(node: ts.Node): string {
  const owner = ts.findAncestor(
    node.parent,
    (ancestor) => nameOf(ancestor) !== undefined,
  );

  return owner === undefined ? "<module>" : nameOf(owner)!;
}

/** Whether a bare name is read as a value: it names nothing here, and is no type. */
function isRead(node: ts.Identifier): boolean {
  const parent = node.parent as ts.Node & {
    readonly name?: ts.Node;
    readonly propertyName?: ts.Node;
  };

  return (
    ts.isShorthandPropertyAssignment(parent) ||
    (parent.name !== node &&
      parent.propertyName !== node &&
      !ts.isTypeNode(parent) &&
      !ts.isQualifiedName(parent))
  );
}

/** The member `node` reads: a property, a literal key, a destructured, a renamed or a bare name. */
function memberRead(node: ts.Node): string | undefined {
  if (ts.isPropertyAccessExpression(node)) {
    return node.name.text;
  }

  if (ts.isElementAccessExpression(node)) {
    return ts.isStringLiteralLike(node.argumentExpression)
      ? node.argumentExpression.text
      : undefined;
  }

  if (ts.isBindingElement(node) && ts.isObjectBindingPattern(node.parent)) {
    return (node.propertyName ?? node.name).getText();
  }

  // `({ sendFail: fail } = bus)`: outside a declaration a pattern parses as a
  // literal.
  if (
    ts.isPropertyAssignment(node) &&
    ts.isBinaryExpression(node.parent.parent) &&
    node.parent.parent.left === node.parent
  ) {
    return node.name.getText();
  }

  // Under its own name an import or an export is read where it is used.
  if (ts.isImportSpecifier(node) || ts.isExportSpecifier(node)) {
    return node.propertyName?.text;
  }

  return ts.isIdentifier(node) && isRead(node) ? node.text : undefined;
}

/** Whether `node` is what a call calls. */
const isCalled = (node: ts.Node): boolean =>
  ts.isCallExpression(node.parent) && node.parent.expression === node;

/** The event a `send` or an `emit` is given: its name, or `?` when the call does not write it. */
function eventOf(argument: ts.Expression | undefined): string | undefined {
  if (argument === undefined || ts.isObjectLiteralExpression(argument)) {
    return undefined;
  }

  if (ts.isStringLiteralLike(argument)) {
    return argument.text;
  }

  return ts.isPropertyAccessExpression(argument) &&
    EVENT_TABLES.has(argument.expression.getText())
    ? argument.name.text
    : "?";
}

/** Every reader of a reporter and every call given a failure's event, as `file › owner › what`. */
function reportSites(file: string, text: string): string[] {
  const source = ts.createSourceFile(
    file,
    text,
    ts.ScriptTarget.Latest,
    /* setParentNodes */ true,
    ts.ScriptKind.TS,
  );
  const sites: string[] = [];
  const add = (node: ts.Node, what: string): void => {
    sites.push(`${path.relative(SRC, file)} › ${ownerOf(node)} › ${what}`);
  };

  const visit = (node: ts.Node): void => {
    const member = memberRead(node);

    if (member !== undefined && REPORTERS.has(member)) {
      add(node, member);
    }

    if (member !== undefined && EVENTS.has(member) && !isCalled(node)) {
      add(node, `${member}(?)`);
    }

    if (ts.isCallExpression(node)) {
      const method = memberRead(node.expression) ?? "";
      const event = eventOf(node.arguments[0]);

      if (
        event !== undefined &&
        (event === "?" ? EVENTS.has(method) : EVENTS.get(method)?.has(event))
      ) {
        add(node, `${method}(${event})`);
      }
    }

    ts.forEachChild(node, visit);
  };

  visit(source);

  return sites;
}

describe("a failed navigation is reported from one place (#3088)", () => {
  const found = globSync(`${SRC}/**/*.ts`).flatMap((file) =>
    reportSites(file, readFileSync(file, "utf8")),
  );
  const unread = (site: string): boolean => site.endsWith("(?)");

  it("the places that report are the list, a row for each", () => {
    expect(
      found.filter((site) => !unread(site)).toSorted(byText),
    ).toStrictEqual(PLACES.map(([place]) => place).toSorted(byText));
  });

  it("the events the scan cannot read are the list, once each", () => {
    expect(found.filter((site) => unread(site)).toSorted(byText)).toStrictEqual(
      [...UNREAD.keys()].toSorted(byText),
    );
  });

  it("reads each form of the sample, and passes what is no report", () => {
    // Synthetic source: `src` cannot show that the scan reads a form it does
    // not use.
    const sample = `
      import { failNavigation as leave, sendFail } from "./doors";
      export { settleRejection as settle } from "./doors";
      class Door {
        readonly #leave = failNavigation;
        early(deps: Deps) { deps.emitTransitionError(undefined, deps.getState(), failure); }
        maybe(deps: Deps) { deps.emitTransitionError?.(undefined, undefined, failure); }
        keyed(ctx: Internals) { ctx["emitTransitionError"](failure); }
        aliased(bus: Bus) { const report = bus.sendFail; report(undefined, failure); }
        destructured(deps: Deps) { const { sendTransitionFail: fail } = deps; fail(undefined, failure); }
        handedOn(deps: Deps) { later(deps.emitTransitionError); }
        bare() { routeTransitionError(deps, failure, undefined, nav); }
        exit() { this.reportFailure(failure); failNavigation(deps, failure); }
        carried() { return { failNavigation, report: sendFail }; }
        invoked() { settleRejection.call(this, failure); }
        assigned() { this.leave = reportFailure; }
        assignedPattern() { ({ emitTransitionError: this.tell } = this.deps); }
        defaulted(report = settleRejection) { report(failure); }
        chosen() { return late ? sendFail : undefined; }
        listed() { return [failNavigation, ...others]; }
        wrapped() { (0, sendFail)(undefined, failure); (reportFailure as Report)(failure); }
        constructed() { return new Later(routeTransitionError); }
        machine() { this.#fsm.send(routerEvents.FAIL, { error: failure }); }
        machineByValue() { this.#fsm.send("FAIL"); }
        emitter() { this.#emitter.emit(events.TRANSITION_ERROR, undefined, undefined, failure); }
        emitterByValue() { this.#emitter.emit("$$error"); }
        variable(event: Key) { this.#emitter.emit(event); }
        emitCalled() { this.#emitter.emit.call(this.#emitter, events.TRANSITION_ERROR); }
        sendBound() { const fire = this.#fsm.send.bind(this.#fsm); fire(routerEvents.FAIL, {}); }
        emitRenamed() { const { emit: fire } = this.#emitter; fire(events.TRANSITION_ERROR); }
        emitAssigned() { ({ emit: this.fire } = this.#emitter); }
        sendAliased() { const fire = this.#fsm.send; fire(routerEvents.FAIL, {}); }
        sendWrapped() { (this.#fsm.send)(routerEvents.FAIL, {}); }
        otherTable() { this.#fsm.send(EDGES.fail, {}); }
        other() {
          this.#fsm.send(routerEvents.CANCEL, {});
          this.#emitter.emit(events.TRANSITION_CANCEL);
          channel.emit({ op: "clear" });
          deps.emitTransitionCancel(toState);
          this.doors = { sendFail: noop };
        }
      }
      interface Deps { emitTransitionError: (error: Error) => void; }
      type Exit = ReturnType<typeof failNavigation>;
      type Far = ReturnType<typeof doors.failNavigation>;
      const wired = { emitTransitionError: (error: Error) => { exit(error); } };
    `;

    expect(reportSites(path.join(SRC, "sample.ts"), sample)).toStrictEqual([
      "sample.ts › <module> › failNavigation",
      "sample.ts › <module> › settleRejection",
      "sample.ts › <module> › failNavigation",
      "sample.ts › early › emitTransitionError",
      "sample.ts › maybe › emitTransitionError",
      "sample.ts › keyed › emitTransitionError",
      "sample.ts › aliased › sendFail",
      "sample.ts › destructured › sendTransitionFail",
      "sample.ts › handedOn › emitTransitionError",
      "sample.ts › bare › routeTransitionError",
      "sample.ts › exit › reportFailure",
      "sample.ts › exit › failNavigation",
      "sample.ts › carried › failNavigation",
      "sample.ts › carried › sendFail",
      "sample.ts › invoked › settleRejection",
      "sample.ts › assigned › reportFailure",
      "sample.ts › assignedPattern › emitTransitionError",
      "sample.ts › defaulted › settleRejection",
      "sample.ts › chosen › sendFail",
      "sample.ts › listed › failNavigation",
      "sample.ts › wrapped › sendFail",
      "sample.ts › wrapped › reportFailure",
      "sample.ts › constructed › routeTransitionError",
      "sample.ts › machine › send(FAIL)",
      "sample.ts › machineByValue › send(FAIL)",
      "sample.ts › emitter › emit(TRANSITION_ERROR)",
      "sample.ts › emitterByValue › emit($$error)",
      "sample.ts › variable › emit(?)",
      "sample.ts › emitCalled › emit(?)",
      "sample.ts › sendBound › send(?)",
      "sample.ts › emitRenamed › emit(?)",
      "sample.ts › emitAssigned › emit(?)",
      "sample.ts › sendAliased › send(?)",
      "sample.ts › sendWrapped › send(?)",
      "sample.ts › otherTable › send(?)",
    ]);
  });
});
