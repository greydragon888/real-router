// deck-texts.test.mjs — no text of the published board says what its data does
// not.
//
// Run:  node --test cross-router-bench/tests/deck-texts.test.mjs
//
// The board states three kinds of things in words. How real-router compares
// with a rival, by how much, and what a sweep does are written by
// `deck-render.js` from the snapshot the cards draw; the cells below hold those
// words to the verdicts of the board, over snapshots whose verdicts are drawn
// at random. How real-router works is written by hand in `deck-config.js`. A
// hand-written text names a rival only in a sentence that links to its
// evidence, and compares nothing: nobody re-reads it when a snapshot turns or a
// rival ships a release.
//
// The comparing words are a list, so a new way to compare in prose passes it.
// The names are not: they come from the field of routers under test.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import vm from "node:vm";

const DECK = path.join(path.dirname(fileURLToPath(import.meta.url)), "../deck");
const read = (file) => readFileSync(path.join(DECK, file), "utf8");

const ENGINES = {
  react: ["real-router", "react-router", "tanstack"],
  vue: ["real-router", "vue-router", "tanstack"],
  solid: ["real-router", "solid-router", "tanstack"],
  svelte: ["real-router", "sv-router", "mateo-router"],
  angular: ["real-router", "angular-router"],
};
const COHORTS = Object.keys(ENGINES);

/** The config and the render as `build-deck.mjs` splices them, over a snapshot. */
function load(snapshot) {
  const config = ["META", "SWEEP", "GRID", "DATA", "VERSIONS"].reduce(
    (text, key) => text.replace(`__${key}__`, `IN.${key}`),
    read("deck-config.js"),
  );
  const context = vm.createContext({
    IN: { META: null, VERSIONS: {}, ...snapshot },
  });

  vm.runInContext(
    `${config}\n${read("deck-render.js")}\nthis.api = { ` +
      "SCEN, HOW, GROUPS, FIELD, SER, PN_S, how, verdictText, summaryText, " +
      "readoutHTML, dcell, nameOf, fmtX, mk, fieldHTML };",
    context,
  );

  return context.api;
}

/** A small deterministic generator: a failing snapshot replays by its seed. */
function random(seed) {
  let state = seed;

  return () => {
    state = (state * 1_664_525 + 1_013_904_223) % 4_294_967_296;

    return state / 4_294_967_296;
  };
}

const MARGIN = 1.12;

/**
 * A snapshot in the shape `deck-extract.mjs` writes. `quotient(co, sc, engine,
 * i)` is a rival's value over real-router's; the verdict follows the board's
 * rule for the fastest rival, and `noisy` turns a verdict into a tie, as noise
 * does.
 */
function snapshot(quotient, noisy = () => false) {
  const { SCEN } = load({ DATA: {}, GRID: {}, SWEEP: {} });
  const out = { DATA: {}, GRID: {}, SWEEP: {} };

  for (const co of COHORTS) {
    for (const kind of Object.values(out)) kind[co] = {};

    for (const [sc, { kind, p }] of Object.entries(SCEN)) {
      const points = kind === "sweep" ? p.length : 1;
      const rows = ENGINES[co].map((engine) => [
        engine,
        Array.from({ length: points }, (_, i) =>
          engine === "real-router"
            ? 100
            : Math.round(100_000 * quotient(co, sc, engine, i)) / 1000,
        ),
      ]);
      const cells = Array.from({ length: points }, (_, i) => {
        const best = Math.min(...rows.slice(1).map(([, v]) => v[i]));
        const q = best / 100;

        if (noisy(co, sc, i)) return ["y", 1];
        if (q >= MARGIN) return ["g", Math.round(q * 100) / 100];
        if (q <= 0.88) return ["r", Math.round(100 / q) / 100];

        return ["y", 1];
      });
      const [cls, ratio] = cells.at(-1);

      out.GRID[co][sc] = [ratio, cls];
      if (kind === "sweep") {
        out.DATA[co][sc] = rows;
        out.SWEEP[co][sc] = cells;
      } else {
        out.DATA[co][sc] = rows.map(([engine, [v]]) => [engine, v]);
      }
    }
  }

  return out;
}

const everyCell = (api) =>
  COHORTS.flatMap((co) => Object.keys(api.SCEN).map((sc) => [co, sc]));

// ---- the hand-written texts ------------------------------------------------

