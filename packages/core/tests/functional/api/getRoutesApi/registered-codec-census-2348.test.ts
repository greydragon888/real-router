import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

// Namespace import — the canonical TS compiler-API form (typescript ships
// `export = ts`), matching the sibling authority suites.
import * as ts from "typescript";
import { describe, expect, it } from "vitest";

/**
 * Every codec wrapper the store holds is recorded where it is stored, and a
 * door that hands a codec out reads it back through that record (#2348).
 *
 * ⚑ `RoutesApi.get` and the routes of the `subscribeChanges` payloads read a
 * codec back from a record kept beside the wrapper the router calls it
 * through, so a wrapper stored without its record would be reported as no
 * codec, and an entry read past the record would hand the wrapper out. This
 * file derives every reference that NAMES one of the two codec maps from
 * `src`, fails a write whose next statement does not record the codec it
 * stored, pins the reads that take a wrapper out of a map, and fails a
 * reference of a form it does not know.
 *
 * ⚠ A reference that reaches a map without naming it — a key held in a
 * variable, a config copied or swapped whole — is outside this scan. Its
 * control pins the writes it finds; a swap installs maps those writes filled,
 * or empty ones, and `registered-codec-2348.test.ts` holds `add` and
 * `cloneRouter`, the doors that copy a config.
 *
 * ⚠ The scan has a file of its own because a test that reads source runs
 * outside the mutation tier, and behavioural cells beside it would leave the
 * tier with it (`vitest.stryker.config.mts`).
 */

const SRC_DIR = path.resolve(__dirname, "../../../../src");

/** The two maps whose entries the router calls a codec through. */
const CODEC_MAPS = new Set(["decoders", "encoders"]);

/** What a call does with a codec map it takes as its first argument. */
const MAP_CALLS: ReadonlyMap<string, CodecMapUse> = new Map([
  ["clearConfigEntries", "delete"],
  ["hasOwn", "membership"],
  ["patchedSlot", "copy to judge"],
]);

/**
 * What one reference to a codec map does. A write must be recorded, and a
 * form the scan does not know is reported rather than skipped: a write
 * through an alias or a helper would otherwise pass unseen. A read takes the
 * wrapper out of the map unless it only asks whether an entry exists, keys
 * the record, or reads the codec back through `registeredCodec`. A copy made
 * to judge a patch holds the patch's codec without a record, so it may not be
 * stored: the sites that make one are pinned.
 */
type CodecMapUse =
  | "membership"
  | "copy to judge"
  | "record key"
  | "read through the record"
  | "wrapper read"
  | "delete"
  | "recorded write"
  | "unrecorded write"
  | "unknown form";

interface CodecMapReference {
  readonly site: string;
  readonly use: CodecMapUse;
}

const isAssignment = (kind: ts.SyntaxKind): boolean =>
  kind >= ts.SyntaxKind.FirstAssignment && kind <= ts.SyntaxKind.LastAssignment;

/** Whether `node` mentions an identifier spelled `name`. */
const mentions = (node: ts.Node, name: string): boolean =>
  (ts.isIdentifier(node) && node.text === name) ||
  (ts.forEachChild(node, (child) => mentions(child, name) || undefined) ??
    false);

/**
 * Whether the statement after `statement` is `registeredCodecs.set(<entry>,
 * <codec>)`, `<codec>` being a name the value `stored` mentions.
 */
function recordedAfter(
  statement: ts.Node,
  entry: string,
  stored: ts.Expression,
): boolean {
  if (!ts.isExpressionStatement(statement) || !ts.isBlock(statement.parent)) {
    return false;
  }

  const { statements } = statement.parent;
  const next = statements[statements.indexOf(statement) + 1] as
    ts.Statement | undefined;

  if (
    next === undefined ||
    !ts.isExpressionStatement(next) ||
    !ts.isCallExpression(next.expression) ||
    next.expression.expression.getText() !== "registeredCodecs.set"
  ) {
    return false;
  }

  const [recorded, codec] = next.expression.arguments;

  return (
    recorded.getText() === entry &&
    ts.isIdentifier(codec) &&
    mentions(stored, codec.text)
  );
}

