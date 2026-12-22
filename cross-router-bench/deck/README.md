# Cross-router infographic deck

Rendered performance infographic comparing `@real-router/*` against the per-framework
competitor routers, built from the benchmark `results/`. Two editions from ONE source: the
interactive web deck (`deck.html`) and a paginated print/PDF edition (`print.html` →
`cross-router-report.pdf`). This directory tracks only the **source**; every generated output
lands in the gitignored **`out/`** subfolder (locally an untracked report; CI uploads it to
the Pages/artifact snapshot, never committing anything).

## Files

| File | Role |
| --- | --- |
| `deck-config.js` | **Tracked source you edit** — `GROUPS` / `SCEN` / `HOW` / `CO` / `FIELD` / `COHORTS` + `__DATA__` / `__GRID__` / `__SWEEP__` / `__META__` / `__VERSIONS__` placeholders: chart layout, scenario descriptions, how real-router works per scenario, router version seeds. |
| `deck-render.js` | **Tracked source** — the shared render (chart / board / cards / stamp) + the words written from the data (`verdictText` / `summaryText` / `readoutHTML`), inlined at each shell's `//__RENDER__` marker. **Edit render logic here**, not per-shell. |
| `deck-shell.html` | **Tracked source** — interactive web deck shell (hero + PDF button, board, cohorts, isolate/tooltip wiring). |
| `print-shell.html` | **Tracked source** — print/PDF edition shell (A4-landscape, paginated cover → summary → cohort-per-page, static). |
| `deck-extract.mjs` | Reads `../results/` (browser bench) + `../matcher-bench/results.json` (isolated matcher) → writes `out/deck-data.json`. |
| `build-deck.mjs` | Splices the config block + inlines `deck-render.js` into BOTH shells → writes `out/deck.html` + `out/print.html`. |
| `render-pdf.mjs` | Playwright renders `out/print.html` → `out/cross-router-report.pdf` (vector). |
| `sync-run-data.mjs` | Pull a snapshot into the local pipeline, then rebuild: the one behind the live board (`--published`) or a CI run's `bench-results` artifact (a run id, via `gh`). No local bench needed. |
| `published-snapshot.mjs` | Reads and checks the data files the live site keeps beside the page. |
| `out/` | **Gitignored, generated** — `deck-data.json` (numbers) + `deck.html` (interactive) + `print.html` (print edition) + `cross-router-report.pdf`. Don't hand-edit; edit the source and rebuild. `results/` is gitignored too, so there's no committed snapshot — regenerate from a run. |

## Rebuild

```bash
node --expose-gc ../matcher-bench/run.mjs   # FIRST if packages/ changed since its last run —
                                            # the wide/deep cards read it, and deck-extract
                                            # warns on an epoch mismatch (audit 07-18 K12/G1o;
                                            # bench-cross-router.sh runs it automatically)
node deck-extract.mjs   # after a fresh bench run: ../results + ../matcher-bench → out/deck-data.json
node build-deck.mjs     # config + deck-render.js → out/deck.html + out/print.html
node render-pdf.mjs     # out/print.html → out/cross-router-report.pdf  (needs Playwright)
```

### From a published snapshot — no local bench (recommended)

`results/` and `matcher-bench/results.json` are gitignored, so a fresh checkout has no data to
build a deck from — and the local matrix is a ~6 h job. Instead, pull a snapshot straight into the
pipeline:

```bash
node sync-run-data.mjs --published [--pdf]        # the snapshot behind the live board
node sync-run-data.mjs <run-id-or-url> [--pdf]    # a CI run's artifact (needs `gh auth login`)
```

The live site keeps its data beside the page, so `--published` needs no login and does not expire;
it refreshes `out/deck-data.json` and `../matcher-bench/results.json`. A run's artifact also holds
`results/`, and GitHub deletes it after 30 days. Find run ids with
`gh run list -R greydragon888/real-router -w "Cross Routers Benchmarks"`.

Either way the current `deck-data.json` is first backed up to `out/deck-data.prev.json`, and
`deck.html` + `print.html` are rebuilt from the **tracked source**: the local deck gets the
snapshot's numbers and whatever edits are on disk. After `--published` do not run
`deck-extract.mjs`: it reads `results/`, which that snapshot does not carry.

### Publishing an edit

A push to `master` that touches this directory starts `.github/workflows/cross-router-board.yml`:
it rebuilds the page and the PDF from the snapshot already published and deploys them. No bench
run is needed, and the numbers stay as they are.

## Texts

Three kinds of text, and one rule for each:

- **How real-router compares** — who leads, by how much, what a curve does — is written by
  `deck-render.js` from the `DATA` / `GRID` / `SWEEP` the cards draw. Nobody writes it by hand.
- **How real-router works** is written by hand in `HOW`, the box labelled _How_. It compares
  nothing. Check the claim against the code before writing it: no gate reads the code for it.
- **A rival** is named by hand only in a sentence that links to its evidence, an issue of its own
  for example. Rivals ship releases, and nothing asks anybody to re-read a sentence about them.

`../tests/deck-texts.test.mjs` holds all three (`pnpm lint:cross-router` at the root runs it). It
knows a comparison by a list of words, so a new way to compare in prose passes it.
