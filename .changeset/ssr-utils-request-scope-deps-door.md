---
"@real-router/ssr-utils": minor
---

`createRequestScope` hands `deps` to the router's door as it is, so it refuses the bags `createRouter` refuses (#2891)

- A `deps` that is not a plain object — `null`, a `Map`, an array, a class instance — throws the router's `TypeError` "dependencies must be a plain object", and one with an own getter throws "dependencies cannot contain getters", before a clone is built or a listener is added. With `validation-plugin` on the base router, the `TypeError` is the plugin's: "Invalid dependencies: expected plain object or undefined" and "Getters not allowed in dependencies".
- Before, the bag was spread into a fresh object first: `null` counted as no bag, a `Map` lost every dependency, an array or a class instance arrived as its own enumerable fields, and a getter was read.

**Breaking Change:** `createRequestScope(request, base, deps)` throws for a `deps` that is not a plain object or that has an own getter.

**Migration:** pass a plain object of values, or `undefined` for none.

```diff
- createRequestScope(req, baseRouter, maybeDeps); // null when there are none
+ createRequestScope(req, baseRouter, maybeDeps ?? undefined);

- createRequestScope(req, baseRouter, depsMap);
+ createRequestScope(req, baseRouter, Object.fromEntries(depsMap));

- createRequestScope(req, baseRouter, new RequestDeps(req));
+ createRequestScope(req, baseRouter, { ...new RequestDeps(req) });

- createRequestScope(req, baseRouter, { get currentUser() { return readUser(req); } });
+ createRequestScope(req, baseRouter, { currentUser: readUser(req) });
```
