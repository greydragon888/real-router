---
"@real-router/persistent-params-plugin": minor
---

Declare the tracked params on every root path (#3165)

The plugin wrote its params into the root path once, when it was registered. In three orders the router lost the declaration of a tracked param:

- on a clone of a router that tracks one param. `createRequestScope` of `@real-router/ssr-utils` and `startServerRouter` of `@real-router/angular` make such a clone for each request;
- when the root path declares a name of its own before the plugin comes, such as `?debug`. The router lost `debug` as well;
- when a `setRootPath("/app")` follows the plugin.

There `queryParamsMode: "default"` dropped the param from the state and from every URL, `"strict"` opened no page for a URL with the param, and `"loose"` printed it after the params of the route. Each root path takes the params now, in any order and on a running router too.

Two more things work now:

- Removing the plugin leaves the root path that you set last. It put back the one from before the plugin.
- A root path that binds the param as a slot, such as `/:lang` set before the plugin, opens its pages. The router refused them.

**Breaking Change:**

- With the plugin, `getRootPath()` answers your root path alone: `""`, where it answered `?lang`. So `setRootPath(getRootPath() + "&debug")` puts `/&debug` in front of every URL. Write `setRootPath("?debug")`: the plugin adds its params to it.
- In the three orders above the router refuses what it refuses on any other router with the plugin:
  - a tracked param in `params` or in `defaultParams`. Pass it in `search`, and give its default in `defaultSearch`;
  - a redirect from a path that binds the param, such as `/:lang/home`, to a route without it. Move the value to `search` in the `decodeParams` of the redirect.

  So under a root path like `?debug`, `usePlugin` throws `Failed to initialize` when a route of the table has such a `defaultParams` or is such a redirect.

- Update `@real-router/core` together with the plugin. Over an older core `usePlugin` throws `Invalid method: "setRootPath"`.
