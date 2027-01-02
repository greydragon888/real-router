---
"@real-router/core": minor
---

Let a plugin intercept `setRootPath` (#3165)

`addInterceptor` of `PluginApi` takes `"setRootPath"`. So a plugin can add a part of its own to every root path, the ones that the application sets later included:

```ts
const tenantPlugin: PluginFactory = (router) => {
  const api = getPluginApi(router);

  api.addInterceptor("setRootPath", (next, rootPath) =>
    next(`/acme${rootPath}`),
  );
  // An interceptor acts on a call, so set the current root path through it.
  api.setRootPath(api.getRootPath());

  return {};
};

router.usePlugin(tenantPlugin);
getPluginApi(router).setRootPath("/app"); // the routes stand under /acme/app
getPluginApi(router).getRootPath(); // "/app"
```

- Add the interceptor in the factory of a plugin, as here. A clone runs the factories of its base again, and an interceptor added in another way is not on the clone.
- To take the part off, remove the interceptor and call `setRootPath(getRootPath())` once more.
- `getRootPath()` answers the root path that was set, without what interceptors add to it, on a clone too.
- The `rootPath` event of `subscribeChanges` carries the root path that the routes stand under, the added parts included.
- A `setRootPath` that leaves the routes where they stand rebuilds nothing.

**Breaking Change:**

- Code that lists every key of `InterceptableMethodMap`, such as a `Record` over them or a `switch` that ends in `never`, needs `setRootPath` to compile.
- During a navigation, core asks a check at `setRootPath:entry` before it refuses to move the routes. So with `@real-router/validation-plugin` a root path that is no string throws `rootPath must be a string` there. For an array the call answered `false`.
