#!/usr/bin/env node
// enum-mutants.mjs — writes the mutants of the lines a change added as a battery for mutants.mjs.
//
//   node .claude/prompts/enum-mutants.mjs <base> <battery.json> [file …]
//
// <base> is the commit the working tree is compared with: HEAD while the change
// is not committed, the merge base after that. Without files the script takes
// every .ts and .tsx under `packages/*/src` and `shared/*` that differs from
// <base>, the ones git does not track yet included. Paths are relative to the
// repository root, and it runs from any directory of the repository.
//
// The list comes from the syntax tree, so it does not depend on what its reader
// thinks of. A mutant starts on an added line; its kinds are the `add(…)` calls
// below. A mutant that does not parse is left out, and an anchor grows until it
// occurs in its file once, as mutants.mjs asks.
//
// ⚠ The list is not complete: a kind that is not below is missing without a
// word. So the script prints each added line of code on which no mutant starts,
// and each changed file it does not read (.svelte, .vue, .js). Those are to be
// mutated by hand.
//
// Exit 0: the battery is written; 2: there is nothing to write, or git failed.
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { basename, join } from "node:path";

function fail(message) {
  console.error(`enum-mutants: ${message}`);
  process.exit(2);
}

const [base, out, ...named] = process.argv.slice(2);
if (!base || !out) {
  fail("usage: enum-mutants.mjs <base> <battery.json> [file …]");
}

function git(...args) {
  const r = spawnSync("git", args, { encoding: "utf8", maxBuffer: 2 ** 28 });
  if (r.status !== 0) fail(`git ${args.join(" ")}: ${r.stderr.trim()}`);
  return r.stdout;
}

const root = git("rev-parse", "--show-toplevel").trim();
const inRoot = (...args) => git("-C", root, ...args).split("\n").filter(Boolean);
const ts = createRequire(join(root, "package.json"))("typescript");
const K = ts.SyntaxKind;

