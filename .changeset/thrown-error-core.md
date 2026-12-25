---
"@real-router/core": minor
---

A failed navigation hands on what was thrown: a guard's error no longer arrives as `CANNOT_ACTIVATE` (#3088)

An error a guard throws or rejects with — an `AuthError`, the `TypeError` of a failed `fetch` — reached the caller, `onTransitionError` and `TRANSITION_ERROR` listeners as a `RouterError` coded `CANNOT_ACTIVATE` or `CANNOT_DEACTIVATE`, with its message but without its class and fields: a refusal and a crash read alike. They now receive the error itself. The two codes are the router's answer to a guard that does not answer `true`.

**Breaking Change:**

- A handler that takes `CANNOT_ACTIVATE` or `CANNOT_DEACTIVATE` for "a guard stopped this" no longer matches a guard that threw, and the thrown error carries no `segment`. To refuse, answer `false`; to refuse with a message or data, throw a `RouterError` with that code: its fields arrive, and nothing is logged. A `RouterError` with another code, your own or `ROUTE_NOT_FOUND`, keeps it, where it was re-coded.
- `err` of `onTransitionError` and of a `TRANSITION_ERROR` listener is typed `RouterError | Error`. Code that reads `err.code` without asking for the class, or declares the parameter as `RouterError`, stops compiling. Update the adapter, `@real-router/sources`, `@real-router/rx` and `@real-router/logger-plugin` along with core: their earlier versions still take the error for a `RouterError`.
- An error a guard throws is logged, as any error the router does not expect, a `RouterError` with a code of your own among them: `navigate()` writes `[router] Unexpected navigation error` whether or not the caller catches the rejection, `start()` writes `[router.start] Unexpected start error` only when nothing handles it.
- A thrown value that is not an `Error`, or that the router cannot read — a revoked `Proxy`, a `RouterError` whose `code` getter throws — arrives as the `cause` of an `Error`. The fields of a plain object a guard throws are on `error.cause`; they were copied onto the `RouterError`.
- `navigateToNotFound()` throws the error a synchronous `canDeactivate` guard throws and logs it as an error. It threw `CANNOT_DEACTIVATE` and logged a warning. A `RouterError` coded `TRANSITION_CANCELLED` comes out of it too, with no event and no line in the log.
- `onTransitionError` and `TRANSITION_ERROR` listeners also hear a navigation that fails before its transition starts, with `toState` `undefined`: a `forwardTo`, `encodeParams` or `default*` callback that throws, a missing path param, `navigateToDefault()` with no default route, among others.
- The `reason` on the `TRANSITION_CANCELLED` of a navigation whose synchronous guard redirected and then threw, and the `signal.reason` a `subscribeLeave` listener reads once the navigation fails, are the thrown error too. Both were the `RouterError`.

**Migration:**

```diff
+ import { errorCodes, RouterError } from "@real-router/core";

  // a guard that throws to refuse; `return false` refuses without a message
- if (!session) throw new AuthError("not signed in");
+ if (!session) {
+   throw new RouterError(errorCodes.CANNOT_ACTIVATE, { message: "not signed in" });
+ }

  // a plugin that reads the code
  onTransitionError: (toState, fromState, err) => {
-   report(err.code);
+   report(err instanceof RouterError ? err.code : err.name);
  },
```

Unchanged: a `RouterError` coded `TRANSITION_CANCELLED` that a guard throws cancels `navigate()` and `start()` quietly; a guard that rejects after its navigation was cancelled, as an aborted `fetch` does, leaves it `TRANSITION_CANCELLED`, and its error is not logged; a guard that lets out the refusal of another `navigate()` it awaited, a redirect's `SAME_STATES` for one, fails with `CANNOT_ACTIVATE` or `CANNOT_DEACTIVATE`; `canNavigateTo()` answers `false` for a guard that throws; what a `start` interceptor throws once `next()` has resolved, such as a loader's `Response`, reaches the caller as it is.
