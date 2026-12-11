// readme-landing-shape.test.mjs — every package README keeps the shape of a
// landing (#3226).
//
// Run:  node --test scripts/tests/readme-landing-shape.test.mjs
//
// A package README is a landing, and its wiki pages hold the API reference
// (`.claude/rules/docs.md`, "Package-level docs"). The shape this file holds:
//
//   - the `##` sections are Installation, Quick Start, Documentation, Related
//     Packages, Contributing and License, each once and in that order, and
//     only Contributing may be left out;
//   - the one `#` heading is the title, and no heading is deeper than `##`;
//   - Documentation and Related Packages hold one table each, and no other
//     section holds one;
//   - a code block sits in Quick Start, or in Installation as shell.
//
// ⚠ It reads `#` headings, fenced code blocks and pipe tables, and no other
// Markdown: options written as a paragraph or a list inside a section pass it,
// and so do a setext heading and an HTML table. The rule holds those.

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { packages } from "../repo-model.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

/** The landing's `##` sections, in their order. */
const SECTIONS = [
  "Installation",
  "Quick Start",
  "Documentation",
  "Related Packages",
  "Contributing",
  "License",
];
/** The sections a landing may leave out. */
const OPTIONAL = new Set(["Contributing"]);
/** The sections that hold one table each. */
const TABLED = new Set(["Documentation", "Related Packages"]);
/** The sections a code block may sit in. */
const CODED = new Set(["Installation", "Quick Start"]);
/** The languages of a code block in Installation. */
const SHELL = new Set(["bash", "sh", "shell"]);

/** A table's delimiter row: cells of dashes, a colon allowed at either end. */
const isDelimiterRow = (line) =>
  line.includes("|") &&
  line
    .trim()
    .replace(/^\|/u, "")
    .replace(/\|$/u, "")
    .split("|")
    .every((cell) => /^\s*:?-+:?\s*$/u.test(cell));

/**
 * Where the README `file` departs from the landing, each as
 * `<file>:<line>: <what>`, or `<file>: <what>` for a section it lacks.
 *
 * @param {string} file
 * @param {string} text
 * @returns {string[]}
 */
