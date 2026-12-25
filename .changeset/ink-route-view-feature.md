---
"@real-router/react": minor
---

`/ink` exports `RouteView`, `useRouteEnter` and `useRouteExit`, and requires Ink 8 (#3101)

They are the ones of the main entry, with their types: `Match`, `Self`, `NotFound`, `fallback` and `keepAlive` work in a terminal. With `keepAlive` a page keeps its state while another one is on the screen, and while hidden it prints nothing, hears no key and holds no Tab stop. Ink's focus is not part of that state: `focus(id)` of Ink's `useFocusManager`, called from `useRouteEnter`, gives it back.

**Breaking Change:** the optional peer dependency `ink` is `>=8.0.0`; it was `>=7.0.0`. npm refuses Ink 7 beside this version with `ERESOLVE`. Under Ink 7 an element that a page hides with `display="none"` is printed when `keepAlive` shows the page again.

**Migration:** Ink 8 itself requires React 19.3. An application that installs `react-dom` too takes the same version of it.

```bash
npm install ink@^8 react@^19.3
```

Ink 8 has [breaking changes of its own](https://github.com/vadimdemedes/ink/releases/tag/v8.0.0): `minWidth` and `maxWidth` of `<Box>` take numbers only, `useInput` no longer receives terminal control sequences it does not recognize, and `stdin`, `stdout` and `stderr` are typed as generic Node.js streams.
