# Invariants

> Property-based invariants verified via [fast-check](https://fast-check.dev/). See `tests/property/` for implementations.

## Hook Dispatch — onEnter

| #   | Invariant                                               | Description                                                                                                                                                                                  |
| --- | ------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | `onEnter` fires when a route becomes active             | Navigating to a new route calls `onEnter` on the target route exactly once. Confirms that activation is detected for arbitrary route transitions.                                            |
| 2   | `onEnter` does not fire when the route is already active | When the same route is navigated to with different params, `onEnter` is not called. Prevents false re-activation on param-only changes.                                                      |
| 3   | `onEnter` receives correct states                       | The `toState` argument matches the entered route name, and `fromState` matches the route being left. Verifies hook arguments are not swapped or corrupted across arbitrary transitions.       |

## Hook Dispatch — onLeave

| #   | Invariant                                               | Description                                                                                                                                                                                  |
| --- | ------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | `onLeave` fires once per committed departure (#2691)    | Over any sequence of navigation attempts — committed, refused by `canActivate`, failed by a throwing guard, or cancelled while an async guard is pending — the `onLeave` calls equal the departures core commits, in order, as `router.subscribe` reports them. A navigation that does not commit calls no `onLeave`. |
| 2   | `onLeave` does not fire on initial start                | `router.start()` has no previous route, so `onLeave` is never called. Prevents phantom leave events during initialization.                                                                   |
| 3   | `onLeave` receives correct states                       | The `fromState` argument matches the route being left. Verifies hook arguments reflect the actual transition for arbitrary source routes.                                                     |

## Hook Dispatch — onStay

| #   | Invariant                                               | Description                                                                                                                                                                                  |
| --- | ------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | `onStay` fires when params change on the same route     | Navigating to the same route with different params calls `onStay` exactly once. Confirms that same-route param changes are correctly classified as "stay" events.                             |
| 2   | `onStay` does not fire when route changes               | Navigating to a different route does not call `onStay`. Prevents false stay events on cross-route transitions.                                                                               |

## Hook Dispatch — onNavigate

| #   | Invariant                                                       | Description                                                                                                                                                                                  |
| --- | --------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | `onNavigate` fires on entry regardless of `onEnter`             | Navigating to a target that declares `onNavigate` calls it exactly once on entry. Fires alongside `onEnter` when both are defined — hooks are orthogonal.                                    |
| 2   | `onNavigate` fires on param-change regardless of `onStay`       | Navigating to the same route with different params calls `onNavigate` exactly once. Fires alongside `onStay` when both are defined — hooks are orthogonal.                                   |
| 3   | `onEnter` and `onNavigate` both fire on entry when both defined | Each hook fires based on its own condition — declaring `onEnter` does not silence `onNavigate`. Enables hybrid declarations (entry-specific setup + shared navigation logic).               |
| 4   | `onStay` and `onNavigate` both fire on param-change when both defined | Each hook fires based on its own condition — declaring `onStay` does not silence `onNavigate`. Enables hybrid declarations (stay-specific update + shared navigation logic).             |
| 5   | Orthogonality survives a throwing sibling hook (#798)          | A throwing `onEnter`/`onStay` does not swallow `onNavigate` of the same transition — each hook is invoked with per-hook exception isolation, and the error goes to the router's logger. Closes the invariant-generator gap: prior generators never threw, so intra-plugin swallowing went undetected. |
| 6   | Orthogonality survives a throwing sibling hook FACTORY (#1222) | A throwing `onEnter`/`onStay` **factory** (a compile-throw, one seam earlier than the #798 body throw) does not swallow `onNavigate` either — `compileHook` runs inside the same per-hook isolation, so the factory throw goes to the router's logger as a body throw does and the sibling still fires. |

## Hook Ordering

| #   | Invariant                                               | Description                                                                                                                                                                                  |
| --- | ------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | `onLeave` fires before `onEnter`                        | When both hooks are defined, `onLeave` always precedes `onEnter` in the call order. Both run in the same `onTransitionSuccess` handler, `onLeave` first. |

## Signals

| #   | Invariant                                               | Description                                                                                                                                                                                  |
| --- | ------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Each signal aborts exactly when its lifetime ends (#2692) | Over any sequence of navigation attempts — commits to another route, search changes and reloads on the same route, navigations refused by `canActivate`, failed by a throwing guard, or cancelled while an async guard is pending — `onEnter`'s signal is aborted iff a later commit left its route, and `onStay`'s, `onNavigate`'s and `onLeave`'s iff a later commit exists, as `router.subscribe` reports the commits. A navigation that does not commit aborts none. |
| 2   | `router.stop()` aborts every signal a hook was handed   | After any such sequence, `stop()` leaves no signal a hook received unaborted.                                                                                                                 |

## Error Sink

| #   | Invariant                                               | Description                                                                                                                                                                                  |
| --- | ------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | The logger sees exactly the failures that are not the hook's own abort (#2975) | Over any sequence of navigation attempts whose hooks return, throw or reject — with an error of their own, an `AbortError` that is not the signal's reason, the signal's reason, that reason as `cause`, or that reason at `cause.cause` — the router's `logger.error` receives each failure once, and no rejection with the signal's reason or with that reason as its `cause`. |

## Teardown

| #   | Invariant                                               | Description                                                                                                                                                                                  |
| --- | ------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Teardown removes all hooks                              | After `unsubscribe()`, no lifecycle hooks fire on subsequent navigations. Verifies that plugin teardown is complete and does not leak event listeners.                                        |

## Mutual Exclusion

| #   | Invariant                                               | Description                                                                                                                                                                                  |
| --- | ------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | `onEnter` and `onStay` are mutually exclusive           | For any successful transition, exactly one of `onEnter` or `onStay` fires — never both. Route change → `onEnter`; same route with param change → `onStay`.                                  |
| 2   | `onLeave` does not fire with `onStay`                   | Same-route navigation (param change) does not trigger `onLeave`. `onLeave` only fires when `toState.name !== fromState.name`.                                                                |

## Compilation

| #   | Invariant                                               | Description                                                                                                                                                                                  |
| --- | ------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Hook factory is invoked once per route+hook             | `compileHook` calls a factory that returns its hook once, and the compiled hook is reused across navigations to the same route until the route leaves the tree — a `remove`, a `replace` without it, a `clear` — or its config names another factory or none. |

## Test Files

| File                                          | Invariants | Category                                                     |
| --------------------------------------------- | ---------- | ------------------------------------------------------------ |
| `tests/property/lifecycle.properties.ts`      | 22         | onEnter dispatch, onLeave dispatch (incl. refused / cancelled navigations, #2691), onStay dispatch, onNavigate dispatch + orthogonality (incl. throwing-hook **and throwing-factory** isolation, #798 / #1222), signal lifetimes (#2692), error sink (#2975), ordering, teardown, mutual exclusion, compilation |