function departures(file, text) {
  const found = [];
  const at = (line, what) => found.push(`${file}:${line}: ${what}`);
  /** The line of each `##` heading, by its name. */
  const headings = new Map();
  /** How many tables each section holds, by its name. */
  const tables = new Map();
  let section = "the preamble";
  let rank = -1;
  let titled = false;
  /** The backticks or tildes that opened the code block the walk is in. */
  let fence = "";

  for (const [index, line] of text.split("\n").entries()) {
    const n = index + 1;

    if (fence !== "") {
      const close = /^\s*(`{3,}|~{3,})\s*$/u.exec(line)?.[1] ?? "";
      if (close[0] === fence[0] && close.length >= fence.length) fence = "";
      continue;
    }

    const open = /^\s*(`{3,}|~{3,})\s*(\S*)/u.exec(line);
    if (open) {
      fence = open[1];
      if (!CODED.has(section)) at(n, `a code block in ${section}`);
      else if (section === "Installation" && !SHELL.has(open[2])) {
        at(n, `a code block in Installation that is not shell: "${open[2]}"`);
      }
      continue;
    }

    const heading = /^\s*(#+)(?:\s+(.*?))?\s*$/u.exec(line);
    if (heading?.[1] === "##") {
      const name = heading[2] ?? "";
      const order = SECTIONS.indexOf(name);
      if (order === -1) at(n, `a section the landing does not have: "${name}"`);
      else if (order <= rank) at(n, `"${name}" repeated or out of order`);
      else rank = order;
      section = name;
      headings.set(name, n);
    } else if (heading?.[1] === "#" && !titled) {
      titled = true;
    } else if (heading) {
      at(n, `a heading the landing does not have: "${line.trim()}"`);
    } else if (isDelimiterRow(line)) {
      tables.set(section, (tables.get(section) ?? 0) + 1);
      if (!TABLED.has(section)) at(n, `a table in ${section}`);
    }
  }

  for (const name of SECTIONS) {
    if (!OPTIONAL.has(name) && !headings.has(name)) {
      found.push(`${file}: no "${name}" section`);
    }
  }
  for (const name of TABLED) {
    const count = tables.get(name) ?? 0;
    if (headings.has(name) && count !== 1) {
      at(headings.get(name), `${name} holds ${count} tables, not one`);
    }
  }

  return found;
}

/** Each package's README with its text, read at collection. */
const READMES = packages(ROOT).map(({ dir }) => {
  const file = `${dir}/README.md`;

  return { file, text: readFileSync(join(ROOT, file), "utf8") };
});

/** The package READMEs git tracks: the walk above reads each of them. */
const TRACKED = execFileSync(
  "git",
  ["ls-files", "-z", "--", ":(glob)packages/*/README.md"],
  { cwd: ROOT, encoding: "utf8" },
)
  .split("\0")
  .filter(Boolean)
  .sort();

test("every package README keeps the landing's shape", () => {
  assert.ok(TRACKED.length > 0, "git lists no package README");
  assert.deepEqual(
    READMES.map(({ file }) => file).sort(),
    TRACKED,
    "the READMEs read are not the package READMEs git tracks",
  );
  assert.deepEqual(
    READMES.flatMap(({ file, text }) => departures(file, text)),
    [],
  );
});

const FENCE = "`".repeat(3);

/** A landing with every section. */
const LANDING = [
  "# @real-router/example",
  "",
  "> What the package is.",
  "",
  "## Installation",
  "",
  `${FENCE}bash`,
  "npm install @real-router/example",
  FENCE,
  "",
  "## Quick Start",
  "",
  `${FENCE}typescript`,
  "router.usePlugin(examplePlugin());",
  FENCE,
  "",
  "## Documentation",
  "",
  "| Topic | Wiki section |",
  "| ----- | ------------ |",
  "| Options | [Options](https://github.com/greydragon888/real-router/wiki/example#options) |",
  "",
  "## Related Packages",
  "",
  "| Package | Description |",
  "| ------- | ----------- |",
  "| [@real-router/core](https://www.npmjs.com/package/@real-router/core) | Core router |",
  "",
  "## Contributing",
  "",
  "See the contributing guidelines.",
  "",
  "## License",
  "",
  "MIT",
];

/**
 * LANDING with `lines` in place of its line `target`, which it holds once.
 *
 * @param {string} target
 * @param {...string} lines
 */
function edit(target, ...lines) {
  const at = LANDING.indexOf(target);
  assert.ok(at !== -1 && at === LANDING.lastIndexOf(target), target);

  return [...LANDING.slice(0, at), ...lines, ...LANDING.slice(at + 1)];
}

/** LANDING with `lines` right above its line `target`. */
const above = (target, ...lines) => edit(target, ...lines, target);

/** LANDING without the section `name`, from its heading to the next one. */
function without(name) {
  const from = LANDING.indexOf(`## ${name}`);
  const to = LANDING.findIndex((line, i) => i > from && line.startsWith("## "));

  return [...LANDING.slice(0, from), ...(to === -1 ? [] : LANDING.slice(to))];
}

/** @param {string[]} lines */
const departuresOf = (lines) => departures("fixture.md", lines.join("\n"));

const OPTIONS = [
  "| Option | Default |",
  "| ------ | ------- |",
  '| `level` | `"all"` |',
];
const CODE = [`${FENCE}typescript`, "router.start();", FENCE];

/** The forms a landing allows: each reads clean. */
const ALLOWED = [
  ["the landing", LANDING],
  ["the landing without Contributing", without("Contributing")],
  ["an install in sh", edit(`${FENCE}bash`, `${FENCE}sh`)],
  ["an install in shell", edit(`${FENCE}bash`, `${FENCE}shell`)],
  ["a thematic break", above("## License", "---", "")],
  [
    "headings and tables inside the code blocks of Quick Start",
    above(
      "## Documentation",
      "````md",
      FENCE,
      "## API",
      ...OPTIONS,
      FENCE,
      "````",
      "",
      "~~~md",
      FENCE,
      "### Options",
      "~~~",
      "",
    ),
  ],
];

for (const [form, lines] of ALLOWED) {
  test(`allowed: ${form}`, () => {
    assert.deepEqual(departuresOf(lines), []);
  });
}

/** The ways out of the landing, each with what the check reports. */
const DEPARTURES = [
  [
    "a section the landing does not have (#3226 M1)",
    above(
      "## Documentation",
      "## Configuration",
      "",
      ...OPTIONS,
      "",
      ...CODE,
      "",
    ),
    [
      'fixture.md:17: a section the landing does not have: "Configuration"',
      "fixture.md:20: a table in Configuration",
      "fixture.md:23: a code block in Configuration",
    ],
  ],
  [
    "an indented section",
    above("## Documentation", "  ## API", ""),
    ['fixture.md:17: a section the landing does not have: "API"'],
  ],
  [
    "a section repeated",
    above("## Documentation", "## Quick Start", "", ...CODE, ""),
    ['fixture.md:17: "Quick Start" repeated or out of order'],
  ],
  [
    "a section out of order",
    [
      ...without("Contributing"),
      "",
      "## Contributing",
      "",
      "See the guidelines.",
    ],
    ['fixture.md:33: "Contributing" repeated or out of order'],
  ],
  ...[
    "Installation",
    "Quick Start",
    "Documentation",
    "Related Packages",
    "License",
  ].map((name) => [
    `no ${name} section`,
    without(name),
    [`fixture.md: no "${name}" section`],
  ]),
  [
    "a sub-heading",
    above("## Documentation", "### Options", ""),
    ['fixture.md:17: a heading the landing does not have: "### Options"'],
  ],
  [
    "a second title",
    above("## License", "# API", ""),
    ['fixture.md:33: a heading the landing does not have: "# API"'],
  ],
  [
    "a table in Quick Start (#3226 M3)",
    above(
      "## Documentation",
      "| Option | Default |",
      "| :----- | ------: |",
      "",
    ),
    ["fixture.md:18: a table in Quick Start"],
  ],
  [
    "a table without outer pipes",
    above("## Documentation", "Option | Default", "--- | ---", ""),
    ["fixture.md:18: a table in Quick Start"],
  ],
  [
    "a second table in Documentation (#3226 M4)",
    above("## Related Packages", ...OPTIONS, ""),
    ["fixture.md:17: Documentation holds 2 tables, not one"],
  ],
  [
    "no table in Related Packages",
    edit("| ------- | ----------- |"),
    ["fixture.md:23: Related Packages holds 0 tables, not one"],
  ],
  [
    "a code block in the preamble",
    above("## Installation", ...CODE, ""),
    ["fixture.md:5: a code block in the preamble"],
  ],
  [
    "a code block in a list in Documentation",
    above(
      "## Related Packages",
      "- Example:",
      "",
      ...CODE.map((line) => `  ${line}`),
      "",
    ),
    ["fixture.md:25: a code block in Documentation"],
  ],
  [
    "a code block in Installation that is not shell",
    edit(`${FENCE}bash`, `${FENCE}typescript`),
    [
      'fixture.md:7: a code block in Installation that is not shell: "typescript"',
    ],
  ],
];

for (const [form, lines, expected] of DEPARTURES) {
  test(`departs: ${form}`, () => {
    assert.deepEqual(departuresOf(lines), expected);
  });
}
