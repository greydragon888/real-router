# NavigationNamespace — the transition pipeline and cancellation

> **How to read this file.** It states what holds TODAY and points at the thing
> that enforces it; history lives in the issue, the changeset and
> `IMPLEMENTATION_NOTES.md`. Loaded on demand when Claude reads files in this
> directory — the package-level [CLAUDE.md](../../../CLAUDE.md) keeps only what
> every core task needs.

What happens between `navigate()` and a committed State, and what cancels it.
The DELIVERY half — `canonicalize` / `buildURL` / `materialize` — belongs to
[../../pipeline/CLAUDE.md](../../pipeline/CLAUDE.md); this file is the namespace
that drives it.

#Transition Pipeline

Guards run synchronously until one returns a Promise, then the pipeline switches
to async.

```
router.navigate(name, params, search, opts)
  ├── build target state · same-state check · liveness snapshot
  ├── FSM send(NAVIGATE) → action emits TRANSITION_START
  ├── IMMEDIATE PATH (!hasGuards && !suspendable):
  │     completeImmediate() → sendLeaveApprove + completeTransition
  │     the cancellation machinery is ABSENT here, not skipped — no controller,
  │     no liveness closure, no commit-gate, and the return is a bare State
  ├── Guard pipeline: deactivate (inner→outer) · LEAVE_APPROVE · activate (outer→inner)
  ├── SYNC PATH:  completeTransition() → send(COMPLETE) → commit + TRANSITION_SUCCESS
  └── ASYNC PATH: finishAsyncNavigation() → await → completeTransition()
```

On error at any step: `emitTransitionError()` → `Plugin.onTransitionError()` → the
promise rejects with a `RouterError`.

