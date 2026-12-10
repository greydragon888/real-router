// CLASS guard: a comment in `src` describes what the code does NOW — every
// package's `src`, plus the bare `shared/` sources, because the rule is the
// repository's rather than this package's.
//
// CLAUDE.md ("Docblocks and Code Comments → No historiography") bans the family
// outright: "used to", "an earlier version", "before #NNNN", "this said X
// until". History has one home — IMPLEMENTATION_NOTES.md, changesets, commit
// messages and issues — because a second copy next to the code goes stale on its
// own schedule and is believed anyway.
//
// The rule had no enforcement, so it drifted. This is the RATCHET: the sites
// that exist today are listed, and the comparison is `toStrictEqual`, so the
// table fails in BOTH directions — a new site reds, and a site someone FIXED
// reds too, asking for its entry to be dropped. A count-based threshold would
// only catch the first, and a fixed site would silently buy room for a new one.
//
// ⚠ "used to" is ambiguous in English, and the pattern excludes the
// instrumental sense by its two reliable markers — see the note on `BANNED`
// below, which owns the calibration and the numbers behind it. The exclusions
// are what make a hit a defect rather than a judgement call.
//
// ⚠ This is NOT the whole rule. A comment can narrate a change without any of
// these phrases, and no scanner catches that. The table is a floor, not a
// ceiling: it stops the drift getting worse mechanically.
//
// ⚠ Comment text is NORMALIZED before matching, and that is load-bearing rather
// than tidiness: matching the raw token missed `used to\n * be` entirely, so any
// reflowed docblock walked past. Two sites in this tree were already wrapped
// that way and went uncounted. The regression cell below pins it.

