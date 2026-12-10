# Scenario Lag Analysis — why real-router lags, factually

> The **canonical, tracked ledger** of *why* real-router loses or trails a competitor
> in a cross-router benchmark cell. Every entry is a **root cause proven by
> investigation** — a same-session A/B, a code trace, or an issue-backed fact — not a
> guess. This complements the interactive infographic deck (built from `results/`, which
> shows *what* the numbers are and *the* verdict); this
> file answers **"is the red a weakness or a paid-for trade-off, and is it winnable?"**
>
> **Why this file exists:** we run many perf investigations. Their conclusions used to live
> only in the assistant's private memory. This ledger makes them durable, reviewable, and
> extensible in the repo.

## How to read an entry

Each lag carries three tags:

**Confidence** (how the cause was established):
- `A/B-proven` — an isolated same-session A/B pinned the cause (built the variant, measured OLD vs NEW back-to-back, drift-cancelled).
- `code-traced` — traced in source to the deciding line(s), issue-backed.
- `inferred` — reasoned from the bench data + cross-cohort pattern; **hypothesis, not yet A/B'd**.

**Cause class** (the handful of structural axes that explain almost every lag):
- `EAGER-CORE` — core loads/parses its full graph + builds the trie + runs the initial transition upfront (the price of O(1) matching + the full pipeline). Boot cost.
- `<Link>-COMPONENT` — real-router's `<Link>` is a component (reactive href + active-class); the competitor uses a plain `<a>`. real-router's own plain-`<a>` API is `use:link` (Svelte) / equivalents. Component-vs-plain-`<a>`.
- `IMMUTABLE-STATE` — a fresh, frozen `State` is allocated per navigation; the competitor mutates a signal/store in place. Retained-heap / GC-churn cost.
- `SCALE-FLOOR` — matcher/route-tree/table cost at scale (deep nesting, 10k routes); eager trie vs the competitor's lazy/lighter structure.
- `FRAMEWORK-NATIVE` — the competitor is compiler-fused (sv-router is written *in* Svelte) or has native per-instance reactivity (vue-router); it does structurally less.
- `DEFERRED-COMMIT` — an adapter surfaced the route change to the DOM a task late (a scheduler hop). **Addressable** — see angular #1466.
- `COMPETITOR-ARTIFACT` — the "lag" is the competitor's metric quirk (non-monotonic sweep, throughput confound), not a real-router cost.
- `NOISE` — the margin is within/near RME; the rank is not stable.

