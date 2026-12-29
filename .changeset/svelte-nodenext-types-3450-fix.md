---
"@real-router/svelte": patch
---

The types hold under `moduleResolution: "nodenext"`, and webpack and Rspack find every module of the package (#3450)

The files of the package imported one another without a file extension, which the resolution of ES modules requires.

- Under `node16` and `nodenext` TypeScript lost every type of the package's own: a composable was `any`, a component took any props, and with `skipLibCheck: true` no error named the cause. The types are the same as under `bundler` now.
- Code that passed only because of that may get the error it gets under `bundler`. Correct code can get one too: a library with `declaration: true` that exports `const MyLink = Link`, or a wrapper such as `() => useRouteUtils()`, and writes no type for it may get TS2883 or TS4023. Write the type, `typeof Link` or `ReturnType<typeof useRouteUtils>`. A re-export needs none.
- webpack and Rspack did not find the modules unless a rule set `fullySpecified: false` for the `.js` files of the package. The rule is not needed any more.