**Cached error fast paths.** `SAME_STATES` and `ROUTER_NOT_STARTED` return
pre-allocated rejections, frozen because under the platform `Promise` every
router returns the same ones; `lockSharedError` locks the fields core wrote on
their errors and leaves each error extensible.
⚑ **No `RouterError` core hands out is frozen** (#2775): Node's `fetch` and
Bluebird's long stack traces write into an error they handle, and core aborts
signals and rejects promises with its errors. `markThrownError` records an
error as one core built — the record `navigationEnds.ts` reads — and freezes
nothing. `thrown-error-open-authority-2775.test.ts` holds that no call closes
a `RouterError` and that every shared one is locked. `freezeThrownError` stays
on `@real-router/core/utils` as a no-op: plugin releases already published
import it, under peer ranges that admit this core. Internal rule: **never mutate
a caught error you do not own** — `rethrowAsRouterError` re-codes a copy.

**`navigateToNotFound()` bypasses the pipeline, but not the machine and not the
guards.** It emits only `TRANSITION_SUCCESS`, takes a `SYSTEM_COMMIT` edge, and
**asks the current route's `canDeactivate`** — leaving is still leaving, and this
is the primitive URL plugins call on an unmatched Back. A refusal throws
`CANNOT_DEACTIVATE`; an async guard cannot be answered synchronously and resolves
to **refuse**, the fail-safe direction for a guard whose job is preventing loss,
and its promise is adopted: a rejection is logged as a throw is
(`async-guard-in-a-sync-check-2797.test.ts`, `thenable-adoption-3110.test.ts`). The
door commits from the state it read before asking, so it asks inside a window
of the reentrancy ban (`isCommittingNotFound`): a navigation the guard starts
is refused, and the guard's own verdict decides. Pinned by
`reentrant-doors-2786.test.ts`.

⚑ **`replace()`'s revalidation opts out of `canDeactivate` on every arm, and that
is a RULE rather than two exceptions.** A tree swap is an operation the
application performed, not a departure the user chose, and there is no "stay"
branch to offer. Both of its exits to `UNKNOWN_ROUTE` — no route matches the
path, or the path's new owner refuses — call `revalidateToNotFound`; the
departure path calls `navigateToNotFound`, so no shared entry takes a flag.

**Fire-and-forget safety.** `navigate()`, `navigateToDefault()` and
`navigateToState()` leave none of their rejections unhandled, so calling them
without `await` is safe. The whole body of each is under the checkpoint, so a
throw in it rejects the call rather than leaving it synchronously, and every
promise they return leaves `#settle` with a handler of core's attached.
`#onSuppressed` logs once each rejection `isExpectedRejection` does not accept,
`[router] Unexpected navigation error`, whether or not the caller catches it,
through `reportUnexpected`, the report `start()`'s net makes: a report that
throws — the logger's `error`, or a rejection whose prototype or `code` cannot be
read — goes to `console.error` with the rejection and the throw, and a
`console.error` that throws in turn is left unhandled. A guard block is an
expected outcome — `await` the call or observe it through `onTransitionError`.

#NavigationNamespace File Structure

```
namespaces/NavigationNamespace/
├── NavigationNamespace.ts  — the four entry points, their #settle checkpoint, the DI bag
├── constants.ts · types.ts · index.ts
└── transition/
    ├── executeNavigation.ts   — executeNavigation + the two-pass prologue, completeImmediate,
    │                            finishAsyncNavigation, handleNoGuardsLeave, abortPreviousNavigation
    ├── guardPhase.ts          — executeGuardPipeline, runFrom, resumeFrom, runPhase, runStep,
    │                            adoptGuardAnswer
    ├── completeTransition.ts  — completeTransition, buildTransitionMeta
    ├── navigateToNotFound.ts  — the one commit primitive that is NOT a transition
    └── errorHandling.ts       — handleGuardError, routeTransitionError, resolveAsyncGuard
```

**The namespace holds no per-navigation state.** The controller is a field of the
plan, which the machine carries as `ctx.inflight`, so the `CANCEL` action reaches
it by identity and every signature here is over `(deps, plan)`.

⚠ **Ownership is TRANSITIVE, and that is what closes a parity gap rather than only
shortening the code.** A router-level slot has a lifetime of its own and has to be
nulled on the way out; a field of the plan dies with the navigation the machine is
carrying, so neither "the `CANCEL` action found the slot empty" nor "the
guard-free arc's controller was invisible to the failure handler" is expressible.
Pinned by `controller-ownership-1684.test.ts`, whose guard arc is the CONTROL.

⚠ **The controller is allocated CONDITIONALLY**, because an external
`opts.signal` or a pre-commit listener makes a navigation suspendable without
giving it anything to hand a signal to. Filling the slot for every navigation is a
measured regression. Pinned by `controller-allocation.test.ts`, which COUNTS
allocated controllers. ⚑ They all go through one door, `openController`, so a
controller opened after the machine cancelled the navigation is born aborted from
the recorded `cancelReason` — and the door is idempotent.

**Guard pipeline — one program, two interpreters.** Three fixed phases walked by a
cursor of two numbers: `runFrom()` walks synchronously until a step hands back a
Promise and returns a `Suspension` saying where; `resumeFrom()` settles it and
hands the cursor back. `runPhase()` applies the phase short-circuit — which
carries `opts.forceDeactivate`, so it is contract rather than an emptiness test.
There is **one** cancellation check, in the head of `runStep()`, where nothing else
guards it.

**`NavigationPlan` extends `NavigationContext`**, so one object per navigation is
handed onward. It is filled in two passes across the `TRANSITION_START` emit:
`suspendable` before the pre-commit listener window, the guard maps after it,
since a `TRANSITION_START` listener may still register a guard.

⚑ **Every field the pipeline needs from the caller's `opts` is on the plan, read
ONCE at the entry.** `opts` is accessor- or Proxy-backed by contract, so every read
is a call into application code and a second read may answer differently. Below the
entry the router asks the PLAN and never the caller's object.

#When `navigate()`'s Promise resolves vs subscribers

```
navigate()
  ├── deactivation guards
  ├── LEAVE_APPROVED: subscribeLeave listeners  ← awaited (blocks pipeline)
  ├── activation guards
  ├── completeTransition(): ask the table → send(COMPLETE) → commit → TRANSITION_SUCCESS
  │     subscribe listeners fire synchronously; returned promises ignored
  └── resolves here
```

So `await router.navigate(...)` guarantees `subscribeLeave` was awaited and
`subscribe` listeners were invoked — but **not** that async work inside a subscribe
listener has finished, and **not** that adapters have committed the DOM. To block
on post-commit work, use `subscribeLeave` instead.

#Force Replace from UNKNOWN_ROUTE

Navigating FROM `UNKNOWN_ROUTE` auto-forces `replace: true`, so 404 entries do not
pollute history.

## Cancellation

Pass `{ signal }` via `NavigationOptions` for external cancellation; `stop()`,
`dispose()` and a concurrent navigation cancel automatically.

**The FSM is the single owner of cancellation.** Every source routes through FSM
`CANCEL`, whose action aborts the in-flight controller by reading it off the
navigation the machine is carrying — so **"`CANCEL` ⟹ controller aborted +
`TRANSITION_CANCEL` emitted"** holds atomically in one place. No source aborts the
controller by hand.

⚑ **The cancellability scope is OPENED and CLOSED by the machine.** The `NAVIGATE`
edge's own ACTION opens it — after the edge's `update`, before
`emitTransitionStart`, so the `onTransitionStart` window is covered while a
`NAVIGATE` the table REFUSES opens nothing — and whichever terminal edge the
navigation leaves the band through closes it. `DISPOSE` is deliberately not in
that set. Registration stays CONDITIONAL, because registering unconditionally is a
measured regression on the guard-free arc. Pinned by
`cancellability-scope-1716.test.ts`, which COUNTS `addEventListener` /
`removeEventListener` per arc, because a leaked listener changes no outcome, no
event and no state.

⚑ **The window in FRONT of the earliest registration is owned by one inline check
right after the announce.** `beginTransition` reads `opts` between the entry
pre-check and the announce, and reading a Proxy-backed `opts` IS a call into
application code — so a getter that aborts there would leave every bridge standing
on a dead signal, and `addEventListener` never fires retroactively. The scope
ADOPTS what the signal already says, once. **After** the announce is the whole
constraint: `CANCEL` is declared on the band only, so asking earlier is a table
no-op. Pinned by the four-cell matrix in `external-signal-bridge-1684.test.ts`,
which counts `TRANSITION_CANCEL` because the navigation's OUTCOME never
discriminated.

**What cancellation stops, and what it deliberately does not.** It stops
**guards**: the fence at the head of every guard step asks the same pair the
asynchronous half asks — still the navigation in flight, and the controller not
aborted — so after `TRANSITION_CANCEL` no guard of that navigation runs, on any
source and any phase. **`aborted` is the term that decides on every source.**

It does **not** stop the `subscribeLeave` dispatch, and that is the contract
rather than a residue: a listener whose leave was approved is still called, with
`signal.aborted` already `true`, which is exactly what `guardLeaveListener` and
`dom-utils/view-transitions` key their skip on.

⚑ **The `aborted` term works only because the cancel is RECORDED even when no
controller exists yet.** Allocation is lazy, so a `CANCEL` landing in front of the
first consumer writes `cancelReason` onto the navigation before aborting, and
`openController` aborts every later controller on birth from that record. Counted,
not traced — `cancellation-stops-the-guard-walk-1687.test.ts` asserts ZERO guard
invocations after the cancel, because the navigation's outcome does not
discriminate.

**Cancellation wins regardless of ORDER, and a cancelled navigation reports
nothing.** A navigation that is no longer the one in flight is a cancellation,
whatever its guard decided: no `TRANSITION_ERROR`, and `navigate()` rejects
`TRANSITION_CANCELLED` carrying the original error as `reason`. ⚠ The two failure
arcs read DIFFERENT facts about one question — did the machine cancel THIS
navigation: `finishAsyncNavigation` holds its own controller and asks
`!signal.aborted`; the synchronous `handleNavigateError`, which may run where no
controller exists, asks the navigation's `cancelReason`, which only the `CANCEL`
action writes. A phase read (`isTransitioning()`) answers for whichever
navigation the machine holds: after a guard redirects to a route an async guard
holds and then refuses, the redirect's. Pinned by
`redirect-then-refuse-2788.test.ts`.

**Non-cooperative guards are bounded.** `finishAsyncNavigation` races the guard
completion against the controller's abort, so an async guard whose Promise never
settles and ignores `signal` cannot wedge `navigate()`.

A guard cancels quietly by throwing `RouterError(TRANSITION_CANCELLED)` — it is
**preserved**, so `onTransitionError` does not fire. Any other thrown
`RouterError` is re-coded to `CANNOT_ACTIVATE` / `CANNOT_DEACTIVATE` **on a
copy**, because the thrown instance may be one of the cached singletons. An
`AbortError` is re-coded as any error is: whether the navigation itself was
cancelled is asked of its liveness on the failure arcs, never of the error's
`name`.

⚠ **Another navigation's END is re-coded too, whatever its shape.** Core
records what it aborts a navigation's signal with and what it rejects its
promise with (`navigationEnds.ts`), of those the values it built; a guard
holding one was waiting on that navigation's work — a request deduplicated
across navigations, or its promise — so the guard's own navigation fails
rather than cancelling quietly. A guard holding its OWN navigation's end
belongs to a navigation that is cancelled, and the failure arcs restate the
failure as that cancellation. A value the application handed in — the reason
of a caller's `opts.signal`, a quiet cancel a guard threw — is never another
navigation's end, so a guard raising it again is judged as anything it throws:
a `RouterError(TRANSITION_CANCELLED)` cancels quietly, an `AbortError` fails.
Pinned by `another-navigations-end-in-a-guard.test.ts`. A `subscribeLeave`
listener that throws or rejects with an end fails its navigation the same way,
`CANNOT_DEACTIVATE` through `leaveFailure`; pinned by
`another-navigations-end-in-a-leave-listener.test.ts`.

**A quiet cancel leaves the band through `CANCEL`**, so the navigation gets its
`TRANSITION_CANCEL` — and so does one whose `subscribeLeave` listener throws or
rejects with that `RouterError`. `routeTransitionError` picks the edge by the
outcome, and sends each only while the machine still carries the navigation:
`sendCancelIfInFlight` compares `ctx.inflight` by reference, as `mayFail` does for
`FAIL`, and `FAIL` is sent only inside the band, because `STARTING`'s `FAIL` edge
asks nothing. A guard that redirects and then cancels quietly has handed the band
to the redirect, which a band-only ask would cancel. Pinned by
`quiet-cancel-leaves-the-band-2787.test.ts`.

---

## See Also

- [../../CLAUDE.md](../../../CLAUDE.md) — the `@real-router/core` package rules
- [../../pipeline/CLAUDE.md](../../pipeline/CLAUDE.md) — the delivery primitives
- [../../../ARCHITECTURE.md](../../../ARCHITECTURE.md) — "Navigation Pipeline", "FSM → Event Bridge"