**Verdict** (what we do about it):
- `FIXED` — root-caused and fixed (issue #).
- `STRUCTURAL` — an identity trade-off we keep in v1 (does more, scales differently); not chased.
- `FEATURE-COST` — the lag *buys* a capability the competitor doesn't offer (active-class, validated pipeline). Reframe, don't chase.
- `WINNABLE (open)` — a real, addressable adapter lever that has NOT been done. The only class worth an issue/PR.
- `v2-CANDIDATE` — v1-structural, but a named v2 RFC would plausibly reduce it (not a v1 action).
- `ARTIFACT` / `NOISE` — not an action item.

**Discipline:** sub-ms cells are session/load-dependent — a lag is only "real" when the margin ≫ RME, and "winnable" is only ever proven by a same-session A/B, never by reasoning. Record the RME.

---

## Summary matrix (lags only; wins omitted)

| cohort | scenario | margin vs best competitor | cause class | confidence | verdict |
|---|---|---|---|---|---|
| all | cold-start | +8.5%…+123% (react +8.5%, vue +76%, solid 2.2×, svelte +52%, angular 2.9×; rr +3.4–4.4 ms over bare) — **boot-CPU axis**; felt `fcpMs@10` (same cells): angular 28 ≈ 28 & react 36 ≈ 36 = WASH, vue/solid/svelte 1.2–1.4× (audit 07-18 K2) | `EAGER-CORE` | code-traced (#1106) | `STRUCTURAL` / `v2-CANDIDATE` |
| svelte | link-build | 🔴 3.2× (3.2 vs 1.0 ms mount @256; cap 256 `dadff6f7`) | `<Link>-COMPONENT` | code-traced (#1099/#1253; #1247 closed not-planned) | `FEATURE-COST` (use:link = fast path) |
| svelte | nested-switch | ~~+42%~~ → @1 +13% (0.107 vs 0.095); **@≥8 rr WINS** (@32 1.8×: 0.113 vs 0.203); @1 margin is first-point-artifact-inflated — bound-corrected ≈ wash (audit 07-18 K10) | `<Link>-COMPONENT` active-flip @shallow; sv O(depth) re-render @deep | **A/B-proven** (07-16; old row from retired sweep) | `FEATURE-COST` @1 → **rr WIN at depth** |
| svelte | param-nav | +14–19% wall (0.095 vs 0.080) | `<Link>-COMPONENT` + `IMMUTABLE-STATE` | **A/B-proven** | `STRUCTURAL` (use:link → +0–6% parity, no flip) |
| svelte | table-heap | +19% @100 (2.18 vs 1.83; 2.6× @10k retired — SIZES=[100]) | `SCALE-FLOOR` (**98% route-tree+trie**, ~650 B/route — the @10k decomposition; at the shown @100 point the table is ~29% of router heap, audit 07-18 K1) | **measured (heap-decomp)** | `STRUCTURAL` |
| svelte | nav-churn | +54% (381 vs 247 KB Δ@200-nav churn — NOT per-nav, warmup-dom. #1462) | `IMMUTABLE-STATE` (Δ-causation inferred) | code-traced | `STRUCTURAL` / `v2-CANDIDATE` |
| svelte | deep-config | +61% browser (3.35 vs 2.08 @90) — **RENDER, not matcher** | `FRAMEWORK-NATIVE` render (isolated matcher: rr **WINS 74.6×**, sv-router 202 vs 2.8 µs) | **measured (isolated)** | `STRUCTURAL` (compiled render) |
| svelte | back-forward | +4% (0.210 vs 0.202, ~8µs wall) | core back/forward path | inferred | `FRAMEWORK-NATIVE` (tiny; ~floor) |
| solid | nav-churn | +28% (310 vs 242 KB Δ@200-nav churn — not per-nav) | `IMMUTABLE-STATE` | code-traced | `STRUCTURAL` / `v2-CANDIDATE` |
| solid | table-heap | +17% @100 (2.09 vs 1.78; +3% @10k retired); vs tanstack rr lighter −7% | `SCALE-FLOOR` (route-tree+trie) | **measured (heap-decomp)** | `STRUCTURAL` (small) |
| angular | nav-latency/param/nested/active/back-fwd/churn | *(was up to ~4× behind)* | `DEFERRED-COMMIT` (zoneless async CD) | **A/B-proven** | ✅ `FIXED` (#1466 — sync-commit) |
| angular | cold-start | 2.9× (6.18 vs 2.11) — boot-CPU; felt `fcpMs@10` **28 ≈ 28, a WASH** (audit 07-18 K2) | `EAGER-CORE` | code-traced | `STRUCTURAL` — table-heap +70% was @10k-retired; **@100 rr WINS −3.7%** (2.44 vs 2.53) |
| react, vue, solid | deep-config (matcher, isolated) | ~~🟡 rr #2 to TanStack~~ → **🟢 rr WINS ~25×** (every cohort) | rr O(depth) **lightest** trie; TanStack also O(depth) (~70 µs @90 — the "O(1) flat" was a matcher-bench bug) | **measured (isolated · bug-fixed 07-16)** | ✅ resolved — **no real deep-matcher lag**; react-router #15249 = **6–9 ms** (per public call — 96–98% `flattenAndRankRoutes` construct; amortized rescan ~0.1–3.4 ms, audit 07-18 K6) |
| react | search-param-scaling | 🔴 +48% (0.53 vs 0.36 ms @256, both sub-ms; task-axis — the single-nav `navMsTask@N` carries an unamortized out-of-window excess, felt wall@256 ≈ +33%; audit 07-18 K9) | `IMMUTABLE-STATE` (eager O(count) materialize; react-router 8.2.0 = one native `URLSearchParams`) | measured n=50; **code-traced** (magnitude inferred) | `STRUCTURAL` (rr does more per pass) |
| vue | active-links | ~~🔴 +55%~~ → **rr WINS 4.3×** | `COMPETITOR-ARTIFACT` (bench-app: rr shell subscribed to route over N `<Link>`; vue-router isolates in `<RouterView>`) | **A/B-proven** | ✅ `FIXED` (#1483 — bench-app view-isolation) |
| vue | nav-churn | ≈parity (07-15: rr −1.4% ahead; ±2% cross-session band) | `IMMUTABLE-STATE` / near-floor | inferred | `NOISE` — off lag-list |
| react, vue | table-heap | +5.4% / +9.5% @100 (rr 2.39/2.29 vs 2.26/2.09) | `SCALE-FLOOR` → **⚠ corrected (audit 07-18 K1): fixed engine statics, NOT per-route growth** — Δ(table@100−cold@10, same app): rr **46 KB**/+90 routes vs react-router 54 / vue-router 110 (rr's per-route growth is the lightest of the three; the abs lag sits in the O(1) floor) | measured (Ф3-audit 07-16) **+ corroborated** (cold-start heap@10: +6.0%/+13.2%, same sign, 2.7–4.7× > ±2% band) | `STRUCTURAL` (small) |
| solid | link-build | endpoint-only: +7.1% @256 (3.0 vs 2.8) but **rr WINS @8–@128** (−25% / −11% / −12%) | `<Link>-COMPONENT`; @256 flip = solid-router @128→@256 **sublinear ×1.65 kink**, not an rr lag | measured (Ф3-audit; **sweep-corroborated** 07-16) | `OBSERVATION` — off lag-list; CLAUDE.md "rr wins link-build" holds @8–@128 |
| vue | deep-config (browser) | +73% @90 (rr 1.52 vs vue-router 0.88) — **RENDER** (matcher: rr wins 1.7×) | `FRAMEWORK-NATIVE` render | measured (Ф3-audit) | `STRUCTURAL` |
| react | search-param **alloc** | +171% allocKBPerNav (237 vs 87) | `IMMUTABLE-STATE` gross-alloc | measured (prose only — alloc axis absent from matrix) | `STRUCTURAL` |

**Cross-cohort read:** real-router's red is concentrated on **four structural axes** — eager-core boot, `<Link>`-component vs plain-`<a>`, immutable-state allocation, and matcher/table scale-floor — plus the competitor's own framework-native lightness. None is a per-nav *slowness* of the core (per-nav, real-router leads every cohort). **Two** genuinely-addressable classes have now been found and closed: `DEFERRED-COMMIT` (#1466, adapter sync-commit) and a bench-app `COMPETITOR-ARTIFACT` (#1483 — the vue active-links "lag" was the rr links-app subscribing its `<Link>`-mounting shell to route; aligning it to the competitor's view-isolation flips rr from −2.15× to **+4.3×** and O(N)→O(changed)). Neither was an adapter or core cost. **A third** — the deep-config "rr #2 to TanStack O(1)" — was a **matcher-bench late-binding bug** (fixed 07-16, found by the independent audit); rr in fact **wins the deep matcher in every cohort**. So real-router's remaining red is purely the four structural axes — none a per-nav or matcher slowness.

---

## Detailed root causes (A/B-proven)

### angular per-nav — `DEFERRED-COMMIT` → **FIXED (#1466)**

- **Was:** every plain-link nav on the angular adapter surfaced the route change to the DOM ~0.6–0.9 ms after the click task (`navMsWall ≫ navMsTask`), so angular *felt* up to ~4× slower on nav-latency despite real-router's CPU/task being the cohort's lowest.
- **Root cause (A/B-proven):** under zoneless change detection the route source notifies **synchronously** from `router.navigate()`, but a route-state read in a template only re-renders on Angular's **asynchronously scheduled** CD flush. `@angular/router` commits its `<router-outlet>` imperatively in-task; the adapter deferred.
- **Fix:** `RouteView` + `injectRoute`/`injectRouteNode` call a local `detectChanges()` from the source callback (fires outside Angular CD, so it's safe — mirrors `RealLink`'s direct-DOM write). Same-session A/B: nav-latency 0.97 → 0.07 (~13×). n=50 @`622b27be`/`3e2a642e` (branch commits, squash-merged to master as `6e6dbf88` via PR #1469; re-verified @`bf8a189f` n=50): real-router leads `@angular/router` on all six per-nav wall axes (2.0–21×; wall≈task, max gap +0.09 ms back-forward).
- **Lesson:** a deferred-commit lag *is* addressable — look for a scheduler hop between the source notify and the view commit.
- **Residual (audit 07-18, K11 — floor cell only):** the same class survives UNFIXED in `apps/angular/_baseline` — its nav is `pushState` + `signal.set()` under zoneless with **no sync flush**, so its `navMsWall` (0.988 ms) times the CD-scheduler cadence (~1 ms macrotask hop, `scheduleCallbackWithRafRace` = race(setTimeout(0), rAF)), 12.4× its own task (0.080) — the only wall≫task outlier in 129 paired cells; the "bare framework floor" reads 13× slower than the router, physically absurd for a strict subset of work. Until the app mirrors the #1466 sync-commit (`cdr.detectChanges()` in `go()`), angular "router overhead over bare" reads on the **wall** axis are invalid (the task/script/alloc floor cells stay valid — they measure work, not waiting). code-traced (Angular 22 scheduler source) + signature-proven; deck/GRID unaffected (`_baseline` is never rendered).

### vue + react active-links — `COMPETITOR-ARTIFACT` (bench-app shell subscribed to route) → **FIXED (bench-app view-isolation)**

- **Was:** rr *appeared* to lose vue active-links to vue-router (@256 `navMsTask` **1.19 ms** vs **0.55 ms**, +115% / 2.15×, RME <1%) — framed as the one cohort where a framework-native router beats rr on active-links (#1483, "O(N) render per nav").
- **Root cause (A/B-proven):** NOT the adapter and NOT a `FRAMEWORK-NATIVE` floor. The rr links **bench-app** subscribed its root `App` shell to `useRoute()` (to render the inline `<main>`), so every navigation re-rendered the whole shell — re-creating all N `<Link>` vnodes → **O(N) VDOM reconciliation per nav**. vue-router's app isolates the route-dependent view in `<RouterView>` (react-router in `<Outlet>`), so its `<Link>`-mounting shell never re-renders. rr's active-source (`createActiveNameSelector`) is already O(1) subscription + O(changed) notify (#1416) — it was never the cost. Sites: `apps/vue/real-router/links/src/main.tsx`, `apps/react/real-router/links/src/main.tsx`.
- **Fix:** move the route-dependent `<main>` into its own route-subscribed component, so the shell that mounts the N `<Link>`s does not call `useRoute()` and never re-renders on navigation — mirroring the competitor's view-isolation.
- **A/B (same-session, drift-cancelled ≤1%, n=20, navMsTask@256):**
  - **vue:** rr-current **1.19** (slope 11×, O(N)) → rr-fixed **0.128** (slope 1.6×, **O(changed)**) vs vue-router **0.55** (slope 3.4×, O(N)). Fixed rr **BEATS vue-router 4.3–4.6×** (re-proven serial 07-16: OLD −2.18× → NEW +4.54×) — and is O(changed) where vue-router is O(N). Fix gain 9.3×.
  - **react** (symmetry, same VDOM class): rr-current **0.464** (slope 3.5×, `memo`-softened) → rr-fixed **0.156** (slope 1.4×, **O(changed)**) vs react-router **2.04** (slope 8.4×). rr already won; fix extends the lead to ~13×.
- **Verdict:** `COMPETITOR-ARTIFACT` — an unfair bench-app (the rr shell did O(N) work the competitor's view-isolated shell doesn't), not an rr cost. Applies to the **VDOM** cohorts (vue, react); the **fine-grained** cohorts (solid `<For>`, svelte runes) don't cascade a shell re-render into the N Links, so they were never affected (inferred N/A — angular uses OnPush + injected route, likewise isolated). Reframes #1483: rr active-links is O(changed) and *wins* once the app is view-isolated like the competitor.
- **Lesson:** a per-cohort "lag" can live entirely in the **bench-app's component structure**. When the competitor uses view-isolation (`RouterView` / `Outlet`) and the rr app inlines a route read over the mounted-link list, the rr app pays an O(N) shell re-render the competitor never does — align the app structure before ruling the adapter slow. (Same class as #1456 mateo — an unequal app measuring different work — but here it was rr's own app doing *more*.)

### svelte nested-switch — `<Link>`-COMPONENT (active-class flip) → **FEATURE-COST** · *(historical — the numbers below are from the retired sweep; superseded 07-16, see the Summary row: @1 +13%, @≥8 rr WINS; the @1 margin itself is first-point-artifact-inflated ≈ wash — audit 07-18 K10/K17. The active-flip mechanism and the A/B below remain valid @1.)*

- **Number:** rr 0.135 vs sv-router 0.095 (+42%, RME ~1%). Bench switches sibling sections `sec.a ↔ sec.b` under a shared layout; both sibling `<Link>`s flip active-class every switch.
- **A/B (same-session, drift-cancelled, n=20):** baseline `<Link>` **0.135** · rr `use:link` (plain-`<a>`, no active-class) **0.092** · sv-router **0.095**.
- **Root cause:** the entire +42% is the **`<Link>` active-class flip on the two sibling links** (~21 µs/link of Svelte component-update: `createSubscriber` invalidate → `finalClassName` `$derived` → class-attr). The active *source* (`createActiveNameSelector`) is already optimal (#1099 — one shared subscription, `areRoutesRelated` pre-filter, diff-before-notify); the cost is the component re-render, not the source. *(2026-12-10: the pre-filter is gone — the selector asks `router.isActiveRoute` once per subscribed name on every navigation (#2947); the A/B above predates that.)*
- **Key positive:** with plain-`<a>`, rr (0.092) **BEATS** sv-router (0.095) — real-router's **RouteView outlet-swap is faster than sv-router's**. The reported loss is 100% the active-class *feature* (auto active styling) that sv-router's plain-`<a>` simply doesn't offer.
- **Verdict:** `FEATURE-COST`. With idiomatic `<Link>` it's red; the loss buys a capability. `use:link` wins for consumers who don't need active styling.
- **Adapter-code A/B — reactivity bridge RULED OUT (2026-07-13):** replaced the `<Link>` active binding's Svelte `createSubscriber` bridge with a direct `$state<boolean>` (the selector writes the value directly, bypassing the lazy invalidation round-trip + per-read `subscribe()`/`getSnapshot()`); rebuilt `@real-router/svelte`; measured nested-switch with idiomatic `<Link>` same-session. **NEW ≡ OLD (0.130–0.135; sv-router 0.095) — no change.** So the ~21 µs/link is **inherent Svelte component-update overhead** (finalClassName re-derive + class-attr + the `<Link>` component's update cycle — identical downstream to either bridge), **NOT** the reactivity bridge. **Not a PR candidate.** With idiomatic `<Link>` this is `STRUCTURAL` (component-vs-plain-`<a>`, same axis as param-nav / link-build); `use:link` is the only win. Do not re-investigate the bridge.

### svelte param-nav — `<Link>`-COMPONENT + IMMUTABLE-STATE → **STRUCTURAL**

- **Number:** rr 0.093 vs sv-router 0.080 (+16%, RME 1.5%). Bench advances `/users/:id` id+1 on the same route (no outlet swap); the "Next" `<Link>`'s `routeParams` change each click.
- **A/B (same-session, drift-cancelled, n=20):** baseline `<Link>` **0.093–0.095** · rr `use:link` **0.085** · sv-router **0.080**.
- **Root cause:** ~8 µs is the `<Link>` component tax (buildHref re-derive on `routeParams` change + component render); ~5 µs is the core `IMMUTABLE-STATE` floor (fresh frozen state per nav; sv-router mutates a signal). `use:link` takes it +16% → +6%, **but does not flip** — the residual is the immutable-state floor, structural.
- **Verdict:** `STRUCTURAL`. Not winnable even with plain-`<a>`; same axes as the rest of the svelte cohort. The immutable-state residual is a `v2-CANDIDATE` (RFC-6 snapshot-store — defined only in the gitignored/local `.claude/core-v2-architecture-review-*.md`, not a tracked doc).

### react search-param-scaling — `IMMUTABLE-STATE` eager O(count) floor → **STRUCTURAL** · one-realm measurement fix (2026-07-16)

- **Number:** rr 0.532 vs react-router 0.360 ms @256 params (+48%, RME 4%, n=50); both sub-ms. rr rises O(count) from a ~0.18 ms floor (2.9× floor→256); react-router reads eagerly too but into a lighter structure and stays ~flat.
- **Measurement fix (one-realm):** search-param-scaling was rewritten to **one-realm** measurement (`goto` once → warm the whole count range → measure each `pivot→N` nav in the warm realm; no per-point `land()` reload). This killed the first-point cold-realm bump: `navMsTask@1/@2` **1.20–1.53× → 0.90–1.00× in all 5 cohorts** (@1 now the smallest workload — physically correct). rr react @256 **0.865 (per-point cold) → 0.532 (one-realm)**.
- **Steepness suspicion RESOLVED — was a cold artifact, not adapter cost:** the pre-fix "rr grows steepest on react (3.12×) + angular (3.08×)" was mostly cold-realm inflation. **angular fully converged** — @256 **0.362 ms, now the lowest of all cohorts** (ratio → 2.48×, in the vue/solid pack). react keeps only a **~0.15 ms** real VDOM-re-render residual over the ~0.37 ms vue/solid/angular floor. Not a #1483-class bench-app bug — the searchparams app is view-isolated (leaf renders O(1): one `count·Σchecksum` line).
- **Root cause of the react lag:** rr eagerly materializes all 256 params into fresh immutable state each nav (O(count)); react-router does less per pass — **code-traced (07-16, Ф3-audit):** react-router **8.2.0** `useSearchParams` = one memoized native `new URLSearchParams` (`dom.js:57-71`) vs rr's JS parse + merge + spread + freeze (`SegmentMatcher.ts`'s param decode plus `StateNamespace`'s freeze); the ~0.17 ms **magnitude** attribution stays inferred. Same `IMMUTABLE-STATE` family as nav-churn / param-nav. rr **WINS the other 4 cohorts** (vue 1.35×, solid 17×, svelte 1.74×, angular 8.6× vs best rival) — the lazy routers explode (TanStack 6–12 ms, solid-router 15 ms); react-router is the lone competitor that also reads eagerly and stays light.
- **New observation (NOT a lag — rr wins):** svelte is now rr's **steepest** search-param cohort (@256 0.566 ms, 3.58× floor, **monotonic**, rme 3.2%) yet rr still WINS svelte (sv-router 0.985, mateo 1.237). **Bench-app equality code-confirmed (2026-07-16):** react/solid/svelte leaves all run the identical `_shared/search-param-spec` `readSearch(Object.entries(params))` over the same 9-`<Link>` nav (not 256) — no svelte-specific extra work. The steeper slope is the **per-param constant of Svelte's `$derived` recompute** — O(count) contribution ~0.40 ms @256 vs react VDOM ~0.35, solid fine-grained ~0.21 (solid's floor dilutes its ratio to 1.4×; svelte's low floor + high slope reads as a late spike). Framework reactivity, not app or router-core. Sub-ms, structural, no issue. **(NB audit 07-18 K9: sweep `navMsTask@N` absolutes carry a +0.06–1.2 ms unamortized out-of-window excess — the 0.566 / 3.58×-floor multiple is inflated on both ends; slope reads survive, felt-axis multiples are lower.)**
- **gc-per-nav side-effect:** one-realm shifted rr's measured `allocKBPerNav` up ~20% every cohort (warm steady-state; rr code unchanged — react 217→237, vue 92→113, solid 140→160, svelte 91→112, angular 86→106 KB) — **NB: the pre-fix baselines (217/92/140/91/86) are now historically unreproducible** (cells overwritten, run-logs lack the alloc pass). Story intact (rr lightest in vue/solid/svelte/angular; react-router edges rr 87 vs 237). Deck blurbs synced.
- **Verdict:** `STRUCTURAL`. Sub-ms; eager-immutable materialization is the trade-off that buys the flat floor + O(1) matching. Not winnable without abandoning eager-immutable state.

---

## Detailed root causes (code-traced / issue-backed)

### cold-start (all cohorts) — `EAGER-CORE` → `STRUCTURAL` / `v2-CANDIDATE`

Core eagerly imports + parses its full dependency graph (path-matcher + route-tree + fsm + event-emitter; `sources` is pulled eagerly by each **adapter** one layer up, not the core graph), builds the trie, and runs the initial match + transition at boot — ~3.9 ms over the bare framework (measured 3.4–4.4 ms, all cohorts), the largest cross-cohort boot gap (#1106). Competitors tree-shake / lazy-load. One-time cost, not per-nav. **v2-CANDIDATE:** the v2 package collapse (9 foundation units → 3–4) + sources absorption would reduce the parsed graph. **Felt-rider (audit 07-18, K2):** the boot-CPU Δ is real but does not move first paint on the bench machine — `fcpMs@10` (emitted into the same cells): angular 28 ≈ 28 and react 36 ≈ 36 (WASH at script-Δ up to 4.06 ms), vue 28 vs 20, solid 24 vs 18, svelte 24 vs 20 — felt 1.2–1.4× where script says 1.6–2.3×. The deck's cold-start card currently shows `scriptDurationMs@10` under a "first load + first paint" caption (audit K2 — caption-or-axis fix pending); the felt axis softens this v2-CANDIDATE's motivation.

### svelte link-build — `<Link>`-COMPONENT → `FEATURE-COST`

rr 3.2 ms vs sv-router 1.0 ms to mount @256 links (mateo 1.9, bare 0.8; sweep capped at 256 `dadff6f7` — the historical "12.1 vs 3.2 @~1000" is retired). sv-router uses plain-`<a>`; rr's `<Link>` instantiates a Svelte component per link. Already litigated: #1099 (`<Link>` render overhead), #1253 (per-link listeners → event-delegation) — both closed; **#1247 (per-link `createSubscriber` → shared active-name) closed as not-planned**. **`use:link` is the documented fast path** (README recommends it for link-heavy/paginated pages; ~2× cheaper to mount, and — per the param-nav/nested-switch A/Bs — also cheaper on *update*, not just mount). `<Link>` stays the idiomatic default; the component cost buys ergonomics (auto active-state, hash support).

### nav-churn (solid, svelte) — `IMMUTABLE-STATE` → `STRUCTURAL` / `v2-CANDIDATE`

real-router shows a larger forced-GC retained Δ over the **200-nav churn window** (svelte +54%, solid +28%; RME 0.0% — deterministic). **NB (unit):** `heapDeltaKB` is a Δ over 200 navs in ONE app, warmup-dominated (#1462) — **NOT per-nav retention nor a create→navigate→dispose cycle**. The per-nav allocation mechanism (a fresh, frozen `State` per navigation; solid-router/sv-router mutate a signal in place) is code-traced; the Δ-causation is inferred. This is the eager-immutable identity (explicitly kept in the v2 review). **v2-CANDIDATE:** RFC-6 (versioned snapshot-store + total freeze) targets exactly this floor.

### deep-config (all cohorts) — MATCHER isolated → the browser card was render-dominated (2026-07-16, measured)

The browser deep-config times matcher **+ nested-layout RENDER** composition (ms). Isolating the pure matcher (matcher-bench depth sweep — every engine builds the same 90-level nested chain `/deep/l1/../l90`, matched in pure Node, µs) reveals the true class and **debunks two browser-era conclusions**:

- **react-router #15249 is a REAL, catastrophic MATCHER cost, not a render quirk.** The isolated matcher re-flattens + re-ranks the whole 90-deep config every call: a **parabola peaking at depth 60 (9.6 ms), ~4600× real-router's matcher** — same parabola shape (peak @60) as the browser card, a matcher-algorithm signature (render would be monotonic in depth). **The browser "react-router wins deep @90" (1.5 ms) was render**: its matcher @90 is 5953 µs, ~2000× heavier than real-router (2.85 µs). The old `COMPETITOR-ARTIFACT` / `ARTIFACT` verdict was wrong — it is a real, severe react-router matcher cost. (**Caveat:** the isolated `matchRoutes` is an **upper bound** on the public-API re-flatten — the browser data-router amortizes it across navigations, so the browser full-nav @90 1.5 ms sits below the isolated 5.95 ms; but the parabola / #15249 is real, the shape matches.) **Quantified (audit 07-18, K6/G1p):** the isolated per-call absolute @90 is **96–98% `flattenAndRankRoutes` construct**; the bench app is Data mode (`createBrowserRouter`), which **does** amortize it (dist `router.js:74` — `#branches` computed once; every per-nav match calls `matchRoutesImpl` with precomputed branches), so the amortized rescan is **~0.11 ms @90 ≈ 40× real-router** (mid-tree peak ~3.4 ms ≈ 1.5–2k×). The parabola survives on the amortized axis and is the **scan of branches below the match** (flatten itself is depth-constant) — "re-flattens every call → parabola" misattributes the shape. The "wins deep @90 was render" framing is also wrong: browser full-nav 1.445 ms sits below the isolated 5.84 ms *because of amortization* — no render compensation is needed. Cite "~4600×/~2000×" only as per-public-call (Declarative-mode) numbers, alongside the amortized ~40× endpoint.
- **real-router's matcher is O(depth) but the LIGHTEST — it WINS the deep matcher in every cohort** (0.6 → 2.8 µs at depth 90; the trie walks d levels). TanStack is **also O(depth)** (~5 → 70 µs @90) — the earlier "TanStack O(1) flat ~1 µs" was a **matcher-bench bug**: `tanstack buildDeep` closed over a mutated `let parent` (late-binding → all 90 levels parented to the last), so the tree never built and `matchRoutes` fuzzy-matched to `/deep` (2 matches) at any depth → a false O(1). Found by the independent audit (C9); fixed 07-16 (per-iteration `const` capture + a depth-assert gate rejecting a match that doesn't reach depth d). Corrected: real-router (2.8 µs) beats TanStack (~70 µs) **~25×** at depth 90 → **no real deep-matcher lag exists** — real-router has the best measurable deep matcher of all.
- **vue-router** is µs-competitive (O(depth), 4.7 µs @90). **solid-router (272 µs) and sv-router (200 µs)** are O(depth) with heavy constants — real-router wins their matcher **97× / 72×**. So the browser svelte "rr loses deep +56%" was sv-router's lighter **compiled render**, not its matcher (rr's matcher wins 72×).
- **angular-router — deep HOLDOUT.** The recognizer's recursive nested descent + per-level snapshot/guard work can't be faithfully isolated headless (unlike the flat wide scan). Its deep card keeps the browser full-nav (O(depth), ~5.5 ms @90 vs rr ~1.6 — rr wins there). mateo (svelte) is a holdout for the same reason as wide.
- **Deck:** deep-config now reads the isolated matcher (log µs, uniform with wide-config) for react/vue/solid/svelte; angular falls back to the browser card. Deep matches are µs–ms (not sub-µs like wide), so the runner uses a low iteration floor for the deep sweep.

### table-heap, back-forward — `SCALE-FLOOR` / `FRAMEWORK-NATIVE` → `STRUCTURAL`

- **table-heap** (route-table memory) — **decomposed 2026-07-16 (measured, `node --expose-gc` retained-heap probe):** real-router's router heap scales as `fixed 0.16 MB [O(1): FSM + sources + state] + ~650 B/route [O(routes): route-tree + trie]`. At 10k routes the **O(routes) route-tree + trie is 6.87 MB = 98 % of the router heap** (7.0 MB); the fixed machinery is 2 %, non-scaling. So the `SCALE-FLOOR` cause is **confirmed — it is the eager trie + route-tree** (the price of O(1) *wide* matching + the full pipeline), not the FSM/sources/state. sv-router's compiler-native / lazy structure stores less per route (its lighter 2.3 MB page). (deep-config's matcher is measured separately — see above.)
- **table-heap @100 (react/vue small-N)** — the +5.4% / +9.5% @100 margins are **cross-scenario corroborated** (Ф3-audit 07-16): cold-start `jsHeapMB@10` shows the same-sign per-route overhead (react +6.0%, vue +13.2%) at an independent load point, 2.7–4.7× above the ±2% cross-session heap band — so the small-N table-heap lag is a real per-route footprint, not measurement noise. Same `SCALE-FLOOR` mechanism as the @10k decomposition, one order of magnitude down. **⚠ Corrected (audit 07-18, K1): NOT a per-route footprint** — the corroborated same-sign margin is real as an *absolute*, but on the growth axis (Δ table@100 − cold-start@10, same app, same post-GC read) rr adds **46 KB**/+90 routes vs react-router **54** / vue-router **110** — rr's per-route growth is the lightest of the three; the @100 lag lives in the **fixed engine statics** (the O(1) machinery the @10k decomposition prices at 0.16 MB), not in per-route cost. At @100 the route table is ~29% of rr's router heap (98% is the @10k asymptote), and ~95–99% of the deck's shown absolute is framework shell + engine statics (the deck's "just to hold its routes" caption is flagged — audit K1).
- **back-forward** (+4%, svelte): real-router's back/forward replay is ~0.206 **wall** on both svelte and solid — a *core* path cost; sv-router ~8 µs lighter framework-native. (Wall-only: `navMsTask` diverges — svelte 0.116 vs solid 0.098.) Tiny, ~floor.

---

## Deck-shape artifacts (sub-ms wiggles — non-substantive)

Reviewed 2026-07-16 (deck walk-through); react @4 profiled 2026-07-17. Four sub-ms deck
curves show visible wiggles that are **measurement shape, not router behavior** — logged
so the deck's "waves" aren't re-chased. The first three are rr **WINS** in rr's own curve;
the fourth (react search-param @4) is a bump in the **competitor's** (react-router) curve.

- **solid search-param @32 (0.296 ms)** — a lone point above trend (@16 0.167 → @32
  0.296 → @64 0.199). rme 5.7% (tight), yet **@32 > @64 is non-physical** (32 params
  cannot cost more than 64 doing the same O(count) read). A session-systematic
  per-position blip (V8 tier-up / GC on the 6th sweep slot), which the deck's
  Catmull-Rom smoothing inflates into a "wave" over @16–@64. ~0.1 ms over trend.
- **svelte active-links @64 (0.112 ms)** — bump above @32 (0.085) and @128 (0.082).
  rme 1.3% (very tight) but **@64 > @128 is non-physical**. Same class: a ~30 µs
  per-position blip on an 80–110 µs curve, smoothing-amplified into the hump. rr wins
  (0.101 @256 vs sv-router 0.37; per-slot tier-up/GC attribution untested).
- **react search-param @4 — react-router bump (0.454 ms vs ~0.27 neighbours)** — lone
  point above trend (@2 0.27 → @4 **0.45** → @8 0.27); **@4 > @8 is non-physical** on the
  same O(count) read. In the **competitor** curve (react-router), in an rr **loss** cell.
  **Profiled 2026-07-17** (CDP CPU profile, `keepNames` build, `scratchpad/profile-sp4.mjs`):
  @4 and @8 navs profile **structurally identical** — `pushState` + route match + react
  render, **no @4-specific hot function** → the +0.18 ms is not distinct work. Warm
  long-lived realm: @4 = 0.22 ms (no bump); the `keepNames` build has no bump at all →
  **code-shape-sensitive = V8 JIT-tiering artifact of the scenario's fresh-context
  measurement**, not a react-router cost at 4 params. Confidence: **profile-proven** (no
  hot path) + steady-state-normal; exact opt/deopt event **inferred, not traced** (a clean
  sub-ms timing re-repro needs a quiet machine — this one was run under load). Does not
  touch rr's standing here (both eager, sub-ms; rr's 🔴 is the @256 immutable-state floor —
  see the react search-param matrix row).
- **First-point bump on per-point-reload sweeps (wide @4 / nested @1 / active @4) —
  NOT cross-engine-uniform (audit 07-18, K10).** The residual first-executed-point
  cold tail survives `WARMUP_NAVS=6` and is engine-dependent: spread ×1.00–2.20 and
  in BOTH directions — nested: solid-router 1.30 (larger than any rr point),
  rr 1.08–1.24, tanstack 1.12–1.13; wide: sv-router **2.20** (the dataset max — a
  competitor), tanstack-react 1.48, rr 1.21–1.69; vue-router ~1.0. rr merely shows
  it consistently (5/5 cohorts) because its curves are flat. Artifact-hood proven
  without a live run: each engine violates its own monotone bound (rr nested @1
  0.108 > @2 0.093 on a strictly lighter workload), and the one-realm search-param
  control (p0/p1 0.83–1.16 for ALL engines) shows removing the per-point reload
  collapses the class. Consequences: svelte nested @1's near-r closeness is
  artifact-inflated (bound-corrected ≈ wash — the deck's "one crossover in the
  suite" blurb is unsupported); svelte active @4 y may hide a real g
  (bound-corrected ≈ 1.118 at the 1.12 threshold); browser wide p0/p1 must not be
  read as behavior; all other cohorts' classes hold with 1.6–4.9× margin. The
  in-code comment "accepted, cross-engine-uniform artifact"
  (`search-param-scaling.mjs:23-25`) is empirically false. Fix: sacrificial first
  episode per sweep (recipe in the 07-18 audit report); do NOT carry the "biased
  against rr" framing — in solid nested the artifact *flatters* rr.
- **Why tight rme is still an artifact:** rme is the run-to-run spread of the *median*;
  a per-position systematic offset (the same sweep slot every interleaved round) does
  not widen it. The tell is **non-monotonicity on a monotone workload**, not variance —
  and deck smoothing turns one such point into a visible wave. Only *monotonic* rises
  are substantive (e.g. svelte search-param @256 — see the react search-param entry).

---

## How to add an entry

When a new investigation pins a cause:
1. Add a row to the **Summary matrix** (cohort, scenario, margin, cause class, confidence, verdict).
2. If A/B-proven or a notable trace, add a **Detailed** subsection with: the numbers (median + RME + n), the A/B recipe/result or the code-trace (`file:line`), the root cause in one paragraph, and the verdict.
3. Cite the issue/PR if one exists. Keep `inferred` entries clearly marked until an A/B upgrades them.
4. This file is benchmark infra → commit directly to `master`, no changeset.

**A/B recipe (reusable):** build+serve+measure a variant app dir with the harness's `measure()` (no `writeCell` → never contaminates `results/`); run OLD/NEW/OLD/NEW interleaved to cancel drift; the win threshold is the competitor's *same-session* median (absolutes drift ~1 quantum between sessions). Sub-ms verdicts require this — never cross-session.
