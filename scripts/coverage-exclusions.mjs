// coverage-exclusions.mjs — the region of `sonar-project.properties` that sets
// `sonar.coverage.exclusions`, which `sync-config.mjs` renders from the package
// walk of `repo-model.mjs`: the `src/` of each package whose coverage Sonar
// does not score. Whether a package's thresholds go below 100 is `isPhantom`'s
// to say, and only this region asks it, so the walk reads no threshold.

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { packages } from "./repo-model.mjs";

/**
 * `sonar.coverage.exclusions`: the `src/` of each package whose coverage Sonar
 * does not score — one without tests, which leaves no lcov, and one whose
 * coverage thresholds go below 100, which those thresholds hold instead. Which
 * files of the other packages count is vitest's to say.
 *
 * @param {string} root
 * @returns {string[]}
 */
export function render(root) {
  const excluded = packages(root)
    .filter(
      (pkg) => pkg.hasRealSrc && (!pkg.hasTests || isPhantom(root, pkg.name)),
    )
    .map((pkg) => `${pkg.dir}/src/**`);

  return [`sonar.coverage.exclusions=${excluded.join(",")}`];
}

/** A member of a `thresholds` object `isPhantom` reads. */
const THRESHOLD =
  /^(branches|functions|lines|statements)\s*:\s*(-?\d+(?:\.\d+)?)$/;

/**
 * A glob's thresholds: a string key and an object literal with no object in
 * it. Strings reach this blanked, so the key is a pair of quotes.
 */