import {
  existsSync,
  globSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

// Namespace import — the canonical TS compiler-API form (typescript ships
// `export = ts`), matching `computed-key-write-authority-1852.test.ts`.
import * as ts from "typescript";
import { describe, expect, it } from "vitest";

const REPO_ROOT = path.resolve(__dirname, "../../../..");
const PACKAGES_DIR = path.resolve(__dirname, "../../..");

/**
 * Every package's `src`, plus the bare `shared/` sources. The rule is the
 * repository's, not core's, so the scan is too — the same reach
 * `computed-key-write-authority-1852`'s second arm takes.
 *
 * ⚠ `.tsx` and `.svelte` are in the glob because `CLAUDE.md` scopes the rule by
 * DIRECTORY — every package's `src`, plus `shared/` — and not by extension. The cell below
 * pins all three, because a narrower glob is silent: it reds nothing and simply
 * stops looking.
 *
 * ⚠ `globSync` does not descend into a symlinked directory, so the `shared/`
 * aliases inside consumer packages are absent from the glob by construction
 * and are reached through their real path instead. Without that second term
 * they would be scanned zero times, not twice.
 */
function scannedFiles(): string[] {
  const fromPackages = globSync(`${PACKAGES_DIR}/*/src/**/*.{ts,tsx,svelte}`);
  const fromShared = tsFiles(path.resolve(REPO_ROOT, "shared"));

  return [...fromPackages, ...fromShared].toSorted((a, b) =>
    a.localeCompare(b),
  );
}

/**
 * The test tree — a SECOND scan set, for measurements only.
 *
 * ⚑ **A different reach from the tense rule's, and the asymmetry is measured
 * rather than stylistic.** #2111 tried the historiography ratchet here and
 * rejected it: 323 accepted violations, precision 45-48%, and ~40 of its hits
 * are not defects at all, because `CLAUDE.md` scopes the tense rule to each
 * package's `src` and to `shared/`. The same issue says what DOES rot here —
 * "pointer rot there is ~0 … and only measurements rot".
 *
 * ⚠ Only `MEASUREMENT_FORMS` reach this set. Running the whole `STALE_COUNTS`
 * table over `tests/` draws 199 rows, past the 181 that made #2111 call a list
 * unusable; the four measurement forms draw 86. Precision of those four,
 * classified by hand over a stratified sample: see the cell below.
 *
 * ⚠ **This reads COMMENTS, and in the test tree they are the smaller half of
 * the claim surface** — the names outnumber them by more than an order of
 * magnitude (#2125). Nothing here is a census of `tests/`, and calling it one
 * would overstate its reach. The name surface has its own authority,
 * `test-name-authority-2125.test.ts`, on the one subclass with an oracle.
 */
function testTreeFiles(): string[] {
  return globSync(`${PACKAGES_DIR}/*/tests/**/*.{ts,tsx}`)
    .filter((file) => !file.endsWith(SELF))
    .toSorted((a, b) => a.localeCompare(b));
}

/**
 * This file, excluded from its own test-tree scan.
 *
 * ⚑ Not tidiness — a file that DOCUMENTS count forms quotes them, and the
 * quotes are indistinguishable from claims. Measured on a hand-classified
 * sample: six of twenty hits came from here, and three of those six were the
 * documentation's own examples (`4761 tests` living as a fixture string,
 * `7/7` quoted from a neighbour, `302/308` named as a known false positive).
 * Enrolling them would put this file's prose about the forms into the list of
 * things the forms found.
 *
 * ⚠ **The self-exemption is TOTAL, not narrow.** This filter drops the file from
 * the measurement scan, and the historiography table above never reaches it
 * either: that table reads `src` and `shared`, and this file is in `tests/`.
 *
 * ⚠ It is exempt because it QUOTES the forms it bans — the tables below spell
 * them out — so scanning itself would red on its own fixtures. The cost is that
 * nothing guards this file's own comments. `line-anchor-authority` closes the
 * same shape with a CONTROL cell pinning what its exempted file may carry; there
 * is no such cell here.
 */
const SELF = "comment-historiography-authority.test.ts";

/**
 * The banned forms, each unambiguous enough that a match is a defect rather
 * than a judgement call. Anchored on the phrase, not on a whole sentence, so a
 * reflow cannot smuggle one past — see `normalize`.
 */
/**
 * The three parts of "this text said X", composed rather than written as one
 * literal: a POINTER at the text at hand, a NOUN naming the document, and a
 * VERB reporting what it said.
 *
 * ⚠ Composed because the single literal trips `sonarjs/regex-complexity`, and
 * splitting it by MEANING is the readable way to stay under that bar — each
 * fragment is one of the three things the form requires.
 */
function documentSaidPattern(): RegExp {
  const pointer =
    "(?:this|its|(?:the|a|an) (?:previous|earlier|first|original))";
  const document =
    "(?:revision|version|draft|note|paragraph|comment|sentence|wording|spelling|docblock|header|correction)";
  // The gap excludes NEWLINE — see the note beside the form below.
  const reported =
    "(?:said|claimed|promised|argued|asserted|spelled|omitted|read|named)";

  return new RegExp(
    String.raw`\b${pointer} ${document}\b[^.\n]{0,60}?\b${reported}\b`,
    "gi",
  );
}

/**
 * A spelled-out numeral.
 *
 * ⚠ `one` is absent deliberately — see the forms below.
 *
 * ⚠ **The list runs past `twelve` because prose does.** Stopping at twelve was
 * a silent ceiling: `fourteen files`, `seventeen files`, `thirteen cells`,
 * `thirty cells` and `nineteen packages` all sit in the tree in front of a
 * countable noun, and none of them was reachable.
 */
const SPELLED =
  "two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty";

/**
 * A count of code artifacts — composed rather than written as one literal, the
 * same way `documentSaidPattern` is, and for the same reason: the single form
 * trips `sonarjs/regex-complexity`, and splitting it by MEANING keeps each
 * fragment answerable on its own.
 *
 * Four fragments: what must NOT precede the number, the NUMBER itself in either
 * spelling, an optional qualifier, and the COUNTABLE noun.
 */
function countedArtifactPattern(): RegExp {
  // A framework major reads as a count without this: `React 18 consumers`
  // matched twice, in `HttpStatusProvider` and `legacy.ssr`.
  const notAVersion = String.raw`(?<!\b(?:React|Preact|Vue|Angular|Solid|Svelte|Node|TypeScript|ESLint|Vite|Vitest|ES)\s)`;
  const numeral = String.raw`(?<![\w#§.])(?:\d+|\b(?:${SPELLED}))`;
  const qualifier = String.raw`(?:more\s+|other\s+|such\s+|remaining\s+)?`;
  // Countable only. `door`, `arm`, `seam`, `place` and `case` spell POSITION,
  // and admitting them drew position and nothing else.
  const countable = String.raw`(?:call\s+sites?|callers?|adapters?|consumers?|plugins?|packages?)\b`;

  return new RegExp(
    String.raw`${notAVersion}${numeral}\s+${qualifier}${countable}`,
    "gi",
  );
}

/**
 * A count of tree artifacts: `4540 tests`, `55 cells`, `4542 core tests`.
 *
 * ⚠ **The optional word between the number and the noun is not decoration.**
 * Without it the form misses `4542 core tests`, `464 property tests`,
 * `115 red tests` and `4056 passing tests` — twelve sites, nine of them real
 * counts. It is constrained twice, and both constraints are measured: the word
 * must be LOWER-CASE (`6 Empty-string edge` is a fixture size, not a count) and
 * must not be `the` (`4 the send` names a send, not four of them). The form
 * carries no `i` flag for the same reason — and drops nothing by it, since
 * every noun in this tree is written lower-case.
 *
 * ⚠ `cell` is in the noun list because a table-driven suite counts CELLS rather
 * than tests, and a cell count drifts the same way a test count does — one
 * `it.each` row added, one number wrong. The example that motivated it is gone
 * from the tree, which is the outcome the form is for; the form stays because
 * the shape recurs, not because that site still stands.
 */
function treeArtifactCountPattern(): RegExp {
  const numeral = String.raw`(?<![\w#§.])\d+`;
  const qualifier = String.raw`(?:(?!the\b)[a-z][a-z-]*\s+)?`;
  const artifact = String.raw`(?:test|file|send|ask|traversal|edge|cell)s?\b`;

  return new RegExp(String.raw`${numeral}\s+${qualifier}${artifact}`, "g");
}

/** The spelled-out half of `N tests/files/sends`, which digits alone walked past. */
function spelledTreeCountPattern(): RegExp {
  const numeral = String.raw`(?<![\w#§.])\b(?:${SPELLED})`;
  const artifact = String.raw`(?:test|file|send|ask|traversal|edge)s?\b`;
  // `two files AWAY` is a distance, not a count. It sat in `routerFSM` when
  // this was written.
  const notADistance = String.raw`(?!\s+away)`;

  return new RegExp(String.raw`${numeral}\s+${artifact}${notADistance}`, "gi");
}

const BANNED: readonly { readonly form: string; readonly re: RegExp }[] = [
  {
    // ⚠ Two exclusions, both calibrated on this tree rather than guessed.
    // A preceding form of "be" marks the instrumental sense ("the map IS used
    // to key the cache"); so does a sentence-initial capital, which is how a
    // purpose fragment is written ("Used to distinguish a browser-initiated
    // navigation"). Measured: 84 historical against 1 "be"-preceded and 5
    // sentence-initial, and every historical one is lower-case mid-sentence.
    // ⚠ TWO capitalised spellings are admitted back, because neither can be a
    // purpose fragment. Measured on the scan set: all eleven `Used to …`
    // occurrences read "Used to distinguish / identify / detect / validate" and
    // none is followed by "be"; `USED TO` in full caps is this repository's
    // EMPHASIS, and its one occurrence was historiography that the lower-case
    // form walked straight past.
    form: "used to",
    re: /(?<!\b(?:is|are|be|been|being) )\b(?:used to|USED TO|Used to be)\b/g,
  },
  {
    // ⚠ The ADJECTIVE alternates, and that is the whole reach of this form.
    // Enumerating three nouns behind one adjective was a hole a synonym walked
    // through: measured on this tree, `an earlier` matched ONE site while
    // `the first` matched five and `a previous` one more. The noun list stays
    // narrow on purpose — "the original error" and "the first segment" are
    // ordinary present-tense prose, and only `revision|version|draft` names the
    // DOCUMENT rather than the subject.
    form: "an earlier/previous/first revision",
    re: /\b(an|a|the|its|one) (earlier|previous|prior|former|first|initial) (revision|version|draft)\b/gi,
  },
  {
    // ⚠ The PREDICATE, not the noun. The sibling above keeps its noun list
    // narrow on purpose, so "the former defensive `if (…) reject` was dead
    // code" walks straight past it, and that is how a retired guard is
    // described.
    //
    // ⚠ `former` ALONE, and the alternates are what the measurement removed.
    // Widened to the sibling's full list this reds ten sites and two of them
    // are ordinary runtime prose — "re-seat the previous entry … when there
    // was none", "for the initial transition … whose namespace was not claimed
    // yet". `former` is the one adjective with no live sense: it means "the one
    // that used to be", so a past-tense copula behind it is the form itself
    // rather than a coincidence. Measured on this tree: eight hits, all
    // historiography.
    //
    // ⚠ The gap admits `.`, because a code reference carries one
    // (`allowed.includes`), so the stop is a SENTENCE boundary rather than any
    // period.
    form: "the former X was",
    re: /\b(the|an?|its|one) former (?:(?![.;] )[^\n]){0,70}\b(was|were)\b/gi,
  },
  {
    // Without the adjective too: a bare count of the document's own revisions
    // is the same claim, and the sibling form above does not reach it.
    form: "N revisions",
    re: /\b(two|three|four|five|both|several) (revisions|versions|drafts)\b/gi,
  },
  {
    // ⚑ DERIVED from the shape rather than enumerated from phrases: a pointer at
    // THIS text, a noun naming the DOCUMENT, and a verb reporting what it said.
    // That triple is what separates narration from the ordinary past tense the
    // tree is full of — "measured, it carries", "the value came out of a throw"
    // — whose subject is the code or the measurement, not the paragraph.
    //
    // ⚠ Calibrated, not guessed. The loose form (any document noun near any
    // reporting verb) draws 9 and two are legitimate: "both nullish spellings
    // mean 'the caller SAID nothing'" and "the spelling is not the thing being
    // NAMED". Requiring the pointer drops both and keeps all seven.
    //
    // ⚠ The gap excludes NEWLINE, and that is the trap this file names one
    // paragraph up: comments are joined by `\n` precisely so a match cannot
    // bridge two of them, and a gap class that admits `\n` walks straight
    // through that. Measured — with `[^.]` it reported a `routerFSM` site whose
    // two halves live in different comments.
    //
    // ⚠ A third candidate was measured and REFUSED: `(this|it) (replaced|
    // superseded)` draws 12, and roughly a third are IDENTIFICATION rather than
    // narration — "the slot it replaced is sealed by nobody else" names WHICH
    // slot. No pattern separates those two uses, so the form stays out.
    form: "this note said X",
    re: documentSaidPattern(),
  },
  {
    // ⚠ No exclusion, and that is a MEASUREMENT rather than an oversight.
    // The forward-looking sense — "blocked until #123", "until #123 lands" —
    // would be a legitimate note about a pending dependency, and the scan set
    // contains none of it: zero hits for that shape anywhere in `packages` or
    // `shared`. If one ever appears the table reds and asks, which is the right
    // moment to calibrate rather than now.
    //
    // ⚠ THREE spellings, and the lower-case-only form was a hole this table
    // could not see through. `Until` opens a sentence, which is where a docblock
    // actually writes this — measured by planting `Until #2172 those slots were
    // …` in `src` and running this file: it stayed GREEN. `UNTIL` is this
    // repository's emphasis, admitted for the reason `used to` admits `USED TO`.
    // No `i` flag, so the enumeration stays the thing being read.
    form: "until #NNNN",
    re: /\b(?:until|Until|UNTIL) #\d+/g,
  },
  {
    // The sibling above, which `CLAUDE.md` bans by name beside it. A bare
    // issue reference next to a statement of what holds is fine; `before`
    // dates the sentence to a change instead.
    //
    // ⚠ No exclusion, calibrated as the sibling's is. Measured on the scan
    // set: two hits, both narrating a change, none forward-looking ("must
    // land before #123"). The three spellings are the sibling's, for the same
    // reasons.
    form: "before #NNNN",
    re: /\b(?:before|Before|BEFORE) #\d+/g,
  },
  {
    // The `before #NNNN` sibling with the preposition fused to the number:
    // `pre-#NNNN` dates the sentence to a change the same way, and it has no
    // other use in the scan set.
    //
    // ⚠ No exclusion, calibrated as the sibling's is. Measured on the scan
    // set when the form was added: three hits, each narrating a change, and
    // the change that added the form rewrote them. The three spellings are
    // the sibling's.
    form: "pre-#NNNN",
    re: /\b(?:pre|Pre|PRE)-#\d+/g,
  },
  {
    // The `before #NNNN` sibling, facing the other way: `since #NNNN` dates
    // the sentence to the change it follows. A bare reference beside the
    // statement — `(#NNNN)` — points at the same record without the date.
    //
    // ⚠ No exclusion, calibrated as the siblings' are. Measured on the scan
    // set when the form was added: thirty hits, two of them with the number
    // on the next line of a `//` run, and the change that added the form
    // rewrote them. The one that read as "because" (`since #1706 makes it
    // born`) credited a change rather than the code too, so it calls for no
    // exclusion. The three spellings are the siblings'.
    form: "since #NNNN",
    re: /\b(?:since|Since|SINCE) #\d+/g,
  },
  {
    // ⚠ The PREPOSITION carries it, not the verb. `measured` alone is ordinary
    // and desirable — this repository asks for measurements — so the form is the
    // one that DATES a measurement to before a change, which `CLAUDE.md` bans by
    // name: "not what was measured and rejected on the way".
    //
    // ⚠ The noun stays open on purpose. Measured on the scan set, the six sites
    // read "before the fix" twice, "before the change", "before the hoist",
    // "before this landed" and "before the term was added" — one shape, five
    // nouns, and enumerating them would leave the sixth spelling free. A
    // measurement that justifies the CURRENT shape carries no date and does not
    // match: "this branch is 6.3 % cheaper here" is untouched.
    form: "measured before X",
    re: /\b[Mm]easured before\b/g,
  },
  {
    // Not introductory: this one names the LOCATION and lets an ordinary
    // past-tense verb carry the history. What a phrase list cannot reach is the
    // header's "floor, not a ceiling" ⚠, which owns it.
    form: "that stood here",
    re: /\bstood (here|there)\b/gi,
  },
  {
    // ⚠ Three phrases were drawn from real sites of this family and ONE met the
    // bar this table sets — "unambiguous enough that a match is a defect".
    // `until then` and `before that change` are NOT here: `until` and `before`
    // are live in the scanned comments as ordinary sequencing and `change` as
    // the router's own vocabulary, while this phrase belongs to no runtime
    // vocabulary at all. Admitting either of the other two would make a match a
    // judgement call, which is the one thing every entry above avoids.
    form: "a previous revision of this",
    re: /\b(a|an|the) (previous|prior) (revision|version) of (this|the)\b/gi,
  },
  {
    // ⚠ Added because this table did not reach the form that got past it, and
    // neither did Vale: a `src` docblock narrated "the first out-of-core copy
    // … was wrong on the first attempt and misdescribed on the second". The
    // history rides an ordinary past-tense VERB, which is what every entry
    // above is built to avoid matching.
    //
    // ⚠ The verb names the act of DESCRIBING, and that is what clears the bar.
    // `wrong`, `broken`, `missing` and `dead` describe RUNTIME state as readily
    // as a paragraph, so a past copula in front of one is a judgement call —
    // measured, `(was|were) wrong` draws FOUR sites here and one annotates a
    // deliberately wrong EXAMPLE ("Two things were wrong with it"), while
    // `(was|were) (broken|dead|silent|missing)` draws five and most are
    // ordinary sequencing ("a non-object value was silently dropped, because").
    // Nothing in this tree is DESCRIBED by the code, so these have no runtime
    // sense and a match is a defect.
    //
    // ⚠ Zero here, and ONE outside the scan set — a `sources` CHANGELOG entry
    // reporting a corrected tooltip, which is history in its own home. So the
    // form is calibrated on this set, like every entry above, and is not
    // portable to the Markdown corpus.
    form: "misdescribed / overstated",
    re: /\bmis(?:described|stated|characteri[sz]ed)\b|\bmis-stated\b|\b(?:over|under)stated\b/gi,
  },
  {
    // ⚠ The ordinal dates a DRAFT of the work, and a comment about the present
    // never needs one.
    //
    // ⚠ `pass` is excluded, and the exclusion IS the measurement: `the first
    // pass` draws three sites in `rx/takeUntil`, all runtime — "`notifierSubscription`
    // is unassigned on the first pass". `attempt` and `try` name no runtime
    // concept here: `attempt` appears 24 times in the scan set and never once
    // behind an ordinal.
    //
    // ⚠ Zero here, ONE in `tests/` ("The first attempt at this cell asserted
    // which encoder"), which is outside the rule's reach and is the same form.
    form: "the Nth attempt",
    re: /\b(?:the|an?|its) (?:first|second|third) (?:attempt|try)\b/gi,
  },
  {
    // ⚠ Added because this table did not reach the form that got past it. A
    // docblock rewritten on 2026-09-05 narrated its own previous text as "the
    // older wording promised …", and neither the entries above nor a grep over
    // `used to | carried | until # | was` sees it: the history rides a NOUN for
    // the text itself, with an ordinary verb after it.
    //
    // ⚠ The noun set is closed on purpose, and its precision is a property of
    // THIS SCAN SET rather than of the words. `wording`, `phrasing` and `text`
    // name no runtime concept in `packages/*/src` + `shared/`, so here a match
    // is a defect rather than a judgement call — the bar every entry above sets.
    // Measured outside it, the form scores 0 of 2: both hits in `tests/` are the
    // aria-live announcer, whose "previous text" is a value. So the entry is not
    // portable, and the first edition of this note said "in this tree" where it
    // had only checked the scan set.
    //
    // `the older behaviour` and `the older shape` are NOT here: both name the
    // code rather than the comment, and describing what the code did before is
    // already covered by `used to`.
    form: "the older wording/phrasing/text",
    re: /\b(the|an?) (older|earlier|previous|original) (wording|phrasing|text)\b/gi,
  },
];

function tsFiles(directory: string): string[] {
  const out: string[] = [];

  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const full = path.join(directory, entry.name);

    if (entry.isDirectory()) {
      out.push(...tsFiles(full));
    } else if (entry.name.endsWith(".ts")) {
      out.push(full);
    }
  }

  return out;
}

