# React Async Guards Example

Demonstrates async route guards with progress bar and AbortController cancellation.

## What it covers

- `canActivate` returning `Promise<boolean>` — 500ms cart check on `/checkout`
- `canDeactivate` answering a boolean — confirm dialog on `/editor` when unsaved; a Back onto an unknown URL asks it too, and that ask cannot wait for a promise
- `useRouterTransition()` — progress bar during async guard execution; [rx](../rx) builds the same bar from the router's `events$`, outside a component
- AbortController cancellation — second navigation auto-aborts the first in-flight guard

## Run

```bash
pnpm install
pnpm dev
```
