# Preact Motion Animations Example

Router-coordinated route animations via [`motion`](https://motion.dev) (formerly Framer Motion, v12+). `<AnimatePresence mode="wait">` in `App.tsx` wraps a single page-level `<motion.div>` and gets no child while the router leaves the page, which starts the exit of that `<motion.div>`. The router blocks until the page has left the screen — URL and UI stay in lock-step, identical semantics to `route-animations/` and `page-animations/`.

This is the fourth first-class animation example in the monorepo, alongside `view-transitions/` (browser VT API), `route-animations/` (centralised hooks + manual WAAPI), and `page-animations/` (distributed per-page hook).

## Four approaches at a glance

|                                      | `view-transitions/` | `route-animations/`           | `page-animations/`                | `motion-animations/` (this)        |
| ------------------------------------ | ------------------- | ----------------------------- | --------------------------------- | ---------------------------------- |
| Mechanism                            | `document.startViewTransition` | Centralised hooks + DOM markers | Per-page `useRouteAnimation` hook | `<AnimatePresence>` from `motion`  |
| Where animation logic lives          | One CSS file        | Three hooks in `App`          | Each page component               | App.tsx + one coordination hook    |
| Router coordination                  | Promise blocks pipeline | Promise blocks pipeline   | Promise blocks pipeline           | Promise blocks pipeline (via the `ref` of the page) |
| URL ↔ UI sync                        | Locked              | Locked                        | Locked                            | Locked                             |
| Cross-route hero morph               | Free (matching VT names) | Manual WAAPI (`useHeroMorph`) | Needs shared state                | **Free** (`layoutId` prop)         |
| List FLIP                            | Free                | Manual WAAPI (`useListFlip`)  | Local FLIP via view-local hook    | **Free** (`<motion.li layout>`)    |
| Browser support                      | Chromium 111+ / Safari 18+ / Firefox 144+ | Every browser with WAAPI | Every browser with CSS animations | Every browser with WAAPI          |
| External dependencies                | None                | None                          | None                              | `motion` (~38 KB min+gzip, ~18 KB more on demand) |
| Smallest code for hero morph         | ~3 lines CSS        | ~110 LOC hook                 | Out of scope                      | 2 props (`layoutId` × 2)           |

Pick `motion-animations/` if you want library-native ergonomics (declarative props for hero morph, list reorder, drag, gesture support) and prefer adding a polished animation library over hand-rolling DOM coordination. Same router-coordinated semantics as the other three — URL and UI stay synced.

## What it covers

- **Page-level fade + slide** via `<AnimatePresence mode="wait">` + `{!isLeaving && <motion.div …>}` — the exit plays in full, the router moves, and only then does the next page enter; `initial={false}` suppresses the first-mount animation so the heading is visible immediately on reload.
- **Hero morph (free)** — `layoutId="product-${id}"` on the thumbnail and the cover. Library caches layout info from the unmounting element and uses it as the start position for the new mount. Compare with the manual `getBoundingClientRect` + WAAPI machinery in `route-animations/`'s `useHeroMorph` hook (~110 LOC).
- **List reorder (free)** — `<motion.li layout>` runs FLIP automatically on parent re-render with reordered children. Stable `key={item.id}` is the only requirement.
- **Filter fade-in** — newly-visible items use `initial={{ opacity: 0 }}` + `animate={{ opacity: 1 }}` for entrance; library-respected `prefers-reduced-motion` collapses them to instant.
- **Reduced motion (global)** — `<MotionConfig reducedMotion="user">` in `main.tsx`. Library disables transform / layout animations site-wide while keeping opacity / backgroundColor active.
- **Skip-initial / skip-same-route / abort-safety** — same router invariants as the other three examples; the router rejects with SAME_STATES before it leaves the page, so `isLeaving` stays `false` and AnimatePresence sees no change.

## Run

```bash
pnpm install
pnpm dev
```

## Test

```bash
pnpm build
pnpm preview &
pnpm test:e2e
```

## Browser support

Every browser that runs CSS animations and supports the Web Animations API (`element.animate()`):

- Chrome / Edge / Opera (all current versions)
- Firefox (all current versions, including those without View Transitions)
- Safari 13.1+

For `prefers-reduced-motion`, the library degrades transform / layout animations to instant; opacity / backgroundColor still play (this matches the platform default for "reduce" mode where complete elimination would harm UX).

## How it works

```
click /about
  │
  ├─ router lets go of the page: isLeaveApproved (useRouterTransition) is true
  │   router.subscribeLeave listener fires (via useRouteExit) →
  │     return new Promise: resolve stored in ref
  │
  ├─ Preact rerenders: isLeaving is true, AnimatePresence gets no child
  │     the motion.div it had (Home, still the current route) → exit
  │
  ├─ exit animation plays (0.9s fade + slide-x)
  │
  ├─ AnimatePresence takes the motion.div off the screen
  │     its ref is called with null → resolves Promise → router unblocks
  │
  ├─ Activation guards → setState → TRANSITION_SUCCESS
  │   browser-plugin pushes /about to history (URL updates here)
  │   isLeaving is false again → Preact rerenders
  │
  └─ AnimatePresence mounts a new motion.div → RouteView reads route="about"
      → renders About content → entry animation plays
```

The trick: the `motion.div` goes **before** the router commits, so AnimatePresence plays the exit on a page that still shows the old route. Only once that page is off the screen does the router commit, and the next page enters.

A new `key` in place of `!isLeaving` starts the exit too, but it puts a second copy of the page being left on the screen. A page that sends the visitor on as it opens would do so again in that copy, and again in the next one.

This is router-coordinated, identical in spirit to `route-animations/` and `page-animations/` — `await router.navigate()` resolves only after the user can see the new route. URL and UI stay in lock-step.

## The infrastructure

`src/main.tsx` (~28 LOC):
- `<RouterProvider router={router}>` from `@real-router/preact`
- `<MotionConfig reducedMotion="user">` from `motion/react` — application-wide accessibility
- No `install*Policy(router)` call; library does not need router-level coordination

`src/App.tsx` (~75 LOC):
- `<AnimatePresence mode="wait" initial={false}>` wraps the `<RouteView>`
- Inside, unless `isLeaving`: a single `<motion.div ref={pageRef} initial animate exit transition>` — the page-level transition
- All routes share this transition; per-page customisation lives in inner motion-components (e.g. `ProductsList.tsx`'s `<motion.li layout>` + `<motion.span layoutId>` for hero morph)

`src/use-route-exit-coordination.ts` (~80 LOC, half of them comments):
- `isLeaving` comes from `useRouterTransition()`
- `useRouteExit` returns the Promise that the router waits for; `pageRef` resolves it

That's the entire infrastructure. ~190 LOC.

## Known limits

- **Single page-level transition.** All routes share the same `motion.div` `initial`/`animate`/`exit` props. For per-route customisation (different keyframes per page), drop the App-level wrapper and add per-page `<motion.div>` wrappers with their own `subscribeLeave` coordination — but then you lose `RouteView`'s built-in matching and have to roll your own (or use `page-animations/`'s `useRouteAnimation` hook pattern).
- **`layoutId` requires a single `<AnimatePresence>` scope.** If you nest a second one (e.g. for a modal that lives independently), `layoutId` pairs across that boundary won't be tracked. Use `<LayoutGroup id="...">` to namespace.
- **Bundle size.** `motion` adds ~38 KB min+gzip at start, and ~18 KB more once the first `layout` or `layoutId` element mounts — significant for an animation example, expected if you already use the library elsewhere.
- **Reduced-motion still blocks router on opacity exit.** `MotionConfig reducedMotion="user"` suppresses transform / layout animations only; opacity 0 → 1 still plays full duration. Router blocks for that duration. To make reduced-motion truly instant, set transition `duration: 0` when `useReducedMotion()` returns true.
