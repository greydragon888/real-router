# cross-router-bench

> Cross-router performance benchmarks (real browser, Playwright + CDP): the published `@real-router/*` releases vs per-framework competitors. The CodSpeed suites, which measure this checkout's code, are in [benchmarks/CLAUDE.md](../benchmarks/CLAUDE.md).

## Structure

```
cross-router-bench/                # REAL browser (Playwright + CDP): ALL competitors, per-cohort (no cross-framework rank)
├── package.json · pnpm-workspace.yaml · pnpm-lock.yaml  # a pnpm workspace of its own: `@real-router/*` declared `*` and installed from npm, like every competitor
├── eslint.config.mjs · prettier.config.mjs · tests/lint-config.test.mjs  # its own lint (see Utilities)
├── apps/<framework>/<engine>/ # per-cohort shells (engine-agnostic, only routing differs): base + {wide,deep,nested,links,searchparams,tableheap,linkbuild} variants + feature demos {data,search,guard}
│   #  react cohort: real-router · react-router (v8 Data mode) · tanstack — wouter EXCLUDED (minimalist, different class) · _baseline = bare React floor · real-router-full = REFERENCE variant (base app + production plugin stack: browser+persistent-params+search-schema+ssr-data): SELF-calibration only, BY DESIGN — Δ(full−bare) = per-nav cost of enabled capabilities, the coefficient for translating bare-matrix numbers into production expectations. Compares only vs rr itself because a fair full-vs-full is semantically impossible (react-router has no detachable persistent-params/validated-search analog; TanStack search validation is baked-in/non-removable — its bare cell already pays it), so the matrix stays bare-vs-bare. Also the FIRST perf cell where persistent-params/search-schema/ssr-data per-nav code executes at all (regression cell after plugin edits). react-only (stack is core-level, framework-agnostic). NOT in run-all rosters; run manually: run.mjs {nav-latency,param-nav} real-router-full react 50. See IMPLEMENTATION_NOTES «real-router-full reference bench variant»
│   #  no preact cohort — no full-router competitor (preact-iso = minimalist/recommended, preact-router = deprecated), so no honest competitive perf comparison; the @real-router/preact adapter ships and is tested
│   #  vue cohort: real-router · vue-router@5 (Vue 3 official) · @tanstack/vue-router — three FULL routers, like-for-like; Vue JSX apps (@vitejs/plugin-vue-jsx, all dedupe ['vue']) · _baseline = bare Vue floor
│   #  solid cohort: real-router · @solidjs/router (official) · @tanstack/solid-router — three FULL routers, like-for-like; Solid JSX apps (vite-plugin-solid, dedupe ['solid-js']) · _baseline = bare Solid floor. rr deep-nesting O(depth) → #1094; @tanstack/solid-router deep N/A (errors on 60+ nesting; `KNOWN_NA`)
│   #  svelte cohort: real-router · sv-router (community Svelte-5 full router) · @mateothegreat/svelte5-router (engine dir `mateo-router`) — three FULL routers (NO @tanstack/svelte-router — npm 404; svelte-spa-router/svelte-routing minimalist-excluded like wouter; SvelteKit framework-bundled); Svelte 5 SFC apps (@sveltejs/vite-plugin-svelte, dedupe ['svelte']) · _baseline = bare Svelte. rr is the ONLY full-capability engine of the three (guard/search/data/scroll); rr deep → #1094 (directional — #1094 research: 60% Solid-bench-artifact)
│   #  angular cohort: real-router · @angular/router (Angular's OFFICIAL router — standalone lib configured via provideRouter like vue-router, NOT framework-bundled; ONLY serious Angular router, no 3rd-party → 2-engine cohort by ecosystem reality); Angular 22 ZONELESS standalone-component apps (@analogjs/vite-plugin-angular AOT + @angular/build peer) · _baseline = bare Angular. Capability rr 4/4 vs angular-router 3/4 (only validated-search edge)
├── scenarios/*.mjs            # 12 engine-agnostic drivers: cold-start · nav-latency · param-nav · wide-config ·
│   #  deep-config · search-param-scaling · table-heap · nav-churn · active-links · back-forward · link-build · nested-switch  (sweeps emit per-size @N/@D keys)
├── harness/                   # cdp.mjs (CDPSession: Performance.getMetrics + HeapProfiler) · stats.mjs (median/p95/RME) · measure.mjs · scenario-run.mjs (the ONE build→serve→interleave→write implementation, #1746) · rme-gate.mjs · sanity-remeasure.mjs (#1261 mid-run load guard) · verify-features.mjs
├── run.mjs · run-all.mjs · run-scenario.mjs · run-subset.mjs  # one cell / full matrix (ORCHESTRATOR: forks a process per scenario, #1746) / that per-scenario WORKER / a named subset → results/<fw>/<scenario>/<engine>.json; VARIANT map routes big-table scenarios to <engine>/<variant>/
├── results/ (gitignored)      # source the infographic deck is rebuilt from
├── react-router-bug/          # isolated pure-Node repro for react-router#15249 (see README.md)
├── SCENARIO-LAG-ANALYSIS.md   # cross-cohort ROOT-CAUSE ledger: WHY rr lags per scenario (A/B-proven / code-traced / inferred), cause-class + verdict (STRUCTURAL / FEATURE-COST / WINNABLE / FIXED). Record every new perf investigation here, not only in memory
├── bench-cross-router.sh          # Cross-router unattended full-run orchestrator (sudo): machine-readiness → update @real-router/* to the latest npm release → matcher-bench → per-cohort matrix → rme-gate → sub-ms sanity re-measure (#1261), load recheck between cohorts. Workload runs as $SUDO_USER (Playwright/Chromium can't run as root)
└── tsconfig.json (react-jsx; excludes apps/vue + apps/solid) · apps/vue/tsconfig.json (jsxImportSource vue) · apps/solid/tsconfig.json (jsxImportSource solid-js) — none extends the root tsconfig · apps/svelte: NO tsconfig (SFC) · apps/angular/<engine>/{tsconfig,tsconfig.app}.json (per-app; Angular AOT via analog, strictTemplates type-checks at build) · .gitignore
   #  type-check (ungated, manual/IDE): the commands live under "Utilities" below — one home, not two (#2159). Angular and svelte `.ts` ride in `tsconfig.json`; only vue + solid are carved out to their own configs. Their TEMPLATES are what the build checks instead (analog strictTemplates / the svelte plugin), which is a different question from their `.ts`. NB: IDE tsserver mis-applies react-jsx to solid files (flood of false "React.JSX / --jsx" errors) — the `tsc -p apps/solid` run is AUTHORITATIVE (0 errors); angular shows FALSE "tslib / Cannot find ./pages" noise from a stale tsserver, not the AOT resolver
```

## Machine

- **Model:** Mac15,7 (MacBook Pro)
- **Chip:** Apple M3 Pro
- **OS:** macOS 25B78

## Key Commands

### Cross-router (real browser, all competitors)

`node run.mjs <scenario> <engine> [framework=react] [runs=30]` — engine ∈ `real-router`|`tanstack`|`react-router` (react) · `real-router`|`vue-router`|`tanstack` (vue) · `real-router`|`solid-router`|`tanstack` (solid) · `real-router`|`sv-router`|`mateo-router` (svelte) · `real-router`|`angular-router` (angular); scenario ∈ `cold-start`|`nav-latency`|`param-nav`|`wide-config`|`deep-config`|`search-param-scaling`|`table-heap`|`link-build`|`nav-churn`|`active-links`|`back-forward`|`nested-switch` (12). Big-table scenarios resolve to `apps/<fw>/<engine>/<variant>/` via the `VARIANT` map (`wide-config`→`wide`, `deep-config`→`deep`, `search-param-scaling`→`searchparams`, `table-heap`→`tableheap`, `link-build`→`linkbuild`, `nested-switch`→`nested`, `active-links`→`links`), and `cold-start` reuses the `tableheap` app; the remaining scenarios use `apps/<fw>/<engine>/`. **`search-param-scaling`** = the realistic high-count param vector (query params `/sN?k1..kN`, sweep 1 → 256) with the leaf reading EVERY value (`readSearch` checksum → forces lazy routers to materialize). Path-param count is not swept: 100 path segments is synthetic (real routes ≤4 path params), and a keys-only read lets lazy routers skip materialization; query params (marketplace filters/analytics/tracking) genuinely go 20-50+ and are the honest high-count vector. `_baseline` (bare React, no router) is a reference engine run for cold-start/nav-latency/link-build — the router's overhead over bare React. **Memory axis — `allocKBPerNav`:** the per-nav scenarios (`nav-latency`, `param-nav`, `search-param-scaling`, `back-forward`) each run an extra allocation-sampling pass (`sampleAllocationBytes` in `harness/cdp.mjs` → CDP `HeapProfiler.startSampling`/`stopSampling` **with `includeObjectsCollectedBy{Major,Minor}GC`** so GC-reclaimed transients are counted, ~256 B interval, sum of profile self-sizes ÷ navs) reporting **gross transient bytes allocated per nav = GC pressure** (garbage included, NOT live-at-stop — the include-flags are what make it gross; without them the profiler drops collected samples and the sum degrades to ≈ retained growth, silently floor-violating, see #1417) — the memory _counterpart_ to the `script`/`Blink` CPU rows, and DISTINCT from `table-heap`/`nav-churn`/`cold-start` (which force GC and measure _retained_ footprint, not churn — and `table-heap` reports the **isolated route-table** heap via a `@1→@256` self-floor delta: `jsHeapMB@256 − jsHeapMB@1`, so the framework shell AND engine floor cancel, leaving just the matcher's data structure; deck-extract charts it in KB as the "Route-table memory" card). `search-param-scaling`'s alloc pass toggles @256↔@1 (both leaves read all values; the deck's "GC per navigation" card shows this 50/50 toggle-mix **average**, not a pure @256 nav — audit 07-18 K8) — the eager-vs-lazy allocation contrast: eager immutable params reference URL-parsed strings (flat with count) while parse/validate/structural-share pipelines allocate O(count) garbage. ~60 navs/pass (search-param-scaling: **20** — at 60 its rAF-paced toggle made the pass ~65% of scenario runtime, and the cut measured Δ≤0.8% on all vue engines, inside CI) → ~28-1000 samples depending on engine; the warmup+K median stabilizes it (RME < 15%).

```bash
pnpm install                                                  # once, and after a lockfile change: the suite is a workspace of its own

# Full unattended refresh (default n=15 = quick refresh; REFERENCE results/ — the deck source — is n=50: use --runs 50) — sudo orchestrator:
#   machine-readiness gate (power/thermal/apps) → update @real-router/* to the latest release → per-cohort matrix
#   → rme-gate → sub-ms sanity re-measure (#1261), with thermal cooldown
#   + heavy-process recheck between cohorts. Chromium runs as you, not root.
sudo ./bench-cross-router.sh                                  # all 5 cohorts, n=15, update first
sudo ./bench-cross-router.sh --runs 50                        # REFERENCE-grade refresh — results/ is n=50; a lower-n rerun refuses to overwrite it (BENCH_ALLOW_N_DOWNGRADE=1 to force; audit 07-18 G2o)
sudo ./bench-cross-router.sh --smoke                          # n=1 dry matrix first (fail-fast), then the full run
sudo ./bench-cross-router.sh --runs 30 solid                  # one cohort at n=30
sudo ./bench-cross-router.sh --no-update angular              # keep the installed @real-router/* release

node run.mjs nav-latency real-router react 30     # one (scenario × engine)
node run-all.mjs 15                              # FULL matrix — all cohorts (react+vue+solid+svelte+angular, per-cohort engines) → results/
node run-all.mjs 15 angular                      # one cohort (react|vue|solid|svelte|angular) with its own engine roster
node harness/verify-features.mjs                 # functional capability demos → results/features.json
node harness/rme-gate.mjs [stable=15] [noisy=40] [cohort] # RME-gate: scans results/ and exits non-zero (1) if any metric's RME exceeds its family threshold — `stable` for reliable signals (total/script/heap/throughput), looser `noisy` for inherently-jittery blink/latency/fcp. Run AFTER run-all (exit 2 = no results). Env: RME_STABLE/RME_NOISY
node harness/sanity-remeasure.mjs <fw> [runs=12] [shift%=20] # Sub-ms sanity (#1261): re-measures nav-latency × real-router at small n WITHOUT writing results/, compares medians vs the recorded cell — catches MID-RUN load inflation neither the readiness gate (pre-run only) nor the RME gate (a uniformly-inflated cell is internally consistent — 07-05: +47% with RME green) can see. Exit 1 = |shift| > threshold, either direction (fresh ≪ recorded = matrix was loaded; fresh ≫ recorded = load NOW): sub-ms per-nav class suspect, stable classes unaffected · 2 = no recorded cell/app ("cannot judge"). Run per cohort by bench-cross-router.sh (env SANITY_RUNS=12 / SANITY_SHIFT=20; SANITY_RUNS=0 skips); alloc row printed as control (bytes ≠ duration — alloc flat + totalMs shifted = load, not code)
```

Capability matrix (`✓ⁱ` = verified in-harness via a functional demo app under `apps/react/<engine>/{data,search,guard}/`) shows feature gaps a perf table can't — among the full routers, `react-router` lacks first-class validated search. `wouter` is excluded from the roster (minimalist location-matcher, different class + no cross-framework analog). Per-cohort, never cross-framework.

**Per-cohort only — no cross-framework ranking** (a cross-framework number is mostly a framework comparison). CPU (`script`) + heap are the stable signals; latency is paint-noisy; `nav-churn.navsPerSec` is frame-capped (read CPU/nav + heap). Driven via the `playwright` package (programmatic Chromium + `CDPSession`), not `@playwright/test`. Results: `results/` (feeds the infographic deck); design: `cross-router-bench/.claude/cross-router-benchmarks-design.md`, a local file git does not track.

**Sweeps measure WARM steady state, not the cold first nav (#1453).** `measure.mjs` runs each sample in a fresh context, and every sweep `land()` is a full `page.goto` reload that resets V8 to interpreted code — so a single post-reload nav timed the _interpreter_, and the per-engine cold penalty (larger for heavier bundles) poisoned cross-engine `@N` absolutes (measured: solid real-router carried ~0.3 ms of extra interpreter cost over @solidjs/router that vanished when warmed). `wide-config`/`deep-config` warm the realm with `WARM_NAVS=12` in-document navs before the ONE measured nav — wide toggles `target↔pivot` via the persistent nav; deep round-trips `home↔D`, detecting the return home by the target _vanishing_ (`__navMetric.settleGone`, the mirror of `settle`, since deep's home has no positive universal marker). `search-param-scaling` reloads nothing per point — its count is client-navigable — so it measures every point in ONE page load, after `WARM_PASSES=5` sweeps of the whole count range. The matcher/parse/composition **curve** is source-independent and unchanged; only the cold-JIT floor is removed, so `@N` absolutes dropped (floor-dominated sizes ~85%: wide@1000 rr 0.66→0.10 ms script; composition-dominated deep@90 only ~11% — its cost is real render work). Validate with `harness/f3-warm-validate.mjs <engine> [fw] [variant] [target]` (same-session cold-vs-warm, no results/ write).

**Sweep HEADLINE is `navMsTask@N` + `navMsWall@N`, not `scriptMs@N` (#1451, closing F2 in the sweeps too).** `ScriptDuration` is V8-only and blind to async engines' microtask composition, so the old `scriptMs@N` / `totalMs@N = script+blink` printed a FALSE flat curve for @solidjs/router / vue-router / @tanstack (measured: solid-router deep@90 `scriptMs` **0.035** — near-flat artifact — vs `navMsTask` **0.838**, a **24× undercount**; on the honest task metric solid-router is even _heavier_ than rr at depth 90, the opposite of the scriptMs story the audit flagged as instrumental). The measured nav is now timed click→settle (`perf.now` = `navMsWall`, `ΔTaskDuration` = `navMsTask`, both microtask-inclusive); `scriptMs@N` stays a ⚠ diagnostic, `totalMs@N` is retired. `navMsTask@N` **leads** over `navMsWall@N` because the single-nav `perf.now` is ~100 µs clamp-quantized (the per-nav scenarios sum N navs so their wall is clean; sweeps measure one nav per size). So `navMsWall@N` is emitted at the **endpoint only** (matching the report row). `rme-gate` reads every `@N` point of the single-nav sweeps (`wide-config`/`deep-config`/`search-param-scaling`) as report-only — a lean engine's point (rr wide@1000 ≈ 0.1 ms = 1 clamp step) has a high RME by _quantization_, not instability, and must not fail a healthy 4-h matrix — and gates the windowed sweeps' `navMsTask@N`/`navMsWall@N` on the `noisy` bound; `harness/rme-policy.mjs` owns the families.

**Smoke-grade cells never reach `results/` (#1455).** `run.mjs` refuses to write a cell when `runs < N_MIN` (=10) — it still builds/measures/prints (so `--smoke` fail-fast AND same-session A/B at n≥12 both work), but a low-n cell's reported RME (`stats.mjs` z=1.96) badly understates its true small-sample CI, and cross-session sub-ms drift can _invert_ a Δ — so it must not sit in `results/` indistinguishable from a real cell. `rme-gate` also FAILS on any pre-existing `n < N_MIN` cell (defense-in-depth; env `RME_MIN_N`). **Corollary — `Δ(full−bare)` is same-session only:** the `real-router-full` variant prices the production plugin stack (persistent-params + search-schema + ssr-data over the base app); measure its bare/full pair **back-to-back in one session** (`run.mjs nav-latency real-router react 50 && run.mjs nav-latency real-router-full react 50`) — a cross-session pair produced a physically-impossible **−51%** Δ (full cheaper than a strict superset) purely from ~2× sub-ms drift — the "same-session A/B only for sub-ms" rule, caught live (#1455).

**The matrix INTERLEAVES engines and stamps what it measured (#1459 / #1460).** `run-all.mjs` does not measure one engine's cell then the next — for each scenario it builds + serves ALL of a cohort's engines and measures them ROUND-ROBIN in one browser session (`measureInterleaved`, rotating the order each round), so mid-run machine drift hits every engine equally (no engine is systematically first — the S4 position-bias class a fixed roster left open). Every cell's `env` carries `{commit, dirty, dirtyFiles, dirtyCode, realRouterCore}` (`harness/provenance.mjs`): the harness's git state and the `@real-router/core` release installed in the workspace — the adapters take core as a peer, so an adapter's version alone does not say which core ran; each engine's own version is in its cell (`harness/engine-versions.mjs`). `run.mjs` (one cell) + `run-all.mjs` (interleaved matrix) share the provenance stamp, the smoke-grade write guard, and the scenario/variant registry (`harness/{provenance,write-cell,scenarios-registry}.mjs`) so the two can't drift. Since #1746 the build→serve→interleave→write sequence is shared too (`harness/scenario-run.mjs`), called by the per-scenario worker `run-scenario.mjs` and by `run-subset.mjs`; each caller does its own logging, so the module decides what a cell is and never how a runner looks.

**Engines are the published npm releases — fairness-critical.** This directory is a pnpm workspace of its own: its manifest declares `@real-router/*` as `*`, its lockfile records a release, and real-router arrives from the registry exactly as every competitor does. `run.mjs` does `vite build` + `preview` (a STATIC production bundle, **no on-the-fly compilation** — unlike dev-mode or the core tinybench suite, where `tsx` transpiles TS live and that cost pollutes results). vite resolves `@real-router/*` via the default `import` condition → the package's `dist/esm/index.mjs` — except `@real-router/solid`, whose `solid` export condition vite-plugin-solid selects → `dist/source/*.jsx`, compiled at build time like the Solid competitors' own `solid` sources. The published manifests still list the `@real-router/internal-source` → `./src/*.ts` condition ahead of `import`; vite does not activate it, and the tarballs ship no `src/`. Both real-router and competitor dist are esbuild-minified into the app bundle (`minify: esbuild`) → **fair dist-vs-dist, real shipped bytes**. Measured: every app builds in a checkout with no root `node_modules` and no `packages/*/dist`, byte-identical to the build in the main checkout. Consequence: `cold-start`'s core-parse slice is real-router's _real_ production-bundle load (a core-size / eager-init characteristic — a legit optimization axis, e.g. trim/lazy-init core). **The checkout's `packages/*` are not measured here** — a change reaches this bench once it is released. Before a run, `pnpm update --no-save "@real-router/*"` here moves every `@real-router/*` to the latest release and leaves the manifest's `*` alone; the weekly CI and `bench-cross-router.sh` both do it.

### CI — scheduled snapshot (`.github/workflows/cross-router-bench.yml`)

**Per-scenario N (2026-07-19):** `run-all`/`run-subset` run the six sweep scenarios (`wide-config`/`deep-config`/`search-param-scaling`/`active-links`/`link-build`/`nested-switch`) at **`max(50, base/2)`** when base > 50 (`runsFor` in `harness/scenarios-registry.mjs`; `run.mjs` takes its argv literally) — a sweep sample is an inner aggregate, so verdicts survive the cut with huge margin (verified 07-19: 0/65 GRID flips at rme×√2 on both the CI n=100 artifact and the n=50 local reference; real split-half replicas clean; only borderline SWEEP points soften g→y). CI base 100 → sweeps n=50 (≈ −1.9 h); local reference base 50 → unchanged (no n-downgrade conflicts). `deck-extract` stamps `META.runs` as a min–max range on mixed-N snapshots. ⚠ A hand-refreshed sweep cell via `run.mjs` at n>policy makes the next matrix run refuse the overwrite (write-cell downgrade guard) — `BENCH_ALLOW_N_DOWNGRADE=1` or re-run the cell at policy n.

Weekly `schedule` + `workflow_dispatch(runs=100)` runs the full 5-cohort matrix on the **self-hosted VPS** (the same runner as `codspeed.yml`; Q1 escalation) and publishes an **honest snapshot** (Pages + `$GITHUB_STEP_SUMMARY` + 30-day artifact), **not** a cross-run trend gate (each run = an RME-annotated snapshot). One unsharded job: an install of the cross-router workspace alone (`./.github/actions/setup` with `working-directory: cross-router-bench`; nothing of the root's is installed or built) → `lint:spec-parity` preflight → `pnpm update --no-save "@real-router/*"` (the snapshot measures the latest release) → `playwright install chromium` (browser from the persistent store, pre-provisioned once — see below) → `matcher-bench/run.mjs` → `run-all.mjs` (exit code = "0 failed cells" completeness gate) → deck rebuild in the workspace → `rme-gate` (**report-only** — the step is named `RME watch (report-only)` and never reddens the job: on this co-tenant host it mostly flags transient load, not regressions, and the completeness gate already catches real breakage) → `ci-summary.mjs` → one artifact → Pages. Beside it, two lint jobs on GitHub-hosted runners — `router-benchmarks` and the cross-router workspace — with a failure tracker of their own; nothing of the snapshot waits on them. Setup passes `store-cache: "off"` (persistent self-hosted store); triggers are `schedule`/`workflow_dispatch` only (no fork-PR → no self-hosted RCE surface).

⚠ **That VPS is a co-tenant PRODUCTION host, not dedicated or low-variance** (#1746, measured 2026-09-10 on the box): 11 GiB + 2 GiB swap, ~24 always-on services (mysql / postgresql / redis / nginx / php-fpm / Next.js apps / bots), and a SECOND registered GitHub runner belonging to a different repository (`actions.runner.mavauto-hq-mavauto-crm.mavauto-prod`), so a foreign CI job can build alongside the matrix. `CONSISTENT_RUNNER=1` exists nowhere in the tree — no workflow sets it, no module reads it — so it is not a reason the gate could arm. The runner unit is capped at `MemoryMax=5G` (read on the host 2026-10-12: `systemctl show` on the runner unit gives `MemoryMax=5368709120`); at the cap the kernel reclaims rather than kills, as `codspeed.yml`'s cgroup sampler measured. The runner stamps job processes with `oom_score_adj=500`, which makes the bench the kernel's designated victim of a host-wide OOM: three OOM kills on record (07-21, 08-31, 09-07). What the host does give is a stable CPU model and a persistent store.

⚠ **Find the harness by its command line, not by the name `node`.** Node 26 names its main thread `node-MainThread`, all 15 characters of which Linux keeps in `comm`: the kernel's OOM line names `node-MainThread`, `pgrep -x node` misses the harness, and `pgrep node` matches it only through the prefix. Measured in a Linux container with procps-ng 4.0.6: `node -e 'setTimeout(()=>{},4000)' & sleep 1; cat /proc/$!/comm` → `node-MainThread`; read without the pause, it can still be `node`, because Node names the thread during its startup and the read races it. Node 24 prints `MainThread`, the name that mis-attributed the 08-31 OOM to a Chromium child for a week (#1746). `run-all.mjs` measures each scenario in a worker it forks, `run-scenario.mjs`: the worker, not the orchestrator, holds the memory, so `pgrep -f run-all.mjs` alone misses it, and `pgrep -f 'run-(all|scenario)\.mjs'` finds both, on either version.

- **`env.cpu` / `env.runner` (O-10):** `run.mjs`/`run-all.mjs` stamp `os.cpus()[0].model` + `BENCH_RUNNER ?? "local"` into every results cell; `deck-extract` folds the first stamped cell into a `META` block (`"unknown"` fallback for pre-O-10 cells); `build-deck` + `ci-summary` render the machine stamp + a CI-runner disclaimer. `deck/out/deck.html` + `deck/out/deck-data.json` are **gitignored generated** artifacts, rebuilt by `deck-extract`→`build-deck` from the tracked source `deck/deck-shell.html` (HTML+render JS) + `deck/deck-config.js` (structure/blurbs); CI uploads them to the artifact/Pages, locally they're an untracked report (O-3: no committed deck — `results/` is gitignored too, so a fresh clone has no data to build one; regenerate on demand). Local runs stamp `runner: "local"` and show no CI disclaimer.
- **Router version stamp (O-10 sibling, 07-19):** all three writers stamp each cell's measured router `version` (resolved by `harness/engine-versions.mjs` — walks `node_modules` up from the app root and reads `package.json` directly, since every router blocks the `./package.json` `exports` subpath and `sv-router` is ESM-only, so `createRequire` can't reach them); `deck-extract` folds them into `deck-data`'s `VERSIONS` map (keyed by npm name); the deck's FIELD "routers under test" panel renders `VERSIONS[pkg]`, falling back to a hardcoded seed in `deck-shell.html` for pre-version cells. The measured stamp is the source of truth — refresh the seeds only so a data-less rebuild isn't wildly stale.
- **Print/PDF edition (07-19):** the deck has TWO shells built from one source. `deck-render.js` holds the shared render (chart/board/cards); `build-deck` inlines it at each shell's `//__RENDER__` marker and builds BOTH `deck.html` (interactive) and `print.html` (from `print-shell.html` — A4-landscape, paginated cover→summary→cohort-per-page, static `chart(...,interactive=false)`, no isolate/tooltip/anchors). `render-pdf.mjs` renders `print.html` → `cross-router-report.pdf` via Playwright (vector). The deck's "Open the full report — PDF" button links it; CI renders it (non-fatal) + publishes to Pages. `print.html` + the PDF are gitignored; the two shells + `deck-render.js` + `render-pdf.mjs` are tracked. **Edit render logic in `deck-render.js` (shared), not per-shell.**
- **Skip-map (O-6):** `harness/known-na.mjs` `KNOWN_NA` (2 entries: `solid.deep-config.tanstack`, `svelte.nested-switch.mateo-router`) — ONE registry enforced by ALL results/ writers since audit 07-18 K14: `run-all`/`run-subset` log a documented competitor N/A as `skipped` (not `failed`, so a real crash still reddens the job), `run.mjs` REFUSES the cell outright (`BENCH_ALLOW_KNOWN_NA=1` to force), and `deck-extract` excludes the cells from the `META.cells` completeness count. **Never collapse the map to one entry** — dropping the svelte skip re-surfaces the mateo-router crash → `run-all` exit 1 → red job.
- **Playwright on the VPS (A-7, load-bearing prereq):** the Chromium this workspace's playwright pins, and its system libs, are provisioned **out of band** in `gh-runner`'s store `~/.cache/ms-playwright`: this runner DPI-throttles the Playwright CDN, and `--with-deps` is **dropped** because it runs `apt-get update` + `apt-get install` as root on every call, on a co-tenant production host. The persistent store makes the per-run `playwright install chromium` a no-op. **Re-seed on a playwright bump**, before the first snapshot after it; without the seed the run likely yields no snapshot:
  1. `pnpm exec playwright install --dry-run chromium` here, at the new version, names the directories to seed (`chromium-<rev>`, `chromium_headless_shell-<rev>`, `ffmpeg-<rev>`); the store may already hold the `ffmpeg` one.
  2. Off the VPS, download them for its platform: `PLAYWRIGHT_BROWSERS_PATH=<dir> PLAYWRIGHT_HOST_PLATFORM_OVERRIDE=ubuntu24.04-x64 npx playwright@<v> install chromium`. Pack them without `DEPENDENCIES_VALIDATED`, a marker written against the wrong host that would skip the VPS's own library check for 30 days, and without macOS metadata (`COPYFILE_DISABLE=1 tar --no-xattrs --no-mac-metadata`).
  3. On the VPS, as `gh-runner`: unpack them into the store, delete the previous seed's entry from `.links` (the one that points into `~/.npm/_npx`), and run `npx -y playwright@<v> install chromium`. It downloads nothing and checks the host's libraries. Every `playwright install` deletes the browser directories no live `.links` entry names, so the entry it leaves keeps the seed through the CI runs before the bump lands, and the same sweep deletes the previous seed. A `chromium.launch()` as `gh-runner` confirms the browser starts.
- **Pages enablement + re-run artifact collision (verified on the first green run, 2026-07-18):** GitHub Pages must be enabled **once** — Settings → Pages → **Source: «GitHub Actions»** (or `gh api --method POST /repos/greydragon888/real-router/pages -f build_type=workflow`); without it `deploy-pages` fails `404 Ensure GitHub Pages has been enabled`. **Manually re-running the `publish` job accumulates `github-pages` artifacts** (each attempt's `upload-pages-artifact` adds one) → `deploy-pages` then fails `Multiple artifacts named "github-pages"`; delete the stale one(s) (`gh api --method DELETE /repos/greydragon888/real-router/actions/artifacts/<id>`) **before** the re-run — a fresh scheduled/dispatch run has a single attempt → no collision. Live dashboard: `https://greydragon888.github.io/real-router/`.
- Full rationale + the empirically-verified gotchas (playwright no-install-script + VPS pre-install, Pages-enable + re-run collision) → IMPLEMENTATION_NOTES «Cross-router benchmarks in CI»; the workspace and what it measures → «`benchmarks/cross-router` is a pnpm workspace of its own», and its move to the repository root → «`cross-router-bench/` moves out of `benchmarks/`».

### Utilities

This workspace lints with a config of its own — a copy of the root's plus
the apps' relaxations — and its own ESLint dependencies. `pnpm lint:cross-router`
at the root runs the lint and then `tests/lint-config.test.mjs`, the census
`lint:reach` cannot do there: every tracked code file has a config, and only
the deck templates and `*.mjs` are ignored. pre-push installs the workspace and
runs it, `ci.yml` runs it when a pull request edits the workspace, and the
weekly `cross-router-bench.yml` runs it beside the snapshot.

⚠ **A lint fix in `apps/` must leave the built bundle byte-identical.** The
results were measured on those bytes. The rules whose fixes change the program
are off for those paths in `eslint.config.mjs`, each with the measurement behind
it; before trusting a new fix there, build the touched apps before and after it
and compare the outputs.

⚠ There is no `bench:type-check` script, so no gate type-checks this tree.
Checking a change by hand takes three configs:

```bash
tsc --noEmit -p tsconfig.json             # react + angular + svelte .ts
tsc --noEmit -p apps/vue/tsconfig.json    # vue
tsc --noEmit -p apps/solid/tsconfig.json  # solid
```

They read this workspace's `node_modules`, so it must be installed; none of
them extends the root `tsconfig.json`.

⚠ **An Angular AOT build is not a type-check.** `deep/level.component.ts` and
`nested/app.component.ts` each built clean through `@analogjs/vite-plugin-angular`
while `tsc -p tsconfig.json` reported `TS2449` on both; `run.mjs`
proves an app RUNS, not that it type-checks (#2159).

⚠ **The lint's typed rules read the components, in a `Bundler` program.**
`tsconfig.json` includes `apps/**/*.svelte` for that; `tsc` reads no `.svelte`
file through it. Under the root's `NodeNext`, `@real-router/svelte`'s source
cannot resolve its own extensionless `./composables/*.svelte` imports, and every
hook it exports lints as an error type (#2556).

⚠ **A green run says nothing about how much it looked at.** Narrowing an
`include` makes every one of these commands greener, so coverage is the one
property they cannot self-report. Re-derive it rather than trust it:


```bash
tsc --noEmit -p <config> --listFiles | grep -c "/cross-router-bench/<dir>/"
```

## Benchmark Stability

For reliable results:

1. **Connect to power adapter** (CPU throttles on battery)
2. Close Chrome, Telegram, Slack, Discord, Spotify
3. Wait for thermal pressure = Nominal
4. Run with `sudo` for system optimizations

`bench-cross-router.sh`'s readiness gate checks power source and warns if running on battery.

## Apple Silicon Specifics

### Thermal Monitoring

```bash
sudo powermetrics --samplers thermal -i 1 -n 1
# Output: "Current pressure level: Nominal"
```

Levels: `Nominal` (OK) → `Moderate` → `Heavy` → `Critical` (throttling)

**NOT available:** `smc` sampler (Intel only)