const GLOB = /^(["'`]) *\1\s*:\s*\{([^{}]*)\}$/;

/** The glob that holds a package's own code when its report holds more. */
const OWN_CODE = "src/**";

/** A member of a glob's thresholds. */
const GLOB_MEMBER =
  /^(?:(?:branches|functions|lines|statements)\s*:\s*-?\d+(?:\.\d+)?|(?:perFile|100)\s*:\s*(?:true|false))$/;

/**
 * Keys that name no glob: the options of `thresholds`, which Vitest reads as
 * such in quotes too, and the empty string.
 */
const NOT_A_GLOB = new Set([
  "",
  "100",
  "autoUpdate",
  "branches",
  "functions",
  "lines",
  "perFile",
  "statements",
]);

/**
 * Whether the coverage thresholds a package's `vitest.config.mts` writes go
 * below 100. Read closed, from the config's code with its comments and the text
 * of its strings turned into spaces: each `thresholds` opens an object, after
 * a `:` or an `=`, whose members are `branches`, `functions`, `lines` or
 * `statements` with a number literal, or a glob's thresholds — a string key
 * that names a glob, not an option of `thresholds`, and an object of those
 * members and of `perFile` and `100` with `true` or `false`. A `thresholds`
 * that opens no such object, a
 * member of another form, `thresholds` written as a string, a `\` outside a
 * string and a `/` that opens no comment throw, naming the file and the line.
 * A threshold that comes from another module is not read here:
 * the cell "every package's coverage options resolve by role, and isPhantom
 * reads its thresholds as vitest does" of
 * `scripts/tests/check-coverage-scope.test.mjs` compares this answer with the
 * thresholds vitest resolves for each package.
 *
 * The package's own numbers decide, and so do those of the `src/**` glob: a
 * package that links a shared dir reports the dir's files beside its own and
 * holds its own code by that glob alone. Another glob's numbers do not decide:
 * vitest counts the files it names into the package's own thresholds as well.
 *
 * @param {string} root the repository root
 * @param {string} name the package's directory name under `packages/`
 * @returns {boolean} `false` for a package without a `vitest.config.mts`
 */
export function isPhantom(root, name) {
  const rel = `packages/${name}/vitest.config.mts`;
  const file = join(root, rel);

  if (!existsSync(file)) return false;

  const text = readFileSync(file, "utf8");
  const at = (index) => `${rel}:${text.slice(0, index).split("\n").length}`;
  const code = codeOf(text, at);
  let phantom = false;

  for (const match of code.matchAll(/\bthresholds\b/g)) {
    const after = match.index + match[0].length;
    const open = /^\s*[:=]\s*\{/.exec(code.slice(after));
    const start = open ? after + open[0].length : -1;
    const close = open ? closingBrace(code, start) : -1;

    if (close === -1) {
      refuse(at(match.index), text.slice(match.index).split("\n")[0]);
    }
    for (const [from, end] of membersOf(code, start, close)) {
      const member = code.slice(from, end);
      const value = THRESHOLD.exec(member)?.[2];

      if (value !== undefined) {
        if (Number(value) < 100) phantom = true;
        continue;
      }

      const glob = GLOB.exec(member);

      if (glob === null) refuse(at(from), text.slice(from, end));

      // The key's own text: the code holds it blanked.
      const key = text.slice(from + 1, code.indexOf(glob[1], from + 1));

      if (NOT_A_GLOB.has(key)) refuse(at(from), text.slice(from, end));

      const inner = from + member.indexOf("{") + 1;

      for (const [innerFrom, innerEnd] of membersOf(
        code,
        inner,
        inner + glob[2].length,
      )) {
        const innerMember = code.slice(innerFrom, innerEnd);

        if (!GLOB_MEMBER.test(innerMember)) {
          refuse(at(innerFrom), text.slice(innerFrom, innerEnd));
        }

        const own = THRESHOLD.exec(innerMember)?.[2];

        if (key === OWN_CODE && Number(own) < 100) {
          phantom = true;
        }
      }
    }
  }

  return phantom;
}

/**
 * The index of the `}` that closes the object whose `{` ends at `start`, or
 * -1 when none does.
 *
 * @param {string} code
 * @param {number} start
 */
function closingBrace(code, start) {
  let depth = 1;

  for (let i = start; i < code.length; i++) {
    if (code[i] === "{") depth += 1;
    if (code[i] === "}") depth -= 1;
    if (depth === 0) return i;
  }

  return -1;
}

/**
 * The members of the object between `start` and `close`: the `[from, end)`
 * of each, its spaces trimmed, split at the commas outside a nested object.
 * An empty member — after a trailing comma — is left out.
 *
 * @param {string} code
 * @param {number} start
 * @param {number} close
 * @returns {[number, number][]}
 */
function membersOf(code, start, close) {
  const members = [];
  let depth = 0;
  let from = start;

  for (let i = start; i <= close; i++) {
    if (code[i] === "{") depth += 1;
    if (code[i] === "}") depth -= 1;
    if (i === close || (depth === 0 && code[i] === ",")) {
      const raw = code.slice(from, i);
      const lead = raw.length - raw.trimStart().length;
      const trail = raw.length - raw.trimEnd().length;

      if (raw.trim() !== "") members.push([from + lead, i - trail]);
      from = i + 1;
    }
  }

  return members;
}

/**
 * @param {string} where `<file>:<line>`
 * @param {string} text
 * @returns {never}
 */
function refuse(where, text) {
  throw new Error(
    `${where}: "${text.trim()}" — isPhantom reads a coverage threshold only as \`thresholds: { <key>: <number>, … }\` or \`thresholds = { … }\`, and a glob's as \`"<glob>": { <key>: <number>, perFile: <boolean>, … }\``,
  );
}

/**
 * A config's code at the positions of its text: comments and the text of
 * strings and template literals turned into spaces, line ends and quotes kept.
 * What this cannot lex or would read past throws: a `/` that opens no comment
 * (a regex literal or a division), a `\` outside a string (an escape in a
 * name), `thresholds` written as a string, and a comment or a string that does
 * not end.
 *
 * @param {string} text
 * @param {(index: number) => string} at `<file>:<line>` of an index of `text`
 */
function codeOf(text, at) {
  const blank = (from, to) => text.slice(from, to).replace(/[^\n]/g, " ");
  let code = "";
  let i = 0;

  while (i < text.length) {
    const ch = text[i];
    let end;

    if (ch === "/" && text[i + 1] === "/") {
      end = text.indexOf("\n", i);
      end = end === -1 ? text.length : end;
      code += blank(i, end);
    } else if (ch === "/" && text[i + 1] === "*") {
      end = text.indexOf("*/", i + 2);
      if (end === -1) throw new Error(`${at(i)}: a comment that does not end`);
      end += 2;
      code += blank(i, end);
    } else if (ch === "/" || ch === "\\") {
      throw new Error(
        `${at(i)}: a "${ch}" outside a string and a comment — isPhantom cannot tell what it starts`,
      );
    } else if (ch === '"' || ch === "'" || ch === "`") {
      end = i + 1;
      while (end < text.length && text[end] !== ch) {
        end += text[end] === "\\" ? 2 : 1;
      }
      if (end >= text.length) {
        throw new Error(`${at(i)}: a string that does not end`);
      }
      if (text.slice(i + 1, end) === "thresholds") {
        refuse(at(i), text.slice(i, end + 1));
      }
      end += 1;
      code += ch + blank(i + 1, end - 1) + ch;
    } else {
      end = i + 1;
      code += ch;
    }
    i = end;
  }

  return code;
}
