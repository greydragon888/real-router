---
"@real-router/persistent-params-plugin": patch
---

Work with a core that has no `getUrlParams` (#2578)

Update this plugin together with `@real-router/core`. The plugin asked core for the path params of a route to tell what `{ lang: undefined }` in `params` means: remove the stored value, or reset the route's own `:lang` to its default. It asks whether the route has such a default now.

On a route below a splat named like the param, such as `/edit` under `/docs/*lang`, the `undefined` removes the stored value now. It removed nothing, although the URL of that route does not hold the splat.