/**
 * Every comment in the file, as text, taken from a PARSED tree: the leading and
 * trailing trivia of every token, de-duplicated by position and returned in
 * source order. A `//` inside a string or a regex is not a comment, so a banned
 * phrase there cannot red the table.
 *
 * ⚠ A bare `ts.createScanner(...).scan()` loop CANNOT do this, and the failure is
 * silent in both directions. It has no parser to tell it when a `/` opens a regex
 * or when a `}` resumes a template, so the first `` `${…}` `` or `/…/` in a file
 * desynchronises it: measured on this tree, 75 of 437 files lost 2546 comments
 * between them — `api/getRoutesApi.ts` reported 22 of its 379 — and everything
 * after the first template substitution was invisible to every banned form, not
 * only to the ones added last. It also INVENTS: `shared/browser-env/url-parsing.ts`
 * yielded `"//;"`, the tail of a regex, as a comment. Both directions are pinned
 * by cells below.
 */
// ⚠ The `jsx` argument is a PROVEN EQUIVALENT in the mutation-testing sense and
// is kept anyway: measured across all 73 `.tsx` files in the tree, parsing them
// as `.ts` loses zero comments, because the parser's error recovery still walks
// every trivia range. No cell can discriminate it, so none pretends to — and the
// failure it forecloses (a JSX form the recovery does not survive) is the silent
// kind this extractor exists to prevent.
interface CommentRange {
  readonly pos: number;
  readonly text: string;
}

function commentsOf(source: string, jsx = false): string[] {
  return commentRanges(source, jsx).map((range) => range.text);
}

