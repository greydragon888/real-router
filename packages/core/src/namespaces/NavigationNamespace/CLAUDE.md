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

## Transition Pipeline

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

**A failed navigation leaves by one exit** (#3088). Every door hands the failure
of its navigation to `failNavigation` (`transition/errorHandling.ts`) and the
caller gets what comes back, so the caller and every observer of
`TRANSITION_ERROR` get ONE object, reported once:

- a decision of the router is a `RouterError`: a guard that answers anything but
  `true`, a route that is not there, a cancellation;
- what application or plugin code threw arrives as it was thrown, and so does what
  core threw on input it cannot use, a missing path param for one;
- a value that is not an `Error`, or cannot be read, arrives as the `cause` of
  one. `asFailure`'s docblock says which values those are.

While the machine carries the navigation, the exit reports through it: `FAIL`, or
`CANCEL` for a cancellation. A failure before the announce, the 404 door's and an
address `PluginApi.readPath` could not read go to the observers past the machine,
and a cancellation there goes to no observer. A call the router refuses before it has a
navigation is not reported: one refused as `ROUTER_NOT_STARTED`, one made inside a
window of the reentrancy ban, a `start()` refused as `ROUTER_ALREADY_STARTED`, and
what the facade refuses synchronously — a query key in `params`, a plugin's check, a non-string
path for `navigateToNotFound()`. `failure-report-authority-3088.test.ts` holds the
places that report.

**`start()`'s navigation goes through `bootToState`**, which is `navigateToState`
without the `#settle` checkpoint below: `start()` has a net of its own, which logs
a rejection core does not expect only when nothing subscribed to it. A start that
fails before its navigation leaves through the same exit, over a router that
already runs. `RouterLifecycleNamespace.start` completes the launch before it
reads the address, and `#refuseAddress` reports one that shows no page a
microtask later. `Router.#unwindFailedStart` completes the launch of a chain that
failed before `next()`, and reports the failure. What a `start` interceptor
throws after either, or after the start's navigation has begun, reaches the
caller as it was thrown, and no observer; a `stop()` while the start is the
router's last one outranks both, and the start rejects with
`TRANSITION_CANCELLED`.

**A superseded `start()` settles as the navigation that superseded it.** While the
start's navigation runs, or the microtask that stands for one over an address
that shows no page (`bootToRefusal`), `#bootAnswers` lists what it and each
navigation made since answered, a page or the promise of one: `#handOut` records
`navigate`, `navigateToState` and `navigateToDefault`, `#leaveForNotFound` the
not-found page, and `#boot` an interceptor's second `next()`. The start settles as
the first of them that is not cancelled itself (`#settleBoot`), with its page or
its failure. With none, a page opened before that second `next()` answers, and
without one the cancellation stands: a `stop()`, a `dispose()`, a newer `start()`,
which takes the list away (`endBoot`), a guard that cancelled quietly, or a
superseding navigation its own signal ended.
⚠ A guard of the superseding navigation must not wait on `start()`'s promise: each
would wait for the other.
`tests/property/firstPage.properties.ts` holds the rule.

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
a caught error you do not own** — `recodedCopy` re-codes a copy.

**`navigateToNotFound()` bypasses the pipeline, but not the machine and not the
guards.** It emits only `TRANSITION_SUCCESS`, takes a `SYSTEM_COMMIT` edge, and
**asks the current route's `canDeactivate`** — leaving is still leaving, and a Back
onto an address of no route commits this page. A refusal throws
`CANNOT_DEACTIVATE`, and what a synchronous guard throws leaves through the exit.
`NavigationNamespace.navigateToNotFound` throws past `#settle`, so it writes the
log line of an unexpected failure itself; `not-found-deactivation-1643.test.ts`
holds both. `navigateToUnresolved`, which `readPath().navigate()` ends in on an
address with no route, takes the same departure under the checkpoint: it rejects,
and commits nothing when the router shows that page at that path already.
`bootToNotFound`, `start()`'s, writes no line: the start's net does. An async
guard cannot be answered synchronously and resolves to **refuse**, the fail-safe direction for a
guard whose job is preventing loss, and its promise is adopted: a rejection is
logged, not left unhandled (`async-guard-in-a-sync-check-2797.test.ts`,
`thenable-adoption-3110.test.ts`). The door commits from the state it read before
asking, so it asks inside a window of the reentrancy ban (`isCommittingNotFound`):
a navigation the guard starts is refused, and a synchronous guard that lets the
refusal escape has thrown it. Pinned by `reentrant-doors-2786.test.ts`.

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
through `reportUnexpected`, the report `start()`'s net makes. A line the console
cannot print — Node's cannot print an `Error` whose `cause` is a revoked `Proxy` —
goes out again with what the console threw in place of the rejection
(`writeToHostConsole`); a console that throws on that line too leaves its throw
unhandled. A guard's refusal is an expected outcome — `await` the call or observe
it through `onTransitionError`. What a guard throws is judged as any rejection is,
so a bug in one is logged — unless the navigation was cancelled meanwhile: its
caller then gets `TRANSITION_CANCELLED`, and the bug is neither reported nor
logged.

## NavigationNamespace File Structure

```
namespaces/NavigationNamespace/
├── NavigationNamespace.ts  — the four entry points, `start()`'s bootToState, the #settle
│                             checkpoint, the DI bag
├── constants.ts · types.ts · index.ts
└── transition/
    ├── executeNavigation.ts   — executeNavigation + the two-pass prologue, completeImmediate,
    │                            finishAsyncNavigation, handleNoGuardsLeave, abortPreviousNavigation
    ├── guardPhase.ts          — executeGuardPipeline, runFrom, resumeFrom, runPhase, runStep,
    │                            adoptGuardAnswer
    ├── completeTransition.ts  — completeTransition, buildTransitionMeta
    ├── navigateToNotFound.ts  — the one commit primitive that is NOT a transition
    └── errorHandling.ts       — failNavigation (the one exit), asFailure, asCancellation,
                                 handleGuardError, leaveFailure, resolveAsyncGuard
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

## When `navigate()`'s Promise resolves vs subscribers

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

## Force Replace from UNKNOWN_ROUTE

Navigating FROM `UNKNOWN_ROUTE` auto-forces `replace: true`, so 404 entries do not
pollute history.

## Cancellation

Pass `{ signal }` via `NavigationOptions` for external cancellation; `stop()`,
`dispose()` and a concurrent navigation cancel automatically.

**So does a call for the page shown (#3513).** `navigate()` and
`navigateToDefault()` are refused there with `SAME_STATES`, and then
`sendCancelIfLeaving` cancels the navigation in flight if that one leaves the
page. A reload, a `force` or a new fragment of the page stays on it and runs on.
The doors of a plugin, `navigateToState()` and `readPath().navigate()`, are
refused alike and cancel nothing: URL plugins hand them the steps inside the page
too. Pinned by `same-page-call-cancels-3513.test.ts`.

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
right after the announce.** Between the entry's read of `opts.signal` and the
announce the entry walks the rest of the caller's `opts`, Proxy-backed by contract,
and superseding a navigation in flight runs that one's listeners. Both ARE calls
into application code — so an abort raised there would leave every bridge standing
on a dead signal, and `addEventListener` never fires retroactively. The scope
ADOPTS what the signal already says, once. **After** the announce is the whole
constraint: `CANCEL` is declared on the band only, so asking earlier is a table
no-op. Pinned by the four-cell matrix in `external-signal-bridge-1684.test.ts`,
which counts `TRANSITION_CANCEL` because the navigation's OUTCOME never
discriminated.

**What cancellation stops, and what it deliberately does not.** It stops
**guards**: the fence at the head of every guard step asks what the asynchronous
half asks, one term, whether the signal of the navigation's own controller is
`aborted`, so after `TRANSITION_CANCEL` no guard of that navigation runs, on any
source and any phase.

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
nothing more.** Whatever its guard or listener did, there is no
`TRANSITION_ERROR`, and `navigate()` rejects with `TRANSITION_CANCELLED`. What the
guard or listener threw is that error's `reason` on the synchronous arc; on the
asynchronous one only when it wins the race against the abort, and it is dropped
otherwise. ⚠ The two failure arcs read DIFFERENT facts about one question — did
the machine cancel THIS navigation: `finishAsyncNavigation` holds its own
controller and asks `!signal.aborted`; the synchronous `handleNavigateError`,
which may run where no controller exists, asks the navigation's `cancelReason`,
which only the `CANCEL` action writes. A phase read (`isTransitioning()`) answers
for whichever navigation the machine holds: after a guard redirects to a route an
async guard holds and then refuses, the redirect's. Pinned by
`redirect-then-refuse-2788.test.ts`.

**Non-cooperative guards are bounded.** `finishAsyncNavigation` races the guard
completion against the controller's abort, so an async guard whose Promise never
settles and ignores `signal` cannot wedge `navigate()`.

A guard cancels quietly by throwing `RouterError(TRANSITION_CANCELLED)`, and
`onTransitionError` does not fire. Anything else it throws fails the navigation
and arrives as thrown, an `AbortError` too: whether the navigation itself was
cancelled is asked of its liveness on the failure arcs, never of the error's
`name`.

⚠ **Another navigation's END is the one value re-coded**: to the phase's
`CANNOT_ACTIVATE` / `CANNOT_DEACTIVATE`, on a copy, because that navigation's
caller and observers hold the original. Core records what it aborts a navigation's
signal with and what it rejects its promise with, a refusal before the announce
included (`navigationEnds.ts`), of those the values it built; a guard holding one
was waiting on that navigation's work — a request deduplicated across navigations,
or its promise — so the guard's own navigation fails, rather than being decided by
the other one's code. A guard holding its OWN navigation's end belongs to a
navigation that is cancelled, and the failure arcs restate the failure as that
cancellation. A value the application handed in — the reason of a caller's
`opts.signal`, a quiet cancel a guard threw — is never another navigation's end,
so a guard raising it again is judged as anything it throws: a
`RouterError(TRANSITION_CANCELLED)` cancels quietly, an `AbortError` fails. Pinned
by `another-navigations-end-in-a-guard.test.ts`. A `subscribeLeave` listener that
throws or rejects with an end fails its navigation the same way,
`CANNOT_DEACTIVATE` through `leaveFailure`; pinned by
`another-navigations-end-in-a-leave-listener.test.ts`.

**A quiet cancel leaves the band through `CANCEL`**, so the navigation gets its
`TRANSITION_CANCEL` — and so does one whose `subscribeLeave` listener throws or
rejects with that `RouterError`. `routeTransitionError` picks the edge by the
outcome, and sends each only while the machine still carries the navigation:
`sendCancelIfInFlight` compares `ctx.inflight` by reference, as `mayFail` does for
`FAIL`. `FAIL` is declared inside the band alone, and outside it the navigation has
committed: no failure follows a commit. A guard that redirects
and then cancels quietly has handed the band to the redirect, which a band-only
ask would cancel. Pinned by `quiet-cancel-leaves-the-band-2787.test.ts`.

---

## See Also

- [../../CLAUDE.md](../../../CLAUDE.md) — the `@real-router/core` package rules
- [../../pipeline/CLAUDE.md](../../pipeline/CLAUDE.md) — the delivery primitives
- [../../../ARCHITECTURE.md](../../../ARCHITECTURE.md) — "Navigation Pipeline", "FSM → Event Bridge"
