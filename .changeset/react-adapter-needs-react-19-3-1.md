---
"@real-router/react": minor
---

The adapter needs React 19.3.1 or later (#3494)

**Breaking Change:** the peer dependencies are `react` and `react-dom` `>=19.3.1`, `@types/react` and `@types/react-dom` `>=19.3.0`, where all four were `>=18.0.0`. The entries for React before 19.2, `@real-router/react/legacy` and `@real-router/react/legacy/ssr`, are gone.

**Migration:** follow the [upgrade guide of React](https://react.dev/blog/2024/04/25/react-19-upgrade-guide). What came from `@real-router/react/legacy` comes from `@real-router/react`, and what came from `@real-router/react/legacy/ssr` from `@real-router/react/ssr`, each under the name it had. With an earlier React npm refuses the install, pnpm and Bun warn. An application that stays on one keeps `@real-router/react` 0.46.
