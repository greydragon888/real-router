# Solid Motion Animations Example

Router-coordinated page transitions with [`motion`](https://motion.dev) (formerly Framer Motion). One hook, `src/use-page-transition.ts`, calls `animate()` from `motion/mini` at two moments of a navigation. `useRouteExit` fades the page out, and the router waits for that promise before it changes the URL and the page; `useRouteEnter` fades the next page in. URL and UI change together, as in `route-animations/` and `page-animations/`.

This is the fourth first-class animation example in the monorepo, alongside `view-transitions/` (browser VT API), `route-animations/` (centralised hooks + manual WAAPI), and `page-animations/` (distributed per-page hook).

## Four approaches at a glance

|                                      | `view-transitions/` | `route-animations/`           | `page-animations/`                | `motion-animations/` (this)        |
| ------------------------------------ | ------------------- | ----------------------------- | --------------------------------- | ---------------------------------- |
| Mechanism                            | `document.startViewTransition` | Centralised hooks + DOM markers | Per-page `useRouteAnimation` hook | `animate()` from `motion/mini`     |
| Where animation logic lives          | One CSS file + policy module | Three thin hooks in `App` | Each page component               | One hook, called in `App`          |
| Router coordination                  | Promise blocks pipeline | Promise blocks pipeline   | Promise blocks pipeline           | Promise blocks pipeline            |
| URL ↔ UI sync                        | Locked              | Locked                        | Locked                            | Locked                             |
| Cross-route hero morph               | Free (matching VT names) | Manual WAAPI (~110 LOC, `useHeroMorph`) | Out of scope (cross-page state) | Out of scope                       |
| List FLIP                            | Free                | Manual WAAPI (~230 LOC, `useListFlip`) | Local FLIP via `useListFlip` view-local hook | Out of scope                       |
| Browser support                      | Chromium 111+ / Safari 18+ / Firefox 144+ | Every browser with WAAPI | Every browser with CSS animations | Every browser with WAAPI           |
| External dependencies                | None                | None                          | None                              | `motion/mini` (~4 KB min+gzip)     |

Pick `motion-animations/` if you want page-level entry and exit animations from a library instead of hand-rolled CSS keyframes. It animates the page and nothing inside it. The React example of the same name also morphs the product cover and reorders the list, with `layoutId` and `layout` from `motion/react`. In Solid, `route-animations/` does both with WAAPI hooks of its own (`useHeroMorph`, `useListFlip`).

## What it covers

- **Page-level fade + slide** — the exit plays first (0.9 s), then the router commits, and the next page fades in.
- **Skip-initial** — `useRouteEnter` does not fire for the page the app opens on, so the heading is there at once after a reload.
- **Skip-same-route** — both hooks pass over a navigation that stays on its route, such as a change of `?sort=`.
- **Abort-safety** — a navigation that is called off aborts the `signal` of `useRouteExit`. The hook stops waiting, and the page comes back, unless the next navigation starts an exit of its own.
- **Reduced motion** — under `prefers-reduced-motion: reduce` the hook drops the slide and keeps the fade.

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

Every browser that supports the Web Animations API (`element.animate()`):

- Chrome / Edge / Opera (all current versions)
- Firefox (all current versions, including those without View Transitions)
- Safari 13.1+

## How it works

```
click /about
  │
  ├─ useRouteExit fires (router.subscribeLeave) →
  │     animate(page, { opacity: 0, transform: "translateX(-20px)" })
  │     the handler's promise holds the router
  │
  ├─ the exit plays (0.9 s); RouteView still shows Home
  │
  ├─ the promise resolves → activation guards → TRANSITION_SUCCESS
  │     browser-plugin pushes /about to history (the URL changes here)
  │     RouteView renders About, still transparent
  │
  └─ useRouteEnter fires →
        animate(page, { opacity: [0, 1], transform: ["translateX(20px)", "none"] })
```

What moves is one `<div>` around the `RouteView`. It stays on the page, and its content changes while it is transparent.

## The infrastructure

`src/App.tsx`:
- `<div ref={page}>` around the outer `<RouteView>`
- One call of `usePageTransition(() => page)`

`src/use-page-transition.ts` (~60 LOC):
- `useRouteExit` starts the exit and returns the promise that the router waits for
- `useRouteEnter` starts the entry, unless the page is leaving already: one that sends the visitor on as it opens

`src/main.tsx` mounts `<RouterProvider router={router}>` and installs nothing for the animations.

## Known limits

- **Single page-level transition.** All routes share it. For keyframes per page, use `page-animations/`'s `useRouteAnimation` hook.
- **Reduced motion still takes the time of the fade.** The router waits for the opacity exit. To make it instant, set the duration to 0 there.
