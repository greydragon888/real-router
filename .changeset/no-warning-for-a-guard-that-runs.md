---
"@real-router/core": patch
---

Do not call a guard ignored where it runs (#3381)

A route with `forwardTo` and a guard, `canActivate` or `canDeactivate`, logged that the guard "will be ignored", and advised to move it to the target route. With routes below it the guard does run: for each of them, and so for a target among them.

```ts
{
  name: "account",
  path: "/account",
  forwardTo: "account.orders",
  canActivate: requireAuth, // guards both pages below
  children: [
    { name: "orders", path: "/orders" },
    { name: "settings", path: "/settings" },
  ],
}
```

Moved to `account.orders`, as the warning advised, the guard leaves `account.settings` open. The warning stays for a route with no children, where the guard has no page to guard.
