---
"@real-router/core": minor
---

Refuse one path written twice with the message for two routes at one URL (#2577)

`add` and `replace` refused two routes with the same `path` under one parent with a message of their own. It is the message of `createRouter` now, which names both routes:

```ts
getRoutesApi(router).add([
  { name: "list", path: "/users" },
  { name: "people", path: "/users" },
]);
// was: [router.addRoute] Path "/users" is already defined
// now: [router] Duplicate route path: routes "list" and "people" resolve to the same URL, and only one of them would open. Give them distinct paths.
```

**Breaking Change:**

- Code that matches the old message needs the new one. Where the batch has another defect too, the error may be about that one, and may be a `TypeError`.
- `validateRoute` of `@real-router/core/validation` judges one definition and the routes nested in it. It does not look for the same name or path in the tree or in the batch any more: registration refuses both. It takes `(route, methodName, parentName)`: the parameters `rootNode`, `seenNames` and `seenPathsByParent` are gone.
