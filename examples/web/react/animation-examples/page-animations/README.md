# React Page Animations Example

Distributed per-page route-animation recipe: each page mounts the
`useRouteAnimation(ref, { entryClass, exitClass })` hook in its own component. The hook stands on `useRouteExit` and `useRouteEnter` from `@real-router/react`, which hear the router for as long as the page is mounted. It is route-agnostic — pages declare their own class names.

This is the third first-class animation example in the monorepo, alongside `view-transitions/` (browser VT API), `route-animations/` (centralised hooks), and `motion-animations/` (library-driven via `motion`).

## Four approaches at a glance

|                                        | `view-transitions/`        | `route-animations/`              | `page-animations/` (this)           | `motion-animations/`               |
| -------------------------------------- | -------------------------- | -------------------------------- | ----------------------------------- | ---------------------------------- |
| Mechanism                              | `document.startViewTransition` | Centralised hooks + DOM markers  | Per-page `useRouteAnimation` hook   | `<AnimatePresence>` from `motion`  |
| Router coordination                    | Promise blocks pipeline    | Promise blocks pipeline          | Promise blocks pipeline             | Promise blocks pipeline (via onExitComplete) |
| Where animation logic lives            | One CSS file               | Three hooks in `App`             | Each page component                 | App.tsx + inner motion-components  |
| Boilerplate per new route              | None (CSS only)            | Add `data-route-root` attribute  | Add ref + `useRouteAnimation` call  | None (single page-level transition) |
| Cross-route hero morph                 | Free (matching VT names)   | Manual WAAPI (`useHeroMorph`)    | Needs shared state (Context / module var) | Free (`layoutId` prop)             |
| List FLIP with ghost exits             | Free                       | Implemented (`useListFlip`)      | Local FLIP via view-local hook      | Free (`<motion.li layout>`)        |
| Persistent-shell crossfade             | Free                       | Achievable via marker placement  | Out of scope (no nested shell)      | Out of scope (no shell)            |
| External dependency                    | None                       | None                             | None                                | `motion` (~38 KB min+gzip, ~18 KB more on demand) |
| Browser support                        | Chromium 111+ / Safari 18+ / Firefox 144+ | Every browser with WAAPI         | Every browser with CSS animations + WAAPI | Every browser with WAAPI           |

Pick `page-animations/` if your animations are entry / exit per page with no cross-route coordination, and you prefer animation logic next to the page that owns it.

## What it covers

- **Per-page distribution**: each page subscribes to the router from its own `useRouteExit` + `useRouteEnter` (called inside `useRouteAnimation`). The subscription ends when the page unmounts and starts again when it mounts.
- **Entry + exit per page**: the exit handler returns a `Promise` that resolves when the `finished` promises of `Element.getAnimations()` settle; the router awaits it. `useRouteEnter` adds the entry class once the new page has mounted.
- **Per-page choice**: `Products` uses slide-in / slide-out, everything else fades. The hook does not care — pages pass their own class names.
- **`skipSameRoute` guard**: query-only navigations (sort / filter on the same route) skip the animation. Without this, every filter click would re-fade the whole page.
- **Skip-initial entry**: `useRouteEnter` requires a `previousRoute` in its context, so initial-load mounts do not trigger entry animations. Reload shows pages immediately.
- **Reduced-motion fast-path**: under `prefers-reduced-motion: reduce` the keyframes collapse to `animation: none`, `getAnimations()` returns `[]`, and `Promise.allSettled([])` resolves at once.
- **List FLIP via view-local hook**: `useListFlip` compares the list with a snapshot of the previous commit in a `useLayoutEffect`, so a sort or a filter on the same route animates it. Survivors translate, newcomers fade in, removed items fade out via `outerHTML`-reconstructed ghosts pinned at their last-known rect.

## What it does NOT cover