/** Words that compare, or say what a curve does. */
const COMPARES =
  /\b(?:more|most|less|least|fewer|faster|fastest|slower|slowest|lighter|lightest|heavier|heaviest|lean(?:er|est)?|cheap(?:er|est)?|smaller|larger|bigger|better|best|worse|worst|ahead|behind|leads?|leading|trails?|trailing|beats?|wins?|ced(?:es|ing)|wash|on par|level with|neck|premium|several times|order of magnitude|flat(?:ter)?|constant|climb\w*|explod\w*|steep\w*|blows? up|rivals?|competitors?|other routers|the field)\b|\d×/iu;

function handWritten() {
  const api = load({ DATA: {}, GRID: {}, SWEEP: {} });
  const texts = [];

  for (const [sc, byCohort] of Object.entries(api.HOW)) {
    for (const [co, text] of Object.entries(byCohort)) {
      texts.push([`HOW ${sc}.${co}`, text]);
    }
  }
  for (const [sc, { t, c, what }] of Object.entries(api.SCEN)) {
    texts.push([`SCEN ${sc}`, `${t}. ${c}. ${what}`]);
  }
  for (const [group, rows] of api.GROUPS) {
    for (const [sc, title, sub] of rows) {
      texts.push([`GROUPS ${sc}`, `${group}. ${title}. ${sub}`]);
    }
  }
  for (const shell of ["deck-shell.html", "print-shell.html"]) {
    const html = read(shell);
    const hero = /<section class=["']hero["']>[\s\S]*?<\/section>/u.exec(html);
    const lede = /<p class=["']lede["']>.*?<\/p>/u.exec(html);

    assert.ok(hero ?? lede, `${shell}: no hero and no lede`);
    texts.push([shell, (hero ?? lede)[0]]);
  }

  return { api, texts };
}

const strip = (html) => html.replaceAll(/<[^>]*>/gu, " ");

/** Sentences, each with its markup: a link counts for its own sentence. */
const sentences = (text) => text.split(/(?<=[.;?!])\s+/u);

function rivalNames({ FIELD, SER, nameOf }) {
  const names = new Set(["TanStack", "mateo"]);

  for (const [, routers] of FIELD) {
    for (const [name] of routers) {
      if (!name.startsWith("@real-router/")) names.add(name);
    }
  }
  for (const engine of Object.keys(SER)) {
    if (engine !== "real-router") names.add(engine).add(nameOf(engine));
  }

  return [...names];
}

const unlinkedNames = (text, names) =>
  sentences(text)
    .filter((sentence) => !/<a href=['"]https:/u.test(sentence))
    .flatMap((sentence) =>
      names.filter((name) => strip(sentence).includes(name)),
    );

test("a hand-written text names a rival only beside a link to its evidence", () => {
  const { api, texts } = handWritten();
  const names = rivalNames(api);

  assert.ok(names.length >= 12, `few names: ${names.join(", ")}`);
  assert.deepEqual(
    texts
      .map(([where, text]) => [where, unlinkedNames(text, names)])
      .filter(([, found]) => found.length > 0),
    [],
  );
});

test("a hand-written text compares nothing", () => {
  const { texts } = handWritten();

  assert.ok(texts.length > 30, `few texts: ${texts.length}`);
  assert.deepEqual(
    texts
      .map(([where, text]) => [where, COMPARES.exec(strip(text))?.[0]])
      .filter(([, found]) => found !== undefined),
    [],
  );
});

test("control: the two rules catch what the board used to print", () => {
  const names = rivalNames(load({ DATA: {}, GRID: {}, SWEEP: {} }));

  for (const text of [
    "real-router allocates the least of the three — vue-router is close.",
    "TanStack parses each lazily and explodes.",
    "real-router leads from depth 2.",
    "Once booted, it cedes one-time boot CPU, a gap that dissolves: 2× there.",
  ]) {
    assert.ok(
      unlinkedNames(text, names).length > 0 || COMPARES.test(text),
      text,
    );
  }

  const linked =
    "react-router re-scans (<a href='https://example.test'>issue</a>).";

  assert.deepEqual(unlinkedNames(linked, names), []);
  assert.deepEqual(unlinkedNames(`${linked} vue-router does not.`, names), [
    "vue-router",
  ]);
});

// ---- the words written from the data ---------------------------------------

/** What a verdict sentence says of one rival: g, y, r and the multiplier. */
function said(sentence, name) {
  const escaped = name.replaceAll(/[.*+?^${}()|[\]\\]/gu, String.raw`\$&`);
  const found = new RegExp(
    `${escaped}(?![\\w-])(?: \\(([\\d.]+×)\\))?`,
    "u",
  ).exec(sentence);

  if (!found) return null;

  const before = sentence.slice(0, found.index);
  const last = (re) => [...before.matchAll(re)].at(-1)?.index ?? -1;
  const at = {
    g: last(/faster than|less(?: memory| CPU)? than/gu),
    y: last(/level with/gu),
    r: last(/slower than|more(?: memory| CPU)? than/gu),
  };
  const cls = Object.keys(at).reduce((a, b) => (at[b] > at[a] ? b : a));

  return { cls, x: found[1] };
}

test("a card's words carry the verdict and the multiplier of its cell", () => {
  const seen = { g: 0, y: 0, r: 0, clamped: 0 };

  for (let seed = 1; seed <= 40; seed++) {
    const next = random(seed);
    const snap = snapshot(
      () => 0.3 * 12 ** next(),
      () => next() < 0.15,
    );
    const api = load(snap);

    for (const [co, sc] of everyCell(api)) {
      const text = api.verdictText(co, sc);
      const [first] = text.split(/(?<=[a-z)])\. /u);
      const [ratio, cls] = snap.GRID[co][sc];
      const at = (v) => (Array.isArray(v) ? v.at(-1) : v);
      const rivals = snap.DATA[co][sc].slice(1).map(([e, v]) => [e, at(v)]);
      const fastest = Math.min(...rivals.map(([, v]) => v));
      const where = `seed ${seed} ${co}/${sc}: ${first}`;

      for (const [engine, value] of rivals) {
        const words = said(first, api.nameOf(engine));

        assert.ok(words, `${where} — ${engine} is not named`);

        if (value === fastest) {
          assert.equal(words.cls, cls, `${where} — ${engine}, cell ${cls}`);
          assert.equal(
            words.x,
            cls === "y" ? undefined : api.fmtX(ratio),
            `${where} — ${engine}`,
          );
          seen[cls]++;
        } else {
          const q = value / 100;
          const own = q >= MARGIN ? "g" : q <= 0.88 ? "r" : "y";
          // The fastest rival is level, so a slower one is not ahead.
          const clamped = own === "r" && cls !== "r";

          assert.equal(words.cls, clamped ? "y" : own, `${where} — ${engine}`);
          assert.equal(
            words.x,
            words.cls === "y" ? undefined : api.fmtX(Math.max(q, 1 / q)),
            `${where} — ${engine}`,
          );
          if (clamped) seen.clamped++;
        }
      }
    }
  }

  for (const [kind, count] of Object.entries(seen)) {
    assert.ok(count > 50, `${kind} was drawn ${count} times`);
  }
});

test("a sweep says at how many sizes it leads, ties and trails, and what each curve does", () => {
  // Per size, against the fastest rival: trail, trail, tie, lead, lead, lead, lead.
  const shape = [0.5, 0.5, 1, 2, 2, 4, 8];
  const snap = snapshot((co, sc, engine, i) => shape[i] ?? 8);
  const text = load(snap).verdictText("react", "active-links");

  assert.match(text, /^At 256 links real-router is faster than /u);
  assert.match(
    text,
    /leads at 4, is level at 1 and trails at 2 of the 7 sizes\./u,
  );
  assert.match(
    text,
    /Cost at 256 links relative to 4: real-router 1×, react-router 16× and TanStack 16×\.$/u,
  );

  const uniform = (q) =>
    load(snapshot(() => q)).verdictText("react", "active-links");

  assert.match(uniform(2), /leads the fastest rival at every size measured/u);
  assert.match(uniform(1), /is level with the fastest rival at every size/u);
  assert.match(uniform(0.5), /trails the fastest rival at every size/u);
});

test("a rival without a curve is named as absent, and a cell without data says so", () => {
  const snap = snapshot(() => 2);

  snap.DATA.svelte["nested-switch"][2][1].fill(null);

  const absent = load(snap).verdictText("svelte", "nested-switch");

  assert.match(absent, /mateo-router is not on this chart\.$/u);
  assert.equal(absent.split("mateo-router").length, 2, absent);

  snap.DATA.vue["param-nav"][0][1] = null;
  delete snap.GRID.vue["param-nav"];

  assert.equal(
    load(snap).verdictText("vue", "param-nav"),
    "Not measured in this snapshot.",
  );
});

test("a summary names every scenario it does not lead", () => {
  for (let seed = 1; seed <= 40; seed++) {
    const next = random(seed);
    const snap = snapshot(() => 0.3 * 12 ** next());
    const api = load(snap);

    for (const co of COHORTS) {
      const text = api.summaryText(co);
      const cells = Object.entries(snap.GRID[co]);
      const of = (cls) => cells.filter(([, cell]) => cell[1] === cls);
      const title = (sc) => api.SCEN[sc].t.toLowerCase();
      const [, level = ""] =
        /is level in (.*?)(?: and trails in |\.$)/u.exec(text) ?? [];
      const [, trail = ""] = /trails in (.*)\.$/u.exec(text) ?? [];

      assert.equal(
        Number(/leads in (\d+) of 13/u.exec(text)?.[1] ?? 0),
        of("g").length,
        text,
      );
      for (const [sc] of of("y")) {
        assert.ok(level.toLowerCase().includes(title(sc)), `${sc}: ${text}`);
      }
      for (const [sc, [ratio]] of of("r")) {
        assert.ok(
          trail.toLowerCase().includes(`${title(sc)} (${api.fmtX(ratio)})`),
          `${sc}: ${text}`,
        );
      }
    }
  }
});

test("the hero says what the per-navigation cells and the matching curves say", () => {
  const flat = (_co, sc) => (sc === "wide-config" ? 2 : 3);
  const all = strip(load(snapshot(flat)).readoutHTML());

  assert.match(all, /up to 3×/u);
  assert.match(all, /ahead or level on every click in all 5 ecosystems/u);
  assert.match(all, /flat/u);
  assert.match(all, /0 of 9 rival curves climb/u);

  const one = snapshot((co, sc, engine, i) => {
    if (co === "vue" && sc === "param-nav") return 0.5;
    if (sc === "wide-config") return engine === "tanstack" ? 2 : 2 * 4 ** i;
    if (co === "solid" && sc === "nested-switch") return 7;
    if (co === "react" && sc === "back-forward") return 1;

    return 3;
  });
  const some = strip(load(one).readoutHTML());

  assert.match(some, /up to 7×/u);
  assert.match(some, /sibling switch in Solid/u);
  assert.match(some, /ahead or level in 24 of 25 per-navigation cells/u);
  assert.doesNotMatch(some, /every click/u);
  assert.match(some, /6 of 9 rival curves climb/u);

  // real-router's own curve climbs in one ecosystem.
  one.DATA.react["wide-config"][0][1] = [100, 110, 150, 300];
  const climbs = strip(load(one).readoutHTML());

  assert.doesNotMatch(climbs, /flat/u);
  assert.match(climbs, /3×/u);

  // No lead anywhere.
  const none = strip(load(snapshot(() => 0.5)).readoutHTML());

  assert.doesNotMatch(none, /faster|up to/u);
  assert.match(none, /ahead or level in 0 of 25 per-navigation cells/u);
});

test("a card of the routers under test leads to the section of its cohort", () => {
  const { fieldHTML } = load({ DATA: {}, GRID: {}, SWEEP: {} });
  const links = [...fieldHTML(true).matchAll(/href='#cohort-([^']*)'/gu)];

  assert.deepEqual(
    links.map(([, key]) => key),
    COHORTS,
  );
});

test("the board prints a ratio as the texts do", () => {
  const { dcell, fmtX } = load(snapshot(() => 2));

  for (const ratio of [1.35, 1.45, 2.35, 3.55, 9.96, 20.04]) {
    assert.ok(dcell("g", ratio, 100).includes(`▲${fmtX(ratio)}<`), `${ratio}`);
    assert.ok(dcell("r", ratio, 100).includes(`▽${fmtX(ratio)}<`), `${ratio}`);
  }
});

test("both editions print the generated words, and neither holds a claim of its own", () => {
  for (const shell of ["deck-shell.html", "print-shell.html"]) {
    const html = read(shell);

    assert.match(html, /summaryText\(co\)/u, `${shell}: no summary`);
    assert.match(html, /textHTML\(s\)/u, `${shell}: a sweep card without text`);
  }
  assert.match(read("deck-shell.html"), /readoutHTML\(\)/u);
});