const untracked = new Set(inRoot("ls-files", "--others", "--exclude-standard"));
const changed = [
  ...inRoot("diff", "--name-only", "--diff-filter=d", base),
  ...untracked,
].filter((file) => /^(?:packages\/[^/]+\/src|shared\/[^/]+)\//.test(file));
const isRead = (file) => /\.tsx?$/.test(file) && !file.endsWith(".d.ts");
const files = named.length > 0 ? named : changed.filter(isRead);
const unread =
  named.length > 0
    ? []
    : changed.filter((file) => /\.(?:svelte|vue|[cm]?js|html)$/.test(file));

function addedLines(file, source) {
  if (untracked.has(file)) {
    return new Set(source.split("\n").map((_, i) => i + 1));
  }
  const lines = new Set();
  for (const hunk of inRoot("diff", "-U0", base, "--", file)) {
    const at = hunk.match(/^@@ -\S+ \+(\d+)(?:,(\d+))? @@/);
    if (!at) continue;
    for (let i = 0; i < Number(at[2] ?? 1); i += 1) lines.add(Number(at[1]) + i);
  }
  return lines;
}

const NOTHING = "undefined as never";
const FLIP = new Map([
  [K.EqualsEqualsEqualsToken, ["!=="]],
  [K.ExclamationEqualsEqualsToken, ["==="]],
  [K.EqualsEqualsToken, ["!="]],
  [K.ExclamationEqualsToken, ["=="]],
  [K.LessThanToken, ["<=", ">="]],
  [K.LessThanEqualsToken, ["<", ">"]],
  [K.GreaterThanToken, [">=", "<="]],
  [K.GreaterThanEqualsToken, [">", "<"]],
  [K.AmpersandAmpersandToken, ["||"]],
  [K.BarBarToken, ["&&"]],
  [K.PlusToken, ["-"]],
  [K.MinusToken, ["+"]],
  [K.AsteriskToken, ["/"]],
  [K.SlashToken, ["*"]],
  [K.PlusEqualsToken, ["-="]],
  [K.MinusEqualsToken, ["+="]],
  [K.QuestionQuestionEqualsToken, ["="]],
  [K.BarBarEqualsToken, ["="]],
  [K.AmpersandAmpersandEqualsToken, ["="]],
]);
const SWAP = { some: "every", every: "some", max: "min", min: "max" };

const isErased = (n) =>
  ts.isTypeNode(n) ||
  ts.isInterfaceDeclaration(n) ||
  ts.isTypeAliasDeclaration(n) ||
  ts.isTypeParameterDeclaration(n) ||
  ts.isImportDeclaration(n) ||
  ts.isExportDeclaration(n);
// A name that is declared, a modifier or a sign is not code that a test can miss.
const isInert = (n) =>
  ts.isModifier(n) ||
  (n.kind >= K.FirstPunctuation && n.kind <= K.LastPunctuation) ||
  (ts.isIdentifier(n) && n.parent.name === n && !ts.isPropertyAccessExpression(n.parent));
const isFixed = (n) =>
  ts.isLiteralExpression(n) ||
  ts.isFunctionLike(n) ||
  [K.TrueKeyword, K.FalseKeyword, K.NullKeyword].includes(n.kind);

function mutantsOf(file) {
  const path = join(root, file);
  if (!existsSync(path)) fail(`no file ${file}`);
  const source = readFileSync(path, "utf8");
  const sf = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true);
  const lines = addedLines(file, source);
  const text = (n) => n.getText(sf);
  const lineOf = (at) => sf.getLineAndCharacterOfPosition(at).line + 1;
  const mutants = new Map();
  const code = new Set();
  const covered = new Set();
  let unparsed = 0;

  function parses(mutated) {
    const { diagnostics } = ts.transpileModule(mutated, {
      fileName: path,
      reportDiagnostics: true,
      compilerOptions: { jsx: ts.JsxEmit.Preserve, target: ts.ScriptTarget.Latest },
    });
    return diagnostics.length === 0;
  }

  function add(kind, n, replacement, start = n.getStart(sf), end = n.end) {
    const line = lineOf(start);
    const mutated = source.slice(0, start) + replacement + source.slice(end);
    if (!lines.has(line) || mutated === source || mutants.has(mutated)) return;
    if (!parses(mutated)) {
      unparsed += 1;
      return;
    }
    let from = start;
    let to = end;
    const isUnique = () => {
      const anchor = source.slice(from, to);
      return anchor !== "" && source.indexOf(anchor) === source.lastIndexOf(anchor);
    };
    while (!isUnique()) {
      from = Math.max(0, from - 1);
      to = Math.min(source.length, to + 1);
    }
    const short = (s, size) => s.replaceAll(/\s+/g, " ").trim().slice(0, size);
    covered.add(line);
    mutants.set(mutated, {
      label: `${basename(file)}:${line} ${kind} ${short(source.slice(start, end), 60)} -> ${short(replacement, 40) || "nothing"}`,
      file,
      find: source.slice(from, to),
      replace: source.slice(from, start) + replacement + source.slice(end, to),
    });
  }

  // The terms of `a && (b && c)` are a, b and c.
  const terms = (n, operator) =>
    ts.isParenthesizedExpression(n)
      ? terms(n.expression, operator)
      : ts.isBinaryExpression(n) && n.operatorToken.kind === operator
        ? [...terms(n.left, operator), ...terms(n.right, operator)]
        : [n];

  function binary(n) {
    const operator = n.operatorToken.kind;
    for (const other of FLIP.get(operator) ?? []) {
      add("operator", n.operatorToken, other);
    }
    if (operator === K.AmpersandAmpersandToken) {
      for (const term of terms(n, operator)) add("term", term, "true");
    }
    if (operator === K.BarBarToken) {
      for (const term of terms(n, operator)) add("term", term, "false");
    }
    if (operator === K.QuestionQuestionToken) {
      add("nullish", n, text(n.right));
      add("nullish", n, text(n.left));
    }
    if (operator === K.EqualsToken && !ts.isExpressionStatement(n.parent)) {
      add("write", n, NOTHING);
    }
  }

  function literal(n) {
    if (n.kind === K.TrueKeyword) add("literal", n, "false");
    if (n.kind === K.FalseKeyword) add("literal", n, "true");
    if (n.kind === K.NullKeyword) add("literal", n, "undefined");
    if (ts.isNumericLiteral(n)) {
      add("literal", n, String(Number(n.text) + 1));
      // `--1` parses here and in no transformer.
      if (!ts.isPrefixUnaryExpression(n.parent)) add("literal", n, "-1");
    }
    if (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) {
      add("literal", n, n.text === "" ? '"-"' : '""');
    }
    if (ts.isRegularExpressionLiteral(n)) add("literal", n, "/(?!)/");
    if (ts.isTemplateHead(n)) add("literal", n, "`${");
    if (ts.isTemplateMiddle(n)) add("literal", n, "}${");
    if (ts.isTemplateTail(n)) add("literal", n, "}`");
  }

  function call(n) {
    for (const argument of n.arguments ?? []) {
      if (!isFixed(argument)) add("argument", argument, NOTHING);
    }
    if (!ts.isCallExpression(n)) return;
    const list = n.arguments.at(-1);
    // The dependencies of a React hook.
    if (/^use[A-Z]/.test(text(n.expression)) && list && ts.isArrayLiteralExpression(list)) {
      add("deps", list, "", source.lastIndexOf(",", list.getStart(sf)), list.end);
      if (list.elements.length === 0) add("deps", list, "[{}]");
      for (const one of list.elements) {
        const rest = list.elements.filter((other) => other !== one);
        add("dep", list, `[${rest.map((other) => text(other)).join(", ")}]`);
      }
    }
    if (!ts.isPropertyAccessExpression(n.expression)) return;
    const { name, expression: receiver } = n.expression;
    if (Object.hasOwn(SWAP, name.text)) add("method", name, SWAP[name.text]);
    if (name.text === "filter") add("method", n, text(receiver));
  }

  function statement(n) {
    if (ts.isExpressionStatement(n) || ts.isThrowStatement(n)) add("statement", n, ";");
    if (ts.isBreakOrContinueStatement(n)) add("statement", n, ";");
    if (ts.isReturnStatement(n)) {
      add("return", n, n.expression ? `return ${NOTHING};` : ";");
    }
    if (ts.isIfStatement(n)) {
      add("condition", n.expression, "true");
      add("condition", n.expression, "false");
    }
    if (ts.isWhileStatement(n)) add("condition", n.expression, "false");
    if (ts.isForStatement(n) && n.condition) add("condition", n.condition, "false");
    if (ts.isTryStatement(n)) add("try", n, text(n.tryBlock));
    if (ts.isCaseClause(n) || ts.isDefaultClause(n)) add("case", n, "");
    if (ts.isBlock(n) && n.statements.length > 0) add("block", n, "{}");
  }

  (function visit(n) {
    if (isErased(n) || n.kind === K.EndOfFileToken) return;
    let isLeaf = true;
    ts.forEachChild(n, () => {
      isLeaf = false;
    });
    if (isLeaf && n.getWidth(sf) > 0 && !isInert(n)) {
      code.add(lineOf(n.getStart(sf)));
    }

    statement(n);
    literal(n);
    if (ts.isBinaryExpression(n)) binary(n);
    if (ts.isCallExpression(n) || ts.isNewExpression(n)) call(n);
    if (ts.isConditionalExpression(n)) {
      add("condition", n.condition, "true");
      add("condition", n.condition, "false");
    }
    if (n.questionDotToken) {
      add("chain", n.questionDotToken, ts.isPropertyAccessExpression(n) ? "." : "");
    }
    if (ts.isPrefixUnaryExpression(n) && n.operator === K.ExclamationToken) {
      add("not", n, text(n.operand));
    }
    if (ts.isAwaitExpression(n)) add("await", n, text(n.expression));
    if (ts.isSpreadAssignment(n)) add("spread", n, "...{}");
    if (ts.isSpreadElement(n)) add("spread", n, "...[]");
    if (ts.isArrowFunction(n) && !ts.isBlock(n.body)) {
      add("returned", n.body, `(${NOTHING})`);
    }
    if ((ts.isParameter(n) || ts.isBindingElement(n)) && n.initializer) {
      add("default", n, "", (n.type ?? n.name).end, n.end);
    }
    if (
      (ts.isVariableDeclaration(n) || ts.isPropertyDeclaration(n)) &&
      n.initializer &&
      !isFixed(n.initializer)
    ) {
      add("initial", n.initializer, NOTHING);
    }
    if (ts.isPropertyAssignment(n) || ts.isShorthandPropertyAssignment(n)) {
      add("property", n, `${text(n.name)}: ${NOTHING}`);
    }
    if (ts.isJsxAttribute(n)) add("prop", n, "");
    ts.forEachChild(n, visit);
  })(sf);

  const rows = source.split("\n");
  const bare = [...code]
    .filter((line) => lines.has(line) && !covered.has(line))
    .toSorted((a, b) => a - b)
    .map((line) => `${file}:${line}: ${rows[line - 1].trim().slice(0, 100)}`);
  return { mutants: [...mutants.values()], bare, added: lines.size, unparsed };
}

const battery = [];
const bare = [];
for (const file of files) {
  const found = mutantsOf(file);
  battery.push(...found.mutants);
  bare.push(...found.bare);
  console.log(
    `${file}: ${found.added} added lines, ${found.mutants.length} mutants` +
      (found.unparsed > 0 ? `, ${found.unparsed} left out: they do not parse` : ""),
  );
}
if (battery.length === 0) fail(`no mutants: ${files.length} file(s) read`);
for (const [i, mutant] of battery.entries()) mutant.label = `${i + 1} ${mutant.label}`;
writeFileSync(out, `${JSON.stringify(battery, null, 1)}\n`);
console.log(`${battery.length} mutants in ${out}`);
for (const line of bare) console.log(`no mutant starts on ${line}`);
for (const file of unread) console.log(`not read: ${file}`);