- **Hero morph between pages**: source rect is captured in page A's hook, but page B's hook has no access to that closure. Bridging requires module-level state, Context, or a custom event bus. See `route-animations/`'s `useHeroMorph` for that pattern.
- **Persistent-shell static regions**: every page here is a leaf, and nothing wraps `products` and `products.detail`. The listener of a shell around them would also fire on a navigation between the two.

For either of those, use `route-animations/` (centralised hooks) or `view-transitions/` (browser API).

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

## How it works

```
click /about
  │
  ├─ router.subscribeLeave fires (via Home's useRouteAnimation -> useRouteExit) →
  │   Home's leave handler:
  │     1. ref.current.classList.add('fade-out')
  │     2. ref.current.getBoundingClientRect()  (force style flush — see below)
  │     3. await Promise.allSettled(getAnimations().map(a => a.finished))
  │
  ├─ router awaits Home's Promise → CSS @keyframes plays on Home's wrapper
  │
  ├─ all wrapper animations finish → Promise resolves → router unblocks
  │
  ├─ Activation guards → setState → TRANSITION_SUCCESS
  │
  ├─ Home unmounts (useRouteExit ends its subscription),
  │   About mounts
  │
  └─ About's useRouteEnter handler fires (skip-initial: only because
     previousRoute is defined this time) →
      1. ref.current.classList.add('fade-in')
      2. animationend (filtered to event.target === wrapper) → remove class
```

**Entry plays on `useRouteEnter`, not on `router.subscribe`.** The subscribe path has a fundamental race in the distributed model: `router.subscribe` fires synchronously when the router commits the new state, but the new page's `useEffect` runs only AFTER React commits the new DOM — strictly later. The subscribe event arrives before any subscriber on the new page exists, so an entry animation wired through `router.subscribe` would never play. `useRouteEnter` has no such race: it runs in an effect of the mounted page and takes `route` / `previousRoute` from `useRoute()`, so its handler gets the navigation that brought the page. Skip-initial is built in.

**`element.getBoundingClientRect()` after `classList.add`.** Browsers lazily compute style. A class added then quickly observed (or removed by something else) without an intervening style read can have its animation skipped entirely — `getAnimations()` returns `[]` and our Promise resolves at once, the router commits without waiting. Reading `getBoundingClientRect()` is the canonical no-op trigger that forces style recalc, guaranteeing the animation is actually registered before we await it.

**Why `getAnimations()` instead of `animationend`.** `animationend` bubbles up from descendants — `shared/styles.css` has a `fadeIn` keyframe on `a.active`, for example, and link clicks fire animationend events that would resolve our exit Promise prematurely. `Element.getAnimations()` is scoped to that element only.

## The hook

`src/use-route-animation.ts`. Two parts:

1. **Entry** via `useRouteEnter` from `@real-router/react`. Fires at the page's mount and on each later navigation while it stays mounted (skip-initial built in). Adds the entry class, attaches an `animationend` listener filtered to events whose target is the wrapper itself, removes the class when the wrapper's animation finishes.
2. **Exit** via `useRouteExit` from `@real-router/react`. Returns a Promise the router awaits. Uses `Element.getAnimations()` + `.finished` (scoped to the element) plus `getBoundingClientRect()` to force style flush so the animation is actually registered before we wait on it.

Both skip a navigation that stays on the same route name, unless the page passes `skipSameRoute: false`.

## Known limits

- **A kept page replays its entry.** Under `<RouteView.Match keepAlive>` a page stays in the document while it is hidden, and React runs its effects again when it is shown. So `useRouteEnter` fires on each return, as it does after a remount, and the entry plays.
- **Two pages mounted at once** (e.g. layout that renders multiple `RouteView`s) means each animates independently — both fade out on leave, both fade in on mount. Either dedupe via component composition or fall back to `route-animations/` (centralised) for that scope.
- **No cross-route coordination.** Hero morph requires shared state outside the hook. `route-animations/`'s `useHeroMorph` does it by hand, `motion-animations/` with a library. The wiki page [Routing Animations](https://github.com/greydragon888/real-router/wiki/Routing-Animations) compares the four approaches.