/** The key a binding element reads, when the source spells it. */
function boundKey({ name, propertyName }: ts.BindingElement): string {
  const key = propertyName ?? name;

  if (ts.isIdentifier(key) || ts.isStringLiteralLike(key)) {
    return key.text;
  }

  return ts.isComputedPropertyName(key) &&
    ts.isStringLiteralLike(key.expression)
    ? key.expression.text
    : "";
}

/** The calls an entry may be handed to without taking the wrapper out. */
const RECORD_CALLS: ReadonlyMap<string, CodecMapUse> = new Map([
  ["registeredCodec", "read through the record"],
  ["registeredCodecs.set", "record key"],
]);

/** What a read of `entry` — `x.decoders[k]` — does with the wrapper it reads. */
function readOf(entry: ts.ElementAccessExpression): CodecMapUse {
  const call = entry.parent;

  return ts.isCallExpression(call) && call.arguments[0] === entry
    ? (RECORD_CALLS.get(call.expression.getText()) ?? "wrapper read")
    : "wrapper read";
}

/** What the syntax around `map` — `x.decoders` or `x["decoders"]` — does with it. */
function useOf(map: ts.Expression): CodecMapUse {
  const { parent } = map;

  if (ts.isElementAccessExpression(parent) && parent.expression === map) {
    const outer = parent.parent;

    if (
      ts.isBinaryExpression(outer) &&
      outer.left === parent &&
      isAssignment(outer.operatorToken.kind)
    ) {
      return recordedAfter(outer.parent, parent.getText(), outer.right)
        ? "recorded write"
        : "unrecorded write";
    }

    return ts.isDeleteExpression(outer) ? "delete" : readOf(parent);
  }

  if (
    ts.isBinaryExpression(parent) &&
    parent.right === map &&
    parent.operatorToken.kind === ts.SyntaxKind.InKeyword
  ) {
    return "membership";
  }

  return ts.isCallExpression(parent) && parent.arguments[0] === map
    ? (MAP_CALLS.get(parent.expression.getText()) ?? "unknown form")
    : "unknown form";
}

/** Every reference to a codec map in `text`, a destructured one included. */
function codecMapReferencesIn(file: string, text: string): CodecMapReference[] {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  const references: CodecMapReference[] = [];

  const note = (map: ts.Expression): void => {
    const use = useOf(map);
    const shown = use.endsWith("write") ? map.parent.getText() : map.getText();

    references.push({ site: `${file} · ${shown}`, use });
  };

  const visit = (node: ts.Node): void => {
    if (ts.isPropertyAccessExpression(node) && CODEC_MAPS.has(node.name.text)) {
      note(node);
    } else if (
      ts.isElementAccessExpression(node) &&
      ts.isStringLiteralLike(node.argumentExpression) &&
      CODEC_MAPS.has(node.argumentExpression.text)
    ) {
      note(node);
    } else if (ts.isBindingElement(node) && CODEC_MAPS.has(boundKey(node))) {
      references.push({
        site: `${file} · ${node.getText()}`,
        use: "unknown form",
      });
    }

    ts.forEachChild(node, visit);
  };

  visit(source);

  return references;
}

// Read at collection: a cell only reads the result.
const CODEC_MAP_REFERENCES = readdirSync(SRC_DIR, {
  encoding: "utf8",
  recursive: true,
})
  .filter((file) => file.endsWith(".ts"))
  .flatMap((file) =>
    codecMapReferencesIn(file, readFileSync(path.join(SRC_DIR, file), "utf8")),
  );

const sitesOf = (use: CodecMapUse): string[] =>
  CODEC_MAP_REFERENCES.filter((reference) => reference.use === use).map(
    ({ site }) => site,
  );