function commentRanges(source: string, jsx = false): CommentRange[] {
  const file = ts.createSourceFile(
    jsx ? "scan.tsx" : "scan.ts",
    source,
    ts.ScriptTarget.Latest,
    /* setParentNodes */ true,
    jsx ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
  const found = new Map<number, string>();

  const take = (ranges: readonly ts.CommentRange[] | undefined): void => {
    for (const range of ranges ?? []) {
      found.set(range.pos, source.slice(range.pos, range.end));
    }
  };

  // Both halves are load-bearing: leading trivia alone loses a trailing `// note`
  // on a code line, measured at 18 files and 30 comments on this tree.
  const walk = (node: ts.Node): void => {
    take(ts.getLeadingCommentRanges(source, node.getFullStart()));
    take(ts.getTrailingCommentRanges(source, node.getEnd()));

    for (const child of node.getChildren(file)) {
      walk(child);
    }
  };

  walk(file);

  return [...found]
    .toSorted(([a], [b]) => a - b)
    .map(([pos, text]) => ({ pos, text }));
}

/** The scan sets' blocks, parsed once at collection by the loop below. */
const primed = new Map<string, string[]>();

/**
 * A file's comments grouped into BLOCKS, normalized.
 *
 * ⚑ The unit is a run of consecutive `//` lines, or one `/** ... *\/`, and it is
 * a measured choice rather than a natural one. `commentRanges` hands back each
 * `//` line as its own comment, and over the scan set only FOUR of the 52 claim
 * blocks that carry both a number and a named owner have the two on the same
 * line — 23 are `//` runs with them on different lines. A per-comment unit
 * therefore sees almost no owner at all.
 *
 * ⚠ `.svelte` gets one pseudo-block of the whole collapsed file, for the same
 * reason `matchText` gives it the whole text: there is no TypeScript parser for
 * it here, and an over-read that reds is better than a silent skip.
 */
function blocksOf(file: string): string[] {
  const hit = primed.get(file);

  if (hit) {
    return hit;
  }

  const source = readFileSync(file, "utf8");

  if (file.endsWith(".svelte")) {
    return [source.replaceAll(/\s+/g, " ")];
  }

  const ranges = commentRanges(source, file.endsWith(".tsx"));

  return groupRuns(withLines(source, ranges)).map((block) => normalize(block));
}

/** Each comment with the line it starts on, counted in one forward pass. */
function withLines(
  source: string,
  ranges: readonly CommentRange[],
): { text: string; line: number }[] {
  let cursor = 0;
  let line = 0;

  return ranges.map((range) => {
    while (cursor < range.pos) {
      if (source[cursor] === "\n") {
        line++;
      }

      cursor++;
    }

    return { text: range.text, line };
  });
}

/** A `/* *\/` is its own block; adjacent `//` lines join into one. */
function groupRuns(items: readonly { text: string; line: number }[]): string[] {
  const blocks: string[] = [];
  let run: { text: string; line: number } | undefined;

  const flush = (): void => {
    if (run) {
      blocks.push(run.text);
      run = undefined;
    }
  };

  for (const item of items) {
    if (!item.text.startsWith("//")) {
      flush();
      blocks.push(item.text);
      continue;
    }

    if (run && item.line === run.line + 1) {
      run = { text: `${run.text}\n${item.text}`, line: item.line };
      continue;
    }

    flush();
    run = { text: item.text, line: item.line };
  }

  flush();

  return blocks;
}

interface Row {
  file: string;
  form: string;
  count: number;
}

/**
 * Comment text with its DECORATION removed and all whitespace collapsed, so a
 * phrase reads the same however prettier wrapped it. Without this the guard is
 * defeated by a line break: `used to\n * be` matches nothing, and reflowing a
 * docblock is the most ordinary edit there is.
 */
function normalize(comment: string): string {
  return comment
    .replaceAll(/^\/\*/g, " ")
    .replaceAll(/\*\/$/g, " ")
    .replaceAll(/^[ \t]*\/\//gm, " ")
    .replaceAll(/^[ \t]*\*/gm, " ")
    .replaceAll(/\s+/g, " ");
}

/**
 * The text a file's banned forms are matched against.
 *
 * Joined by NEWLINE, not by space: normalization repairs a reflow INSIDE one
 * comment, and there is no reflow to repair between two of them. A space here
 * would let a comment ending "used to" and the next one starting "be" bridge
 * into a match that is in neither.
 *
 * ⚠ `.svelte` gets the WHOLE file instead, because there is no TypeScript
 * parser for it here. That over-reads — a banned phrase in markup or in a
 * string would count — and the direction is deliberate: an over-read reds and
 * asks a human, while the parser-less alternative is to skip eleven adapter
 * files in silence. Measured: zero hits in their raw text today.
 */
function matchText(file: string): string {
  return blocksOf(file).join("\n");
}

/**
 * The test files a block names as the owner of its number.
 *
 * ⚑ A NAME, not a word. `authority` and `census` appear in the prose of blocks
 * that own nothing, and neither can be checked against the tree — a name can,
 * which is what makes the cell below possible. Measured, the looser predicate
 * buys three more hits and not one more row, so it costs a verification and
 * returns nothing.
 */
function ownersNamed(block: string): string[] {
  return [...block.matchAll(/\b[\w.-]+\.(?:test|properties)\.tsx?\b/g)].map(
    (match) => match[0],
  );
}

/**
 * Basenames of every test in the tree, for the existence half of the predicate.
 *
 * ⚠ That glob is the WHOLE population, measured rather than assumed: every test
 * file outside it sits under `examples/`, which is out of scope by owner
 * decision. Derived from the glob rather than from `git ls-files` so the cell
 * spawns no process.
 */
let ownerNames: Set<string> | undefined;

function isLiveTest(name: string): boolean {
  ownerNames ??= new Set(
    globSync(`${PACKAGES_DIR}/*/tests/**/*.{ts,tsx}`).map((file) =>
      path.basename(file),
    ),
  );

  return ownerNames.has(name);
}

/**
 * Does this block hand its number to a test that EXISTS?
 *
 * ⚠ The existence half is not belt-and-braces, and the measurement that added
 * it is the reason. A bare name-match exempted nine blocks that name a DELETED
 * file — "relocated from the deleted `caveat-locks.test.ts`", "replaces
 * `commit-ask-snapshot-1649.test.ts`", "Merged from the former
 * `subscribe-leave.properties.ts`". Those name a PREDECESSOR, not an owner, and
 * an exemption that outlives the test it points at is the number buying
 * permanent silence.
 *
 * ⚑ It is also what makes a RENAME red: the exemption lapses, the count returns
 * to the table, and `toStrictEqual` reds on the row that reappears. No separate
 * dangling-pointer cell is needed for that, and one written on this predicate
 * would have the wrong population — it would flag the nine sentences above,
 * which are prose about a deleted file rather than a claim of ownership.
 */
function hasLiveOwner(block: string): boolean {
  return ownersNamed(block).some((owner) => isLiveTest(owner));
}

/**
 * Every count form, per BLOCK, with a block that names its owner counted as
 * discharged.
 *
 * ⚑ **`CLAUDE.md` asks for exactly this and nothing recognised it.** "A number
 * in a docblock is a promise to re-measure it. Prefer naming the authority over
 * restating the count." Before this, a row left the baseline only by DELETING
 * the number; naming the owner — the remedy the rule names — bought nothing.
 *
 * ⚠ It guards the PRESENCE of an owner, never the VALUE of the number. It does
 * not know whether the figure is right and will not learn. What protects the
 * value is the rule itself — declining to write a count that will need
 * re-measuring — and the census tripwire cannot be leaned on here either, since
 * it keys on the marker LINE (#2120) and a number on a continuation line moves
 * underneath it silently.
 */
function scanBlocks(
  files: readonly string[],
  forms: readonly { readonly form: string; readonly re: RegExp }[],
): Row[] {
  const rows: Row[] = [];

  for (const file of files) {
    const relative = path.relative(REPO_ROOT, file);
    const counts = new Map<string, number>();

    for (const block of blocksOf(file)) {
      if (hasLiveOwner(block)) {
        continue;
      }

      for (const { form, re } of forms) {
        const hits = [...block.matchAll(re)].length;

        if (hits > 0) {
          counts.set(form, (counts.get(form) ?? 0) + hits);
        }
      }
    }

    for (const [form, count] of counts) {
      rows.push({ file: relative, form, count });
    }
  }

  return rows.toSorted((a, b) =>
    a.file === b.file
      ? a.form.localeCompare(b.form)
      : a.file.localeCompare(b.file),
  );
}

function scan(
  files: readonly string[],
  forms: readonly { readonly form: string; readonly re: RegExp }[] = BANNED,
): Row[] {
  const rows: Row[] = [];

  for (const file of files) {
    const text = matchText(file);
    const relative = path.relative(REPO_ROOT, file);

    for (const { form, re } of forms) {
      const count = [...text.matchAll(re)].length;

      if (count > 0) {
        rows.push({ file: relative, form, count });
      }
    }
  }

  return rows.toSorted((a, b) =>
    a.file === b.file
      ? a.form.localeCompare(b.form)
      : a.file.localeCompare(b.file),
  );
}

/**
 * Both scan sets, read and parsed ONCE at collection, so no cell parses.
 *
 * ⚑ **The cost is coverage instrumentation, not the algorithm.** A plain node
 * process parses the test tree several times faster than a coverage-enabled
 * vitest worker does, because V8 counts blocks for every line of the
 * TypeScript compiler this walk executes, and a loaded CI runner multiplies
 * that again. A parse inside a cell runs under `testTimeout`, which a
 * whole-corpus parse can miss even at 120 s (#2335).
 *
 * ⚠ Two cheaper extractors were measured and BOTH are rejected on what they
 * see, not on speed. `setParentNodes: false` returns identical text and saves
 * 11 %, too little to matter. `ts.forEachChild` in place of
 * `node.getChildren()` runs 2.6× faster and loses 644 comments across 190
 * files, because it skips the tokens a comment before a closing brace attaches
 * to — the silent blindness this extractor exists to prevent.
 */
for (const file of [...scannedFiles(), ...testTreeFiles()]) {
  primed.set(file, blocksOf(file));
}

/**
 * The sites that remain: NONE — for every phrase `BANNED` names. The assertion
 * is the strongest form that fact can take: `toStrictEqual([])` reds on the
 * first comment that spells one of them.
 *
 * ⚠ Empty is a state, not a property. This table is a FLOOR under the phrases
 * `BANNED` names, and the header's second ⚠ owns what it cannot reach; a
 * comment can narrate a change without any of them. Adding a row back is
 * retreat, not bookkeeping.
 */
const BASELINE: readonly Row[] = [];

/**
 * A count of TREE ARTIFACTS in a `src` comment — tests, files, sends, traversals.
 *
 * ⚑ A different rot from historiography, and a faster one. "4761 tests, zero
 * failures" is TRUE when written and wrong on the next commit that adds a test,
 * and nothing re-runs it: a `DISPOSE` census recorded in `routerFSM` was found
 * off by several multiples while the SHAPE it supported was unchanged.
 *
 * ⚠ Percentages and timings are deliberately NOT here, and that is measured
 * rather than squeamish: they draw 116 and 83 hits, they measure the CODE
 * instead of the tree, and CLAUDE.md wants those trade-offs recorded. Only a
 * count that grows when somebody adds a test belongs in this table.
 *
 * ⚠ This does not DETECT staleness — nothing can, short of re-running each
 * census. What it does is make a new one a deliberate act, and give the numbers
 * that need re-measuring one list instead of none.
 */
const STALE_COUNTS: readonly { readonly form: string; readonly re: RegExp }[] =
  [
    {
      // The lookahead keeps `#1234`, `§7.2` and `ES2022` out: a number is a claim
      // only when it counts something the tree contains.
      form: "N tests/files/sends",
      re: treeArtifactCountPattern(),
    },
    {
      form: "all/only/exactly N",
      re: /(?<![\w#§.])\b(all|only|exactly)\s+\d+\b/gi,
    },
    {
      // ⚠ The optional `the` is not decoration. Without it the form misses
      // `54 of the 55 cells`, which is the exact spelling a stale census in
      // `prototype-chain-reads-1798` wore while the file had grown to 56.
      // Measured: admitting it adds ZERO hits to this scan set, so the widening
      // costs nothing and closes a hole this table demonstrably had.
      form: "N of M",
      re: /(?<![\w#§.])\b\d+\s+of\s+(?:the\s+)?\d+\b/gi,
    },
    {
      // ⚠ A bare RATIO is the other spelling a census wears, and no form above
      // reaches it: `type-mirror-authority` carried "GREEN at 7/7" for a
      // relation running at 4/4. Spaces are excluded deliberately — `4 / 5` in
      // `Router.ts` is a pair of slot POSITIONS, not a ratio, and admitting
      // spaces drew it. The remaining false positive is HTTP status pairs
      // (`302/308`), which no lexical rule separates; it sits in the baseline
      // below, which is what the baseline is for.
      form: "N/M",
      re: /(?<![\w#§.\-/])\d+\/\d+(?![\w/])/g,
    },
    {
      // ⚠ **A spelled-out numeral is the same promise as a digit**, and the
      // digit-only forms above walk past it: `four other call sites` and
      // `12 call sites` both went uncaught while `7 tests` reded. `one` is
      // excluded deliberately — it almost never sizes a set here ("one door
      // lower", "one place") and admitting it drew nothing but position.
      //
      // ⚠ The nouns are the COUNTABLE ones only. `door`, `arm`, `seam`, `place`
      // and `case` were measured and dropped: they spell position, not size.
      // Measured over the scan set by a four-lens classification of every hit —
      // 40 of 48 size a set, and none of the eight misses wore these nouns.
      form: "N code-artifacts",
      re: countedArtifactPattern(),
    },
    {
      // ⚠ The version lookbehind above is not decoration here either, but the
      // trap this form carries is `two files AWAY` — a distance, not a count.
      // Both spellings were live in the tree when this was written.
      form: "WORD tree-artifacts",
      re: spelledTreeCountPattern(),
    },
  ];

/**
 * Where those counts live today — a list of numbers that need re-measuring, not
 * an allow-list. Shrink it by naming the authority instead of restating the
 * count; never grow it without meaning to.
 */
/**
 * The forms that reach the TEST tree, a subset of the table above.
 *
 * ⚑ Chosen by what #2111 measured there — "only measurements rot" — and then
 * verified rather than assumed: a stratified sample of forty hits was
 * classified by hand against "does one more test / cell / file make this
 * sentence false?". **33 of 40 size the tree — 82%**, against the 45-48% that
 * made #2111 reject widening the tense ratchet here.
 *
 * ⚠ The misses are two shapes, and neither is separable by pattern. Four are
 * FIXTURES — a number describing the test's own data, which moves only with the
 * test that states it. Three are not counts at all: a probability written as a
 * ratio (`1/3`), a pair of HTTP statuses, and a pointer at rows of a table
 * (`INVARIANTS \`subscribeLeave\` 8/9`). That last shape does not occur in `src`
 * at all — it is an idiom of the test tree, and no lexical rule tells it from a
 * measured ratio.
 *
 * ⚠ Per-form precision is NOT stated here, and the reason is the sample: split
 * four ways it leaves two or three observations per form, which is enough to
 * mislead. One lens read `N/M` as useless on three hits; the full listing shows
 * it carrying `3990/3990`, `14/14` and `7/7` — measurements, two of them
 * already wrong.
 *
 * The two forms left OUT are a volume decision, not a precision one:
 * `all/only/exactly N` draws 96 hits in `tests/` and `N code-artifacts` 41, and
 * neither counts the tree — they count arguments, arrays and iterations
 * belonging to the test that states them.
 */
/**
 * Past-tense NARRATION — a comment describing how the code behaved rather than
 * how it behaves.
 *
 * ⚑ A third form set because `BANNED` cannot reach this one. Every entry there
 * names the TEXT ("used to", "an earlier revision", "this note said X"), so a
 * docblock that narrates the DEFECT in ordinary past tense passes it. Measured
 * twice in one session, both times on a fix's own docblock and both times with
 * this file green: "was already refused while the same code from a decoder was
 * not", "It asked whether the OWNER had moved".
 *
 * ⚠ These forms do NOT classify — they COUNT. A hit is "re-read this", not "this
 * is a defect": `was already` is legitimate wherever it describes an ordering
 * that still holds. The ratchet earns its place by making an ADDITION visible,
 * not by being right about each row.
 *
 * ⚠ `no longer` / `any more` is left OUT, and it is a VOLUME decision like the
 * two `MEASUREMENT_FORMS` above it: measured, it draws 33 rows against these
 * two forms' 30 together, and most of them state what the tree holds NOW ("a
 * route the new tree no longer holds"). A baseline that large gets re-generated
 * rather than read, which trains the opposite of what it is for.
 */
const NARRATION_FORMS: readonly {
  readonly form: string;
  readonly re: RegExp;
}[] = [
  // Past perfect in a code comment is almost always narration: the sentence has
  // to be about a state that preceded another one.
  { form: "had + participle", re: /\bhad\s+(?:not\s+)?\w+ed\b/giu },
  {
    // The adjective list is what keeps this off ordinary prose — a bare
    // `was`/`were` draws every passive in the tree.
    form: "was/were + state",
    re: /\b(?:was|were)\s+(?:not\s+)?(?:already|still|then|left|refused|banned|allowed|kept|dropped)\b/giu,
  },
];

/**
 * Narration standing in `src` today.
 *
 * ⚑ A list of sentences that need RE-READING, not an allow-list — the same
 * contract `MEASUREMENT_BASELINE` states. Shrink it by rewriting the sentence in
 * the present, never by widening a row's count.
 */
const NARRATION_BASELINE: readonly Row[] = [
  {
    file: "packages/core/src/api/cloneRouter.ts",
    form: "had + participle",
    count: 1,
  },
  {
    file: "packages/core/src/api/getRoutesApi.ts",
    form: "was/were + state",
    count: 2,
  },
  {
    file: "packages/core/src/channels/defaults.ts",
    form: "was/were + state",
    count: 2,
  },
  {
    file: "packages/core/src/channels/modeGate.ts",
    form: "was/were + state",
    count: 1,
  },
  {
    file: "packages/core/src/engine/builder/computeCaches.ts",
    form: "was/were + state",
    count: 1,
  },
  {
    file: "packages/core/src/engine/createMatcher.ts",
    form: "was/were + state",
    count: 1,
  },
  {
    file: "packages/core/src/engine/path-matcher/registration/errors.ts",
    form: "was/were + state",
    count: 2,
  },
  {
    file: "packages/core/src/engine/path-matcher/registration/trie.ts",
    form: "was/were + state",
    count: 1,
  },
  {
    file: "packages/core/src/engine/search-params/searchParams.ts",
    form: "was/were + state",
    count: 1,
  },
  {
    file: "packages/core/src/helpers.ts",
    form: "was/were + state",
    count: 1,
  },
  {
    file: "packages/core/src/namespaces/EventBusNamespace/EventBusNamespace.ts",
    form: "was/were + state",
    count: 2,
  },
  {
    file: "packages/core/src/namespaces/NavigationNamespace/transition/executeNavigation.ts",
    form: "was/were + state",
    count: 2,
  },
  {
    file: "packages/core/src/namespaces/OptionsNamespace/matcherOptions.ts",
    form: "was/were + state",
    count: 1,
  },
  {
    file: "packages/core/src/namespaces/RouterLifecycleNamespace/RouterLifecycleNamespace.ts",
    form: "had + participle",
    count: 1,
  },
  {
    file: "packages/core/src/namespaces/RoutesNamespace/RoutesNamespace.ts",
    form: "was/were + state",
    count: 2,
  },
  {
    file: "packages/core/src/namespaces/RoutesNamespace/routesStore.ts",
    form: "was/were + state",
    count: 1,
  },
  {
    file: "packages/core/src/Router.ts",
    form: "was/were + state",
    count: 1,
  },
  {
    file: "packages/core/src/routerFSM.ts",
    form: "was/were + state",
    count: 2,
  },
  {
    file: "packages/core/src/types/api.ts",
    form: "was/were + state",
    count: 1,
  },
  {
    file: "packages/logger-plugin/src/internal/performance-marks.ts",
    form: "was/were + state",
    count: 1,
  },
  {
    file: "packages/logger-plugin/src/plugin.ts",
    form: "was/were + state",
    count: 2,
  },
  {
    file: "packages/navigation-plugin/src/navigation-browser.ts",
    form: "was/were + state",
    count: 1,
  },
  {
    file: "packages/sources/src/createActiveNameSelector.ts",
    form: "was/were + state",
    count: 1,
  },
  {
    file: "shared/dom-utils/scroll-restore.ts",
    form: "was/were + state",
    count: 1,
  },
  {
    file: "shared/dom-utils/scroll-spy.ts",
    form: "was/were + state",
    count: 1,
  },
];

const MEASUREMENT_FORMS: readonly {
  readonly form: string;
  readonly re: RegExp;
}[] = [
  { form: "N tests/files/sends", re: treeArtifactCountPattern() },
  { form: "WORD tree-artifacts", re: spelledTreeCountPattern() },
  { form: "N of M", re: /(?<![\w#§.])\b\d+\s+of\s+(?:the\s+)?\d+\b/gi },
  { form: "N/M", re: /(?<![\w#§.\-/])\d+\/\d+(?![\w/])/g },
];

/**
 * Measurements standing in the test tree today.
 *
 * ⚑ A list of numbers that need re-measuring, not an allow-list. Shrink it by
 * naming the authority — `7211cee36` established the remedy for the frozen
 * suite totals in particular: they are REMOVED rather than replaced with
 * today's figure, because substituting one would invent a measurement.
 */
const MEASUREMENT_BASELINE: readonly Row[] = [
  {
    file: "packages/angular/tests/functional/sourceToSignal.test.ts",
    form: "N tests/files/sends",
    count: 1,
  },
  {
    file: "packages/angular/tests/property/helpers.ts",
    form: "N/M",
    count: 3,
  },
  {
    file: "packages/core/tests/engine/property/segments.properties.ts",
    form: "WORD tree-artifacts",
    count: 1,
  },
  {
    file: "packages/core/tests/functional/captured-intrinsics-authority-1971.test.ts",
    form: "N of M",
    count: 1,
  },
  {
    file: "packages/core/tests/functional/captured-intrinsics-authority-1971.test.ts",
    form: "N tests/files/sends",
    count: 1,
  },
  {
    file: "packages/core/tests/functional/computed-key-write-authority-1852.test.ts",
    form: "WORD tree-artifacts",
    count: 1,
  },
  {
    file: "packages/core/tests/functional/fsm-edge-reachability.test.ts",
    form: "WORD tree-artifacts",
    count: 2,
  },
  {
    file: "packages/core/tests/functional/navigation/cancellation-stops-the-guard-walk-1687.test.ts",
    form: "N/M",
    count: 1,
  },
  {
    file: "packages/core/tests/functional/read-count-authority.test.ts",
    form: "N of M",
    count: 3,
  },
  {
    file: "packages/core/tests/functional/read-count-authority.test.ts",
    form: "N tests/files/sends",
    count: 1,
  },
  {
    file: "packages/core/tests/functional/repo-scan-authority-2241.test.ts",
    form: "N tests/files/sends",
    count: 1,
  },
  {
    file: "packages/core/tests/functional/root-slash-traverse-2206.test.ts",
    form: "N tests/files/sends",
    count: 2,
  },
  {
    file: "packages/core/tests/functional/root-slash-traverse-2206.test.ts",
    form: "N/M",
    count: 1,
  },
  {
    file: "packages/core/tests/functional/state/query-strategy-formats-1796.test.ts",
    form: "N tests/files/sends",
    count: 1,
  },
  {
    file: "packages/core/tests/functional/test-name-authority-2125.test.ts",
    form: "N of M",
    count: 1,
  },
  {
    file: "packages/core/tests/functional/type-mirror-authority.test.ts",
    form: "N/M",
    count: 1,
  },
  {
    file: "packages/core/tests/property/utils/fsm/helpers.ts",
    form: "WORD tree-artifacts",
    count: 1,
  },
  {
    file: "packages/core/tests/stress/error-path-storm.stress.ts",
    form: "N of M",
    count: 1,
  },
  {
    file: "packages/core/tests/stress/forward-to-chains.stress.ts",
    form: "N of M",
    count: 1,
  },
  {
    file: "packages/core/tests/stress/stop-start-cycles.stress.ts",
    form: "N of M",
    count: 1,
  },
  {
    file: "packages/core/tests/stress/tree-changed.stress.ts",
    form: "N/M",
    count: 1,
  },
  {
    file: "packages/react/tests/property/navigateWithHash.properties.ts",
    form: "N/M",
    count: 1,
  },
  {
    file: "packages/rsc-server-plugin/tests/stress/rsc-stress.stress.ts",
    form: "N/M",
    count: 1,
  },
  {
    file: "packages/solid/tests/property/createSignalFromSource.properties.ts",
    form: "WORD tree-artifacts",
    count: 1,
  },
  {
    file: "packages/solid/tests/property/helpers.ts",
    form: "N tests/files/sends",
    count: 1,
  },
  {
    file: "packages/solid/tests/stress/store-granularity.stress.tsx",
    form: "N/M",
    count: 1,
  },
  {
    file: "packages/ssr-data-plugin/tests/functional/client-bundle-isolation.test.ts",
    form: "N tests/files/sends",
    count: 1,
  },
  {
    file: "packages/ssr-data-plugin/tests/stress/inject-deferred-scripts.stress.ts",
    form: "N/M",
    count: 3,
  },
  {
    file: "packages/ssr-data-plugin/tests/stress/invalidate-races.stress.ts",
    form: "N/M",
    count: 1,
  },
  {
    file: "packages/svelte/tests/property/helpers.ts",
    form: "N/M",
    count: 3,
  },
  {
    file: "packages/svelte/tests/property/linkUtils.properties.ts",
    form: "N/M",
    count: 1,
  },
];

const COUNT_BASELINE: readonly Row[] = [
  {
    file: "packages/angular/src/functions/injectRouteEnter.ts",
    form: "N code-artifacts",
    count: 1,
  },
  {
    file: "packages/angular/src/providersFactory.ts",
    form: "N code-artifacts",
    count: 1,
  },
  {
    file: "packages/core/src/api/cloneRouter.ts",
    form: "N of M",
    count: 1,
  },
  {
    file: "packages/core/src/api/getPluginApi.ts",
    form: "N code-artifacts",
    count: 1,
  },
  {
    file: "packages/core/src/api/helpers.ts",
    form: "N code-artifacts",
    count: 1,
  },
  {
    file: "packages/core/src/engine/validation/routes.ts",
    form: "N/M",
    count: 1,
  },
  {
    file: "packages/core/src/helpers.ts",
    form: "N code-artifacts",
    count: 2,
  },
  {
    file: "packages/core/src/internals.ts",
    form: "N code-artifacts",
    count: 1,
  },
  {
    file: "packages/core/src/namespaces/EventBusNamespace/EventBusNamespace.ts",
    form: "N code-artifacts",
    count: 2,
  },
  {
    file: "packages/core/src/namespaces/NavigationNamespace/NavigationNamespace.ts",
    form: "N code-artifacts",
    count: 1,
  },
  {
    file: "packages/core/src/namespaces/NavigationNamespace/transition/completeTransition.ts",
    form: "N tests/files/sends",
    count: 1,
  },
  {
    file: "packages/core/src/namespaces/NavigationNamespace/transition/completeTransition.ts",
    form: "WORD tree-artifacts",
    count: 1,
  },
  {
    file: "packages/core/src/namespaces/NavigationNamespace/transition/navigateToNotFound.ts",
    form: "N code-artifacts",
    count: 1,
  },
  {
    file: "packages/core/src/namespaces/OptionsNamespace/matcherOptions.ts",
    form: "N code-artifacts",
    count: 1,
  },
  {
    file: "packages/core/src/namespaces/RoutesNamespace/RoutesNamespace.ts",
    form: "N code-artifacts",
    count: 4,
  },
  {
    file: "packages/core/src/namespaces/RoutesNamespace/routesStore.ts",
    form: "N code-artifacts",
    count: 1,
  },
  {
    file: "packages/core/src/pipeline/canonicalize.ts",
    form: "N code-artifacts",
    count: 2,
  },
  {
    file: "packages/core/src/Router.ts",
    form: "N code-artifacts",
    count: 1,
  },
  {
    file: "packages/core/src/routerFSM.ts",
    form: "N of M",
    count: 1,
  },
  {
    file: "packages/core/src/routerFSM.ts",
    form: "N tests/files/sends",
    count: 4,
  },
  {
    file: "packages/core/src/routerFSM.ts",
    form: "WORD tree-artifacts",
    count: 4,
  },
  {
    file: "packages/core/src/utils/ingest.ts",
    form: "N code-artifacts",
    count: 1,
  },
  {
    file: "packages/core/src/utils/ingest.ts",
    form: "N/M",
    count: 2,
  },
  {
    file: "packages/rsc-server-plugin/src/actionFactory.ts",
    form: "N code-artifacts",
    count: 1,
  },
  {
    file: "packages/sources/src/createRouteEnterGate.ts",
    form: "N code-artifacts",
    count: 1,
  },
  {
    file: "packages/sources/src/guardLeaveListener.ts",
    form: "N code-artifacts",
    count: 1,
  },
  {
    file: "packages/validation-plugin/src/validators/state.ts",
    form: "N code-artifacts",
    count: 1,
  },
  {
    file: "packages/validation-plugin/src/validators/state.ts",
    form: "N tests/files/sends",
    count: 1,
  },
  {
    file: "packages/vue/src/composables/useRoute.ts",
    form: "N code-artifacts",
    count: 1,
  },
  {
    file: "shared/browser-env/defaults.ts",
    form: "N code-artifacts",
    count: 1,
  },
  {
    file: "shared/dom-utils/link-utils.ts",
    form: "all/only/exactly N",
    count: 1,
  },
  {
    file: "shared/dom-utils/scroll-spy.ts",
    form: "N code-artifacts",
    count: 1,
  },
  {
    file: "shared/ssr/deferWireFormat.ts",
    form: "N code-artifacts",
    count: 1,
  },
];

describe("comments in src describe the present (CLAUDE.md: No historiography)", () => {
  it("carries exactly the known historiography sites, no more and no fewer", () => {
    expect(scan(scannedFiles())).toStrictEqual(BASELINE);
  });

  it("looks everywhere the rule reaches — every package's src, and shared", () => {
    // ⚑ The table above cannot pin its own REACH, and that is the one vacuum a
    // `toStrictEqual` backlog cannot close: a narrower scan set produces fewer
    // rows only where a row exists, so a half with no backlog entry can be
    // deleted outright and the table stays green. `shared/` had no entry, and
    // dropping its term passed all five cells.
    const files = scannedFiles();
    const sharedRoot = path.resolve(REPO_ROOT, "shared");

    const packagesWithSource = readdirSync(PACKAGES_DIR, {
      withFileTypes: true,
    })
      .filter(
        (entry) =>
          entry.isDirectory() &&
          existsSync(path.join(PACKAGES_DIR, entry.name, "src")),
      )
      .map((entry) => entry.name)
      .toSorted((a, b) => a.localeCompare(b));

    const covered = [
      ...new Set(
        files
          .filter((file) => file.startsWith(`${PACKAGES_DIR}${path.sep}`))
          .map((file) => path.relative(PACKAGES_DIR, file).split(path.sep)[0]),
      ),
    ].toSorted((a, b) => a.localeCompare(b));

    expect(covered).toStrictEqual(packagesWithSource);
    expect(files.some((file) => file.startsWith(sharedRoot))).toBe(true);

    // Every extension the rule's DIRECTORY scope sweeps in. A glob that stops
    // at `.ts` skips 73 `.tsx` and 11 `.svelte` files without a word.
    for (const extension of [".ts", ".tsx", ".svelte"]) {
      expect(files.some((file) => file.endsWith(extension))).toBe(true);
    }
  });

  it("counts a phrase a REFLOW wrapped across lines", () => {
    // the shape that defeated the first cut of this guard
    const wrapped = "/**\n * a slot that used to\n * be a constant\n */";

    expect([...normalize(wrapped).matchAll(/\bused to be\b/gi)]).toHaveLength(
      1,
    );

    // …and the same phrase on one line still counts exactly once
    const flat = "// a slot that used to be a constant";

    expect([...normalize(flat).matchAll(/\bused to be\b/gi)]).toHaveLength(1);

    // CONTROL — normalization must not INVENT a match across unrelated text
    const apart = "// it is used to\n// build the cache";

    expect([...normalize(apart).matchAll(/\bused to be\b/gi)]).toHaveLength(0);

    // CONTROL — the instrumental sense is excluded by the preceding "be"
    const instrumental = normalize("// the map is used to key the cache");

    expect([...instrumental.matchAll(BANNED[0].re)]).toHaveLength(0);

    // …while a bare historical use, with any verb, counts
    expect([
      ...normalize("// it used to carry the flag").matchAll(BANNED[0].re),
    ]).toHaveLength(1);

    // CONTROL — nor bridge two SEPARATE comments, which the join must prevent
    const bridged = ["// a sentence ending in used to", "// be careful here"]
      .map((comment) => normalize(comment))
      .join("\n");

    expect([...bridged.matchAll(/\bused to be\b/gi)]).toHaveLength(0);
  });

  it("sees a comment BEHIND a template substitution, and behind a regex", () => {
    // ⚡ The historical form of the bug this extractor exists for. A bare
    // scanner loop has no parser to tell it when `}` resumes a template or when
    // `/` opens a regex, so it desynchronises at the first one and every later
    // comment in the file becomes invisible — to EVERY banned form, not only to
    // whichever was added last.
    const afterTemplate = [
      "const greet = (n: string) => `hi ${n}!`;",
      "// it used to be a constant",
    ].join("\n");

    expect(commentsOf(afterTemplate)).toStrictEqual([
      "// it used to be a constant",
    ]);

    const afterRegex = [
      String.raw`const re = /^[a-z]+:\/\//;`,
      "// an earlier revision said otherwise",
    ].join("\n");

    expect(commentsOf(afterRegex)).toStrictEqual([
      "// an earlier revision said otherwise",
    ]);

    // CONTROL — the correct spellings still produce exactly one comment each,
    // so the cell fails on a blind extractor rather than on any extractor.
    expect(commentsOf("// plain")).toStrictEqual(["// plain"]);
  });

  it("counts a TRAILING comment on a code line", () => {
    // Leading trivia alone loses these, and they are ordinary: measured at 18
    // files on this tree before the trailing half was added.
    expect(commentsOf("const a = 1; // it used to be 2")).toStrictEqual([
      "// it used to be 2",
    ]);
  });

  it("CONTROL — the scanner sees comments, and only comments", () => {
    // a banned phrase in a STRING must not count — nor a `//` inside a REGEX,
    // which a bare scanner loop reported as the comment `"//;"`.
    expect(commentsOf('const s = "it used to be here";')).toStrictEqual([]);
    expect(commentsOf(String.raw`const re = /^a[/]b\/\//;`)).toStrictEqual([]);
    // …and one in a comment must
    expect(commentsOf("// it used to be here")).toStrictEqual([
      "// it used to be here",
    ]);
    expect(commentsOf("/* an earlier revision */")).toStrictEqual([
      "/* an earlier revision */",
    ]);
  });

  it("CONTROL — the scan FINDS a planted phrase, in each kind of file", () => {
    // ⚑ **The table asserts an EMPTY list, and emptiness is satisfied by
    // finding nothing for ANY reason.** Measured on this file: `scan` returning
    // `[]` outright, `matchText` returning `""`, and `BANNED` cut to a single
    // form all pass every other cell here. This cell is the replacement for the
    // backlog, which was the positive control by accident until it was emptied,
    // and it is the only thing proving every form in `BANNED` is applied at all
    // — so a form added there needs a plant here.
    //
    // ⚠ `d.ts` is the negative arm: the same phrase inside a STRING must NOT
    // produce a row, which is what separates "reads comments" from "reads the
    // file". It does not apply to `.svelte`, whose whole text is matched.
    const directory = mkdtempSync(path.join(tmpdir(), "historiography-"));

    try {
      const files = {
        ts: path.join(directory, "a.ts"),
        tsx: path.join(directory, "b.tsx"),
        svelte: path.join(directory, "c.svelte"),
        string: path.join(directory, "d.ts"),
        pastTense: path.join(directory, "e.ts"),
        narration: path.join(directory, "f.ts"),
      };

      writeFileSync(
        files.ts,
        "// it used to carry the flag, and nothing read it until #1234\n// Before #1200 nobody set it\n// Pre-#1100 it threw\n// Since #1300 it is frozen\nexport const a = 1;\n",
      );
      writeFileSync(
        files.tsx,
        "// an earlier revision said one thing and both drafts said another\nexport const B = () => <p>x</p>;\n",
      );
      writeFileSync(
        files.svelte,
        '<script lang="ts">\n  // the prior version of this note stood here\n</script>\n<p>x</p>\n',
      );
      writeFileSync(files.string, 'export const s = "an earlier revision";\n');
      writeFileSync(
        files.pastTense,
        "// the first attempt misdescribed the guard\nexport const e = 1;\n",
      );
      writeFileSync(
        files.narration,
        "// the former guard was dead, measured before the fix, and the older wording said so\nexport const f = 1;\n",
      );

      const rows = scan([
        files.ts,
        files.tsx,
        files.svelte,
        files.string,
        files.pastTense,
        files.narration,
      ]).map((row) => ({
        file: path.basename(row.file),
        form: row.form,
        count: row.count,
      }));

      expect(rows).toStrictEqual([
        { file: "a.ts", form: "before #NNNN", count: 1 },
        { file: "a.ts", form: "pre-#NNNN", count: 1 },
        { file: "a.ts", form: "since #NNNN", count: 1 },
        { file: "a.ts", form: "until #NNNN", count: 1 },
        { file: "a.ts", form: "used to", count: 1 },
        { file: "b.tsx", form: "an earlier/previous/first revision", count: 1 },
        { file: "b.tsx", form: "N revisions", count: 1 },
        { file: "b.tsx", form: "this note said X", count: 1 },
        { file: "c.svelte", form: "a previous revision of this", count: 1 },
        {
          file: "c.svelte",
          form: "an earlier/previous/first revision",
          count: 1,
        },
        { file: "c.svelte", form: "that stood here", count: 1 },
        { file: "e.ts", form: "misdescribed / overstated", count: 1 },
        { file: "e.ts", form: "the Nth attempt", count: 1 },
        { file: "f.ts", form: "measured before X", count: 1 },
        { file: "f.ts", form: "the former X was", count: 1 },
        { file: "f.ts", form: "the older wording/phrasing/text", count: 1 },
      ]);
      // The rule stated at the top of this cell: a form in `BANNED` without a
      // plant fails here instead of going unproven.
      expect(new Set(rows.map((row) => row.form))).toStrictEqual(
        new Set(BANNED.map((entry) => entry.form)),
      );
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });
});

describe("a docblock does not restate a count of the tree", () => {
  it("carries exactly the known tree-sized counts, no more and no fewer", () => {
    expect(scanBlocks(scannedFiles(), STALE_COUNTS)).toStrictEqual(
      COUNT_BASELINE,
    );
  });

  it("carries exactly the known measurements in the TEST tree", () => {
    expect(scanBlocks(testTreeFiles(), MEASUREMENT_FORMS)).toStrictEqual(
      MEASUREMENT_BASELINE,
    );
  });

  it("carries exactly the known past-tense narration in SRC, no more and no fewer", () => {
    // ⚠ A red here is "re-read the sentence you added", not "you committed a
    // defect" — the forms count, they do not classify. Rewrite it in the
    // present if it narrates a change; add the row if it does not.
    expect(scanBlocks(scannedFiles(), NARRATION_FORMS)).toStrictEqual(
      NARRATION_BASELINE,
    );
  });

  it("CONTROL — the owner exemption, and the unit it needs", () => {
    const directory = mkdtempSync(path.join(tmpdir(), "owner-"));

    try {
      const files = {
        bare: path.join(directory, "bare.ts"),
        owned: path.join(directory, "owned.ts"),
        split: path.join(directory, "split.ts"),
        gone: path.join(directory, "gone.ts"),
      };

      writeFileSync(
        files.bare,
        "// four other call sites do the same\nexport const a = 1;\n",
      );
      writeFileSync(
        files.owned,
        "/** four other call sites — `chain-walk-authority.test.ts` owns the count. */\nexport const b = 2;\n",
      );
      // The unit under test: number and owner on DIFFERENT lines of one `//`
      // run. A per-comment unit sees two comments here and exempts neither.
      writeFileSync(
        files.split,
        "// four other call sites do the same\n// — `chain-walk-authority.test.ts` owns that count.\nexport const c = 3;\n",
      );
      writeFileSync(
        files.gone,
        "// four other call sites — `no-such-authority.test.ts` owns the count.\nexport const d = 4;\n",
      );

      const rows = scanBlocks(Object.values(files), STALE_COUNTS).map((row) =>
        path.basename(row.file),
      );

      // `bare` has no owner and `gone` names one that is not in the tree, so
      // both keep their count; `owned` and `split` hand theirs to a test that
      // exists. `split` is the unit cell — a per-comment unit reads its two
      // lines as two comments and exempts neither.
      expect(rows).toStrictEqual(["bare.ts", "gone.ts"]);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it("counts what rots and leaves what does not", () => {
    const hits = (text: string, form: string): number => {
      const re = STALE_COUNTS.find((f) => f.form === form)?.re;

      return re === undefined ? -1 : [...normalize(text).matchAll(re)].length;
    };

    // ⚑ Both polarities, and the negative half is what keeps the table usable.
    expect({
      "a suite count": hits(
        "// GREEN — 4761 tests, zero failures",
        "N tests/files/sends",
      ),
      "a census total": hits(
        "// all 230 DISPOSE traversals came from IDLE",
        "all/only/exactly N",
      ),
      "a ratio": hits("// traversed 15 of 20 edges", "N of M"),
      // an issue reference is not a count
      "an issue ref": hits(
        "// unreachable after #605, measured",
        "N tests/files/sends",
      ),
      // nor is a section number, nor a language edition
      "a section ref": hits("// RFC-10a §7.2 owns the wording", "N of M"),
      "a language edition": hits(
        "// Error.cause requires ES2022+",
        "all/only/exactly N",
      ),
      // a percentage measures the CODE, and stays out of this table by design
      "a percentage": hits(
        "// two orders under the 10 % gate",
        "N tests/files/sends",
      ),
    }).toStrictEqual({
      "a suite count": 1,
      "a census total": 1,
      "a ratio": 1,
      "an issue ref": 0,
      "a section ref": 0,
      "a language edition": 0,
      "a percentage": 0,
    });
  });
});
