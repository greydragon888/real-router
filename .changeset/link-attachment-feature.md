---
"@real-router/svelte": minor
---

Replace `createLinkAction()` with the attachment `link`: `{@attach link({ name: "home" })}` (#3426)

Svelte 5.62 deprecated actions, so the compiler and `svelte-check` warned `action_deprecated` at every `use:link` of an application. `link` makes an element of your own a link without the warning.

**BREAKING CHANGE:** `createLinkAction` and `LinkActionParams` are removed, and the minimum Svelte version is 5.29.0, the first with `{@attach}`. `LinkAttachmentParams` has the shape of `LinkActionParams`. To migrate:

```diff
 <script>
-  import { createLinkAction } from "@real-router/svelte";
-
-  const link = createLinkAction();
+  import { link } from "@real-router/svelte";
 </script>

-<button use:link={{ name: "home" }}>Home</button>
+<button {@attach link({ name: "home" })}>Home</button>
```

Pass the parameters themselves. A function that returns them, the form `fromAction` takes, passes the type check, and the link then opens nothing.

- **A link opens its route in the router of the nearest `<RouterProvider>` above the element**, as `<Link>` does. `createLinkAction()` took the provider above the component that called it: with a `<RouterProvider>` in that component the link navigated the router further out, and in the root component the factory threw.
- **A link can be switched off**, `{@attach canOpen && link({ … })}`. The `role` and the `tabindex` that it gave the element go with it.
- **A link can go on a component** that passes its props on to an element: `<Button {@attach link({ … })}>`.

Which click or Enter opens the route, and which handler calls it off, stays the same.