describe("a codec wrapper is recorded where it is stored and read back where a codec is handed out (#2348)", () => {
  it("CONTROL — the scan finds the writes at registration and at update, reads and deletes", () => {
    // Every write, so a write that leaves the scan's sight — its map reached
    // through a key held in a variable — reddens here.
    expect(
      sitesOf("recorded write").toSorted((a, b) => a.localeCompare(b)),
    ).toStrictEqual([
      "namespaces/RoutesNamespace/routesStore.ts · config.decoders[fullName]",
      "namespaces/RoutesNamespace/routesStore.ts · config.encoders[fullName]",
      "namespaces/RoutesNamespace/routesStore.ts · store.config.decoders[name]",
      "namespaces/RoutesNamespace/routesStore.ts · store.config.encoders[name]",
    ]);
    expect(sitesOf("read through the record")).toContain(
      "api/getRoutesApi.ts · config.decoders",
    );
    expect(sitesOf("delete")).toContain(
      "api/getRoutesApi.ts · config.encoders",
    );
  });

  it("CONTROL — the classifier tells every form apart", () => {
    const snippet = [
      "function f(c, n) {",
      "  if (c) { config.decoders[n] = () => c(); registeredCodecs.set(config.decoders[n], c); }",
      "  if (c) { config.encoders[n] = () => c(); registeredCodecs.set(config.decoders[n], c); }",
      "  if (n in config.decoders) { return config.decoders[n]; }",
      "  if (n in config.encoders) { return registeredCodec(config.encoders[n]); }",
      "  const either = registeredCodec(config.decoders[n]) ?? config.decoders[n];",
      "  registeredCodecs.set(c, config.encoders[n]);",
      "  delete config.encoders[n];",
      "  clearConfigEntries(config.decoders, () => true);",
      "  Object.assign(config.decoders, c);",
      '  const alias = config["encoders"];',
      "  const { decoders } = config;",
      "  if (c) { config.decoders[n] = () => c(); registeredCodecs.set(config.decoders[n], d); }",
      "  if (c) { config.decoders[n] = () => c(); log(config.decoders[n], c); }",
      "  if (c) { config.encoders[n] ??= () => c(); }",
      "  const entry = config[`decoders`][n];",
      '  const { "decoders": quoted } = config;',
      '  const { ["encoders"]: computed } = config;',
      "  if (hasOwn(config.decoders, n)) { c(); }",
      "  if (hasOwn(c, config.decoders)) { c(); }",
      "  judge(patchedSlot<unknown>(config.encoders, n, c));",
      "}",
    ].join("\n");

    expect(
      codecMapReferencesIn("x.ts", snippet).map(({ use }) => use),
    ).toStrictEqual([
      "recorded write",
      "record key",
      "unrecorded write",
      "record key",
      "membership",
      "wrapper read",
      "membership",
      "read through the record",
      "read through the record",
      "wrapper read",
      "wrapper read",
      "delete",
      "delete",
      "unknown form",
      "unknown form",
      "unknown form",
      "unrecorded write",
      "record key",
      "unrecorded write",
      "wrapper read",
      "unrecorded write",
      "wrapper read",
      "unknown form",
      "unknown form",
      "membership",
      "unknown form",
      "copy to judge",
    ]);
  });

  it("each write is followed by the record of what it stored", () => {
    expect(sitesOf("unrecorded write")).toStrictEqual([]);
  });

  it("only the router's calls and the CODEC_ROUND_TRIP diagnostic read a wrapper out of a map", () => {
    // The diagnostic's listener calls the codecs as the router does. A door
    // that hands a codec out reads it through `registeredCodec`, so a site
    // added here is either such a door handing out the wrapper, or a new call
    // of the router's.
    expect(
      sitesOf("wrapper read").toSorted((a, b) => a.localeCompare(b)),
    ).toStrictEqual([
      "namespaces/RoutesNamespace/RoutesNamespace.ts · this.#store.config.decoders",
      "namespaces/RoutesNamespace/RoutesNamespace.ts · this.#store.config.encoders",
      "wiring/wireNamespaces.ts · store.config.decoders",
      "wiring/wireNamespaces.ts · store.config.encoders",
    ]);
  });

  it("only the rule that judges a patch of `update` is handed a copy of a map", () => {
    expect(
      sitesOf("copy to judge").toSorted((a, b) => a.localeCompare(b)),
    ).toStrictEqual([
      "namespaces/RoutesNamespace/routesStore.ts · config.decoders",
      "namespaces/RoutesNamespace/routesStore.ts · config.encoders",
    ]);
  });

  it("no reference to a codec map takes a form the scan does not know", () => {
    expect(sitesOf("unknown form")).toStrictEqual([]);
  });
});
