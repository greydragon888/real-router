// The census sees LEAVES, not stacks: a new stack to an existing leaf outside
// a window is invisible to it, and the behavioural cells of that window hold it.
//
// Where core calls the application's code (#2786). Core runs that code in the
// middle of its own operations, and a navigation started there is refused only
// where `Router.#assertNotReentrant` counts the moment. The census derives
// three sets and pins each by equality:
// - KINDS — the callable positions of what the application hands core, read
//   from the published types;
// - PLACES — every call of one, keyed by declaration; where the event emitter
//   dispatches the call, the `emit` is the place;
// - WINDOWS — the try/finally regions whose counters the ban reads.
//
// Every place carries a verdict. `counted` is held by the code: the place
// stands inside its window, or every path of callers reaches it through that
// window. Any other verdict says why the place may run outside every window,
// and lapses when no call of the place does. A leaf that stacks of different
// verdicts share carries the strongest: `unsupported`, then `by-design`, then
// `harmless`, then `inherits`.
//
// Every place, and every leaf the emitter dispatches, carries a second verdict
// (#3112): what becomes of the value its call returns. A walk follows that
// value through the code, path by path, to the function that holds it, and a
// path where nothing holds it is red. `RESULTS` gives the vocabulary, and a
// promise core builds around a held value is followed the same way
// (`DERIVED`). Each function that consumes a place's rejection is paired with
// the cell where the rejection lands (`CONSUMED`), and an `unsupported` reason
// with a predicate that it applies to the place (`APPLIES`).
//
// ⚠ A path of the result walk is a path of the statements: an exception a call
// raises is not one, so a `catch` is entered from an explicit `throw` of its
// `try` alone.
//
// ⚠ The result walk takes a value for no thenable once a test narrows it to a
// primitive, a function or an array: a function or an array carrying a `then`
// of its own is out of its reach.
//
// ⚠ The result walk follows a stored value to the reads of the property its
// store's type declares: a read of that object through another type is out of
// its reach.
//
// ⚠ A path of the result walk ends at its first holder: a rejection core
// raises again after it, into a promise of its own, is out of its reach.
//
// ⚠ The result walk takes a `catch`, or a `then` with a rejection handler, for
// a holder, and reads no handler: where a handler sends the rejection, or a
// throw of its own, is the cell's to hold.
//
// ⚠ The census follows the TYPE a call resolves to. A value typed as core's
// own and replaced at run time — a stubbed member of `getInternals(router)` —
// is out of its reach, and so is code that runs with no call of its own: an
// iterator, a conversion (`String(x)`, a template, `toJSON`), a getter read by
// a property access.
//
// ⚠ A protocol call is seen through the property access that names it: an
// invoker captured into a binding (`const apply = Reflect.apply`) and called
// through it is out of reach.
//
// ⚠ A platform `abort()` dispatches listeners of its own;
// `abort-dispatch-authority-2778.test.ts` holds those.

import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import {
  byText,
  callsThen,
  census,
  CORE,
  deriveResults,
  endsOf,
  exportEntries,
  heldBy,
  isHeld,
  KindWalker,
  relativeTo,
  short,
  signOf,
  SRC,
  trackedFiles,
  trackedSources,
} from "./app-code-call-census/helpers";
import { cellTitlesOf } from "./helpers";

import type { Layout, Window } from "./app-code-call-census/helpers";
import type * as ts from "typescript";

// ---------------------------------------------------------------------------
// The ledgers
// ---------------------------------------------------------------------------

const EBN = "namespaces/EventBusNamespace/EventBusNamespace.ts";
const NN = "namespaces/NavigationNamespace/NavigationNamespace.ts";
const RS = "namespaces/RoutesNamespace/routesStore.ts";
const RLN = "namespaces/RouteLifecycleNamespace/RouteLifecycleNamespace.ts";
const LOGGER = "utils/logger/RouterLogger.ts";

/** The objects core hands the application, by the module that exports the type. */
const SURFACES = new Map([
  ["Router", "types/index.ts"],
  ["Navigator", "types/index.ts"],
  ["PluginApi", "types/index.ts"],
  ["RoutesApi", "types/index.ts"],
  ["LifecycleApi", "types/index.ts"],
  ["DependenciesApi", "types/index.ts"],
]);

/** Kinds whose members fold into one: core calls them at too many places to list. */
const FAMILIES = ["types/router.ts › RouterLogger"];

const T_EMITTER =
  "utils/event-emitter/EventEmitter.ts › EventEmitter.#callListener()";
const T_DIAGNOSTIC = `${EBN} › EventBusNamespace.subscribeDiagnostic().handler`;
const T_TREE = `${EBN} › EventBusNamespace.subscribeTreeChanged().handler`;
const T_INTERCEPTORS = "internals.ts › executeInterceptorChain().interceptors";
const T_CHECKS = "internals.ts › runChecks().checks";
const T_FACTORY = "wiring/wireNamespaces.ts › createCompileFactory().factory";
const T_DECODE = `${RS} › commitScalarConfig().updates.decodeParams`;
const T_ENCODE = `${RS} › commitScalarConfig().updates.encodeParams`;

/** Internal types that hold the application's functions under a type of core's. */
const TRANSPORTS = new Map([
  [T_EMITTER, "the emitter holds every listener under one type"],
  [T_DIAGNOSTIC, "the diagnostic subscription wraps the handler it is given"],
  [T_TREE, "the tree-change subscription wraps the handler it is given"],
  [T_INTERCEPTORS, "a seam runs its interceptors under one type"],
  [T_CHECKS, "a position runs its checks under one type"],
  [T_FACTORY, "guard and plugin factories compile through one type"],
  [T_DECODE, "`update()` wraps a route's new decoder"],
  [T_ENCODE, "`update()` wraps a route's new encoder"],
]);

const LEAF = "leaf";
const UNCALLED = "uncalled";

/**
 * Every callable position the application fills, and how core calls it: at a
 * leaf of the kind's own type, through a transport, or not at all.
 */
const KINDS = new Map([
  ["types/api.ts › CheckFn", T_CHECKS],
  ["types/api.ts › InterceptorFn", T_INTERCEPTORS],
  ["types/api.ts › PluginApi.subscribeDiagnostic.handler", T_DIAGNOSTIC],
  ["types/api.ts › RoutesApi.subscribeChanges.handler", T_TREE],
  ["types/router.ts › DefaultParamsCallback", LEAF],
  ["types/router.ts › DefaultRouteCallback", LEAF],
  ["types/router.ts › DefaultSearchCallback", LEAF],
  ["types/router.ts › ForwardToCallback", LEAF],
  ["types/router.ts › GuardFn", LEAF],
  ["types/router.ts › GuardFnFactory", T_FACTORY],
  ["types/router.ts › LeaveFn", LEAF],
  ["types/router.ts › LogCallback", LEAF],
  ["types/router.ts › Plugin.onStart", T_EMITTER],
  ["types/router.ts › Plugin.onStop", T_EMITTER],
  ["types/router.ts › Plugin.onTransitionCancel", T_EMITTER],
  ["types/router.ts › Plugin.onTransitionError", T_EMITTER],
  ["types/router.ts › Plugin.onTransitionLeaveApprove", T_EMITTER],
  ["types/router.ts › Plugin.onTransitionStart", T_EMITTER],
  ["types/router.ts › Plugin.onTransitionSuccess", T_EMITTER],
  ["types/router.ts › Plugin.teardown", LEAF],
  ["types/router.ts › PluginFactory", T_FACTORY],
  ["types/router.ts › Route.decodeParams", LEAF],
  ["types/router.ts › Route.encodeParams", LEAF],
  ["types/router.ts › RouteConfigUpdate.decodeParams", T_DECODE],
  ["types/router.ts › RouteConfigUpdate.encodeParams", T_ENCODE],
  ["types/router.ts › RouterLogger.*", LEAF],
  ["types/router.ts › SubscribeFn", LEAF],
]);

/** Internal declarations whose values core writes itself or reads off the platform, by prefix. */
const HOPS = new Map([
  [
    "api/getRoutesApi.ts › collectFlatRoutes()",
    "its `include` is a predicate written at each call",
  ],
  [
    "api/getRoutesApi.ts › replaceRoutes()",
    "`readState` and `onCommitted` are closures `replace` builds",
  ],
  [
    "api/helpers.ts › throwIfReentrantTreeMutation()",
    "its predicates read core's own state",
  ],
  [
    "channels/defaults.ts › assertRouteDefaultChannels()",
    "its lookup is the route table's",
  ],
  [
    "channels/guard.ts › assertChannelCorrect()",
    "its source is the route table's",
  ],
  [
    "channels/modeGate.ts › admittedSearch()",
    "its reporter is a closure of core's",
  ],
  [
    "dependenciesStore.ts › DependencyDiagnostics",
    "the reports `Router` builds over its bus",
  ],
  [
    "engine/path-matcher/encoding.ts",
    "the encoders `urlParamsEncoding` selects by name",
  ],
  [
    "engine/path-matcher/SegmentMatcher.ts › SegmentMatcher",
    "the decoder the matcher selects",
  ],
  [
    "engine/path-matcher/types.ts",
    "the matcher's codecs and query functions, core's own",
  ],
  [
    "engine/search-params/strategies",
    "the query-format strategies core selects by name",
  ],
  ["guards.ts › ingestDependencies()", "its installer is a closure of core's"],
  [
    "internals.ts › RouterInternals",
    "the members core implements; a run-time stub is out of reach (header)",
  ],
  ["internals.ts › createInterceptable()", "the method a seam wraps is core's"],
  [
    "internals.ts › createTernaryInterceptable()",
    "the method a seam wraps is core's",
  ],
  [
    "internals.ts › createUnaryInterceptable()",
    "the method a seam wraps is core's",
  ],
  ["internals.ts › executeInterceptorChain().chain", "the chain's own step"],
  [
    "internals.ts › executeInterceptorChain().sanitiseNext",
    "the chain's own step",
  ],
  ["internals.ts › throwIfDisposed()", "its predicate reads core's own state"],
  [`${EBN} › bridgeSignal()`, "the bridge's own closures"],
  [
    `${EBN} › EventBusNamespace.#areStatesEqual`,
    "the router's state identity, which `Router` passes in",
  ],
  [
    "namespaces/NavigationNamespace/NavigationNamespace.ts › NavigationNamespace.#boot().begin",
    "a closure of core's, one for each thing a start waits for",
  ],
  [
    "namespaces/NavigationNamespace/transition/errorHandling.ts › { isError }.isError",
    "the platform's `Error.isError`, typed for an engine that lacks it",
  ],
  [
    "namespaces/NavigationNamespace/transition/errorHandling.ts › resolveAsyncGuard().warnNonBooleanGuard",
    "the report a dependency bag carries, a closure `wireNamespaces` fills",
  ],
  [
    "namespaces/NavigationNamespace/transition/errorHandling.ts › safely()",
    "its check is a closure core writes at each call",
  ],
  [
    "namespaces/NavigationNamespace/transition/guardPhase.ts › runStep().emitLeaveApprove",
    "the pipeline's own step",
  ],
  [
    "namespaces/NavigationNamespace/transition/guardPhase.ts › runStep().isLive",
    "the pipeline's own liveness read",
  ],
  [
    "namespaces/NavigationNamespace/transition/guardPhase.ts › runStep().warnNonBooleanGuard",
    "the report a dependency bag carries, a closure `wireNamespaces` fills",
  ],
  [
    "namespaces/NavigationNamespace/types.ts › NavigationDependencies",
    "a dependency bag `wireNamespaces` fills",
  ],
  [
    "namespaces/PluginsNamespace/types.ts › PluginsDependencies",
    "a dependency bag `wireNamespaces` fills",
  ],
  [
    "namespaces/RouteLifecycleNamespace/types.ts › RouteLifecycleDependencies",
    "a dependency bag `wireNamespaces` fills",
  ],
  [
    "namespaces/RouterLifecycleNamespace/types.ts › RouterLifecycleDependencies",
    "a dependency bag `wireNamespaces` fills",
  ],
  [
    "namespaces/RoutesNamespace/forwardRule.ts › ForwardTable.queryNamesOf",
    "its lookup is the route table's",
  ],
  [
    "namespaces/RoutesNamespace/readAddress.ts › readAddress()",
    "its `match` is core's own `matchPath`",
  ],
  [
    "namespaces/RoutesNamespace/types.ts › RoutesDependencies",
    "a dependency bag `wireNamespaces` fills",
  ],
  [
    "namespaces/StateNamespace/types.ts › StateNamespaceDependencies",
    "a dependency bag `wireNamespaces` fills",
  ],
  [
    "namespaces/PluginsNamespace/PluginsNamespace.ts › Cleanup",
    "the cleanup core builds around a started plugin",
  ],
  [
    "namespaces/PluginsNamespace/PluginsNamespace.ts › runCleanup().report",
    "a report the namespace builds over its logger",
  ],
  [
    "namespaces/RoutesNamespace/helpers.ts › clearConfigEntries()",
    "its matcher is the route table's",
  ],
  [`${RS} › compilePendingGuards()`, "its compiler is core's"],
  [`${RS} › TreeChangedChannel`, "the channel `Router` builds over its bus"],
  [`${RS} › walkRouteNames()`, "its visitor is a closure of core's"],
  [
    "namespaces/RoutesNamespace/types.ts › RouteConfig",
    "core's wrappers around a route's codecs: the codec call is the place",
  ],
  [
    "pipeline/canonicalize.ts › diagnoseUndeclaredKeys()",
    "its reporter is a closure of core's",
  ],
  [
    "pipeline/port.ts › RouteResolver",
    "the pipeline's port, implemented by core",
  ],
  [
    "Router.ts › Router.#buildPathIntent",
    "a function core installs at construction",
  ],
  ["Router.ts › Router.#startChain", "the start seam core builds"],
  ["RouterError.ts › Raiser", "the raiser core hands out"],
  ["RouterError.ts › Tag", "the template tag core hands out"],
  ["RouterError.ts › raiser()", "the raiser's own builder"],
  ["routerFSM.ts › CancellabilityScope", "the scope's own closures"],
  ["transitionPath.ts › RouteMetaLookup", "the lookup core passes"],
  ["types/api.ts › LifecycleApi", "core's own surface, called by core"],
  ["types/base.ts › Unsubscribe", "an unsubscriber core minted"],
  [
    "types/router.ts › Router",
    "core's own router, called through its published type",
  ],
  [
    "utils/event-emitter/EventEmitter.ts › EventEmitter.#onListenerError",
    "a reporter core passes the emitter",
  ],
  [
    "utils/event-emitter/EventEmitter.ts › EventEmitter.#onListenerWarn",
    "a reporter core passes the emitter",
  ],
  ["utils/fsm/fsm.ts › FSM", "the machine's actions, from core's table"],
  [
    "utils/fsm/fsm.ts › NormEdge",
    "the machine's edge functions, from core's table",
  ],
  [
    "utils/fsm/types.ts › TransitionListener",
    "a listener core registers on the machine",
  ],
  [
    "utils/reportUnhandled.ts › WatchedPromise.reportUnsubscribed()",
    "its reporter is the one `reportUnawaited` builds",
  ],
  [
    "wiring/wireNamespaces.ts › GetDependency",
    "the dependency reader core builds",
  ],
]);

/** Protocol calls whose receiver core built, by place key. */
const OWN_PROTOCOL = new Map([
  [
    "internals.ts › runChecks › then:catch",
    "the promise `adoptThenable` returns",
  ],
  [
    "internals.ts › refuseAsyncInterceptor › then:catch",
    "the promise `adoptThenable` returns",
  ],
  [
    "helpers.ts › objectComparisonKey › then:catch",
    "the promise `adoptThenable` returns",
  ],
  [
    "helpers.ts › adoptForeignSegments › then:call",
    "`Array.prototype.slice` called on a bag",
  ],
  [
    "helpers.ts › timeKey › then:call",
    "`Date.prototype.getTime` called on a value",
  ],
  [
    "perBuild.ts › hasInstance › then:call",
    "`Function.prototype[Symbol.hasInstance]` called on a class",
  ],
  [
    "namespaces/NavigationNamespace/transition/errorHandling.ts › recodedCopy › then:call",
    "two methods of `RouterError` called on errors core built",
  ],
  [
    `${EBN} › settleLeavePromises › then:Promise.allSettled`,
    "the promises `adoptThenable` returned for the leave listeners",
  ],
  [
    `${EBN} › settleLeavePromises › then:then`,
    "the promise `IntrinsicPromise.allSettled` returns",
  ],
  [
    "namespaces/NavigationNamespace/constants.ts › <module> › then:catch",
    "the cached rejections core builds",
  ],
  [
    `${NN} › #settle › then:catch`,
    "a navigation's own promise, or the global's adoption of it",
  ],
  [`${NN} › #settle › then:Promise.resolve`, "a navigation's own promise"],
  [
    "namespaces/NavigationNamespace/transition/executeNavigation.ts › finishAsyncNavigation › then:catch",
    "the guard walk's own promise",
  ],
  [
    "namespaces/NavigationNamespace/transition/executeNavigation.ts › finishAsyncNavigation › then:Promise.race",
    "the guard walk's promise against the abort's",
  ],
  [
    "namespaces/PluginsNamespace/PluginsNamespace.ts › runCleanup › then:catch",
    "the promise `adoptThenable` returns",
  ],
  [
    "namespaces/PluginsNamespace/validators.ts › validatePlugin › then:catch",
    "the promise `adoptThenable` returns",
  ],
  [
    "namespaces/OptionsNamespace/helpers.ts › resolveOption › then:catch",
    "the promise `adoptThenable` returns",
  ],
  [
    `${RLN} › compileGuardFactory › then:catch`,
    "the promise `adoptThenable` returns",
  ],
  [
    "namespaces/RoutesNamespace/RoutesNamespace.ts › refuseAsyncForward › then:catch",
    "the promise `adoptThenable` returns",
  ],
  [
    "engine/validation/route-batch.ts › isAsyncFunction › then:call",
    "`Function.prototype.toString` called on a route callback",
  ],
  [`${RS} › settleCodec › then:catch`, "the promise `adoptThenable` returns"],
  [
    `${RLN} › warnWhenRejected › then:catch`,
    "the promise `adoptThenable` returns",
  ],
  [
    "namespaces/RouterLifecycleNamespace/RouterLifecycleNamespace.ts › #refuseAddress › then:Promise.resolve",
    "a promise of nothing, the microtask a start waits",
  ],
  [
    "Router.ts › #asPromise › then:Promise.resolve",
    "a state or a promise of navigation's own",
  ],
  [
    "Router.ts › #runStart › then:then",
    "the promise `adoptThenable` returns, or core's own rejection",
  ],
  [
    `${LOGGER} › #invokeCallback › then:catch`,
    "the promise `adoptThenable` returns",
  ],
  [
    "utils/event-emitter/EventEmitter.ts › #invokeIsolated › then:catch",
    "the promise core builds around a listener's thenable",
  ],
  [
    "utils/reportUnhandled.ts › reportUnsubscribed › then:then",
    "the promise core builds around `start()`'s, through its parent's `then`",
  ],
  [
    "utils/reportUnhandled.ts › then › then:then",
    "the promise core builds around `start()`'s, through its parent's `then`",
  ],
  [
    "utils/reportUnhandled.ts › finally › then:finally",
    "the promise core builds around `start()`'s, through its parent's `finally`",
  ],
]);

/** Leaves the emitter dispatches: each is reached from an `emit` place. */
const DISPATCHED = [
  `${EBN} › subscribe › call:SubscribeFn`,
  `${EBN} › subscribeDiagnostic › call:${short(T_DIAGNOSTIC)}`,
  `${EBN} › subscribeTreeChanged › call:${short(T_TREE)}`,
  `utils/event-emitter/EventEmitter.ts › #callListener › call:${short(T_EMITTER)}`,
];

/** The windows, by `file › owner [counter]`. */
const WINDOWS = new Map([
  ["api/getRoutesApi.ts › replaceRoutes [revalidating]", "revalidation"],
  [`${EBN} › awaitLeaveListeners [#dispatchDepth]`, "leave-listeners"],
  [`${EBN} › dispatchAbort [#dispatchDepth]`, "abort"],
  [`${EBN} › emitRouterStart [#dispatchDepth]`, "$start"],
  [`${EBN} › emitTransitionCancel [#dispatchDepth]`, "$$cancel"],
  [`${EBN} › emitTransitionError [#dispatchDepth]`, "$$error"],
  [`${EBN} › emitTransitionLeaveApprove [#dispatchDepth]`, "$$leaveApprove"],
  [`${EBN} › emitTransitionStart [#dispatchDepth]`, "$$start"],
  [`${EBN} › emitTransitionSuccess [#dispatchDepth]`, "$$success"],
  [`${EBN} › sendStopForDispose [#dispatchDepth]`, "dispose-stop"],
  [`${NN} › #navigate [#preparingDepth]`, "navigate-prep"],
  [`${NN} › #navigateToDefault [#preparingDepth]`, "default-prep"],
  [`${NN} › #leaveForNotFound [#notFoundDepth]`, "not-found"],
  [`${LOGGER} › #invokeCallback [#inCallback]`, "logger"],
]);

const SUPERSESSION = "by-design:supersession";
const STOP_RESTART = "by-design:stop-restart";
const DISPOSED = "harmless:disposed";
const INHERITS = "inherits";
const BOOT_RESTART = "unsupported:boot-restart";
const LOGGER_MEMBER = "unsupported:replaced-logger-member";
const VALUE_KEY = "unsupported:navigating-value-key";

/**
 * The verdict of every place.
 * - `counted:<window>` — the code holds it, see the header.
 * - `inherits` — core runs it only inside a call the application made, and a
 *   navigation started there is one the application could start right before
 *   or after that call.
 * - `by-design:<id>` — a navigation started there is supported: `HELD_BY`.
 * - `harmless:<id>` — a navigation started there is refused by state: `HELD_BY`.
 * - `unsupported:<id>` — a navigation started there is out of contract:
 *   `UNSUPPORTED`.
 */
const PLACES = new Map([
  [`${EBN} › awaitLeaveListeners › call:LeaveFn`, "counted:leave-listeners"],
  [`${EBN} › emitDiagnostic › emit:key`, INHERITS],
  [`${EBN} › emitRouterStart › emit:events.ROUTER_START`, "counted:$start"],
  [`${EBN} › emitRouterStop › emit:events.ROUTER_STOP`, STOP_RESTART],
  [
    `${EBN} › emitTransitionCancel › emit:events.TRANSITION_CANCEL`,
    "counted:$$cancel",
  ],
  [
    `${EBN} › emitTransitionError › emit:events.TRANSITION_ERROR`,
    "counted:$$error",
  ],
  [
    `${EBN} › emitTransitionLeaveApprove › emit:events.TRANSITION_LEAVE_APPROVE`,
    "counted:$$leaveApprove",
  ],
  [
    `${EBN} › emitTransitionStart › emit:events.TRANSITION_START`,
    "counted:$$start",
  ],
  [
    `${EBN} › emitTransitionSuccess › emit:events.TRANSITION_SUCCESS`,
    "counted:$$success",
  ],
  [`${EBN} › emitTreeChanged › emit:TREE_CHANGED`, INHERITS],
  ["helpers.ts › objectComparisonKey › then:Reflect.apply", VALUE_KEY],
  [
    `internals.ts › executeInterceptorChain › call:${short(T_INTERCEPTORS)}`,
    BOOT_RESTART,
  ],
  [`internals.ts › runChecks › call:${short(T_CHECKS)}`, INHERITS],
  [
    "namespaces/NavigationNamespace/transition/guardPhase.ts › runStep › call:GuardFn",
    SUPERSESSION,
  ],
  [
    "namespaces/OptionsNamespace/helpers.ts › resolveOption › call:DefaultParamsCallback | DefaultRouteCallback | DefaultSearchCallback",
    "counted:default-prep",
  ],
  [
    "namespaces/PluginsNamespace/PluginsNamespace.ts › cleanup › call:Plugin.teardown",
    DISPOSED,
  ],
  [`${RLN} › #checkGuardSync › call:GuardFn`, INHERITS],
  [
    "namespaces/RoutesNamespace/RoutesNamespace.ts › #resolveDynamicForward › call:ForwardToCallback",
    BOOT_RESTART,
  ],
  [`${RS} › commitScalarConfig › call:${short(T_DECODE)}`, BOOT_RESTART],
  [`${RS} › commitScalarConfig › call:${short(T_ENCODE)}`, BOOT_RESTART],
  [
    `${RS} › registerSingleRouteHandlers › call:Route.decodeParams`,
    BOOT_RESTART,
  ],
  [
    `${RS} › registerSingleRouteHandlers › call:Route.encodeParams`,
    BOOT_RESTART,
  ],
  ["types/router.ts › RouterLogger › family", LOGGER_MEMBER],
  [`${LOGGER} › #invokeCallback › call:LogCallback`, "counted:logger"],
  ["utils/reportUnhandled.ts › reportUnhandled › then:then", BOOT_RESTART],
  // The one call of an application's `then`: every adopting place reaches
  // it, and the `start` interceptor's stack carries the strongest verdict.
  ["utils/thenable.ts › settleThrough › then:Reflect.apply", BOOT_RESTART],
  [
    `wiring/wireNamespaces.ts › createCompileFactory › call:${short(T_FACTORY)}`,
    INHERITS,
  ],
]);

/** What makes each unsupported verdict out of contract. */
const UNSUPPORTED = new Map([
  [
    BOOT_RESTART,
    "a restart from a boot stage — the start interceptors, the thenable one returns, the boot's `matchPath` — needs a boot-liveness predicate core does not have (#2798)",
  ],
  [
    LOGGER_MEMBER,
    "a member replaced on core's own `RouterLogger` runs at every logging call; no published door hands that instance out — `PluginApi.logger` is a frozen view of it (#2386)",
  ],
  [
    VALUE_KEY,
    "a param value whose own `toString` navigates: its key is read wherever two values compare, the transition path among them (#2905)",
  ],
]);

/** The cell that holds each by-design and harmless verdict, as `tests/<file> › <title>`. */
const HELD_BY = new Map([
  [
    SUPERSESSION,
    "functional/navigation/pre-start-window-1610.test.ts › still allows the guard-redirect — a guard runs after the announce, not before it",
  ],
  [
    STOP_RESTART,
    "functional/navigation/reentrant-doors-2786.test.ts › control: a $stop listener of a top-level stop() still restarts the router",
  ],
  [
    DISPOSED,
    "functional/routerLifecycle/dispose.test.ts › a teardown dispose() runs can neither navigate nor restart the router",
  ],
]);

/**
 * CONTROL: the leaf of every place of the B1 census (#2786, README §4), by its
 * row ids. N12, N14, N15 and the abort half of S1 are aborts, which
 * `abort-dispatch-authority-2778.test.ts` holds.
 */
const B1_ROWS: readonly [string, string][] = [
  ["N5", "namespaces/OptionsNamespace/helpers.ts › resolveOption"],
  ["N6 N17 S5 F1 F3 R2", `${LOGGER} › #invokeCallback`],
  ["N7", `${EBN} › emitTransitionStart`],
  ["N8", "namespaces/NavigationNamespace/transition/guardPhase.ts › runStep"],
  ["N9", `${EBN} › emitTransitionLeaveApprove`],
  ["N10", `${EBN} › awaitLeaveListeners`],
  ["N11 R9", `${EBN} › emitTransitionSuccess`],
  ["N13 S1", `${EBN} › emitTransitionCancel`],
  ["N13 N16 F4", `${EBN} › emitTransitionError`],
  ["N1 B2 B4 B9 R7", "internals.ts › executeInterceptorChain"],
  [
    "N2 B5 B9 R7",
    "namespaces/RoutesNamespace/RoutesNamespace.ts › #resolveDynamicForward",
  ],
  ["N3 B3 B6 B9 R7", `${RS} › registerSingleRouteHandlers`],
  ["N3 B3 B6 B9 R7", `${RS} › commitScalarConfig`],
  ["N4 B1 B7 B9 R3 R5 R7", "internals.ts › runChecks"],
  ["N4 B7 B9 R5 R7", `${EBN} › emitDiagnostic`],
  ["B8", `${EBN} › emitRouterStart`],
  ["S2 S3 S4", `${EBN} › emitRouterStop`],
  ["S6", "namespaces/PluginsNamespace/PluginsNamespace.ts › cleanup"],
  ["F2 R8", `${RLN} › #checkGuardSync`],
  ["R1", "internals.ts › runChecks"],
  ["R4", "wiring/wireNamespaces.ts › createCompileFactory"],
  ["R6", `${EBN} › emitTreeChanged`],
];

const BY_EMITTER = "consumed:#invokeIsolated";
const BY_CODEC = "consumed:settleCodec";
const LOGGER_RESULT = "unsupported:logger-result";
const THEN_RESULT = "unsupported:then-return";

/**
 * What becomes of the value each place's calls return, derived by the walk
 * (#3112). Each verdict lists the holders the value's paths reach:
 * - `consumed:<function>` — a `catch` there takes the rejection, or an
 *   `allSettled` there whose results nothing reads;
 * - `awaited:<function>` — awaited there, or settled with its results read:
 *   `AWAITED` names the cell where the rejection refuses or rejects the
 *   navigation, and `DERIVED` follows the promise core builds around it;
 * - `returned:<name>` — handed to the application, as `next`'s result;
 * - `unsupported:<id>` — core reads nothing of it: `RESULT_UNSUPPORTED`.
 *
 * Where a parameter of a function around the call decides the walk — the
 * interceptor chain's `sanitiseNext` — the verdict names each call of that
 * function, which is one seam wrapper.
 */
const RESULTS = new Map([
  [
    `${EBN} › awaitLeaveListeners › call:LeaveFn`,
    "awaited:settleLeavePromises | consumed:settleLeavePromises",
  ],
  [`${EBN} › emitDiagnostic › emit:key`, BY_EMITTER],
  [`${EBN} › emitRouterStart › emit:events.ROUTER_START`, BY_EMITTER],
  [`${EBN} › emitRouterStop › emit:events.ROUTER_STOP`, BY_EMITTER],
  [`${EBN} › emitTransitionCancel › emit:events.TRANSITION_CANCEL`, BY_EMITTER],
  [`${EBN} › emitTransitionError › emit:events.TRANSITION_ERROR`, BY_EMITTER],
  [
    `${EBN} › emitTransitionLeaveApprove › emit:events.TRANSITION_LEAVE_APPROVE`,
    BY_EMITTER,
  ],
  [`${EBN} › emitTransitionStart › emit:events.TRANSITION_START`, BY_EMITTER],
  [
    `${EBN} › emitTransitionSuccess › emit:events.TRANSITION_SUCCESS`,
    BY_EMITTER,
  ],
  [`${EBN} › emitTreeChanged › emit:TREE_CHANGED`, BY_EMITTER],
  [`${EBN} › subscribe › call:SubscribeFn`, BY_EMITTER],
  [`${EBN} › subscribeDiagnostic › call:${short(T_DIAGNOSTIC)}`, BY_EMITTER],
  [`${EBN} › subscribeTreeChanged › call:${short(T_TREE)}`, BY_EMITTER],
  [
    `utils/event-emitter/EventEmitter.ts › #callListener › call:${short(T_EMITTER)}`,
    BY_EMITTER,
  ],
  [
    "helpers.ts › objectComparisonKey › then:Reflect.apply",
    "consumed:objectComparisonKey",
  ],
  [
    `internals.ts › executeInterceptorChain › call:${short(T_INTERCEPTORS)}`,
    "createInterceptable: awaited:#runStart | returned:next; createTernaryInterceptable: consumed:refuseAsyncInterceptor; createUnaryInterceptable: consumed:refuseAsyncInterceptor",
  ],
  [`internals.ts › runChecks › call:${short(T_CHECKS)}`, "consumed:runChecks"],
  [
    "namespaces/NavigationNamespace/transition/guardPhase.ts › runStep › call:GuardFn",
    "awaited:resolveAsyncGuard | awaited:resumeFrom",
  ],
  [
    "namespaces/OptionsNamespace/helpers.ts › resolveOption › call:DefaultParamsCallback | DefaultRouteCallback | DefaultSearchCallback",
    "consumed:resolveOption",
  ],
  [
    "namespaces/PluginsNamespace/PluginsNamespace.ts › cleanup › call:Plugin.teardown",
    "consumed:runCleanup",
  ],
  [`${RLN} › #checkGuardSync › call:GuardFn`, "consumed:warnWhenRejected"],
  [
    "namespaces/RoutesNamespace/RoutesNamespace.ts › #resolveDynamicForward › call:ForwardToCallback",
    "consumed:refuseAsyncForward",
  ],
  [`${RS} › commitScalarConfig › call:${short(T_DECODE)}`, BY_CODEC],
  [`${RS} › commitScalarConfig › call:${short(T_ENCODE)}`, BY_CODEC],
  [`${RS} › registerSingleRouteHandlers › call:Route.decodeParams`, BY_CODEC],
  [`${RS} › registerSingleRouteHandlers › call:Route.encodeParams`, BY_CODEC],
  ["types/router.ts › RouterLogger › family", LOGGER_RESULT],
  [
    `${LOGGER} › #invokeCallback › call:LogCallback`,
    "consumed:#invokeCallback",
  ],
  ["utils/reportUnhandled.ts › reportUnhandled › then:then", THEN_RESULT],
  ["utils/thenable.ts › settleThrough › then:Reflect.apply", THEN_RESULT],
  [
    `wiring/wireNamespaces.ts › createCompileFactory › call:${short(T_FACTORY)}`,
    "consumed:compileGuardFactory | consumed:validatePlugin",
  ],
]);

/** What puts each unsupported result outside the contract. */
const RESULT_UNSUPPORTED = new Map([
  [
    LOGGER_RESULT,
    "the family is a member replaced on core's own `RouterLogger`, an instance no published door hands out (#2386), and every logging call is a statement that reads nothing it returns (#3112)",
  ],
  [
    THEN_RESULT,
    "what a `then` returns when core calls it with its own `resolve` and `reject`: ignored, as the platform's promise resolution ignores it (#3112)",
  ],
]);

/** Where each unsupported result reason applies, read off the place's key and calls (#3189). */
const APPLIES = new Map<
  string,
  (key: string, calls: readonly ts.Node[]) => boolean
>([
  [LOGGER_RESULT, (key) => key === "types/router.ts › RouterLogger › family"],
  [
    THEN_RESULT,
    (_key, calls) => calls.length > 0 && calls.every((call) => callsThen(call)),
  ],
]);

/** The cell where a rejection awaited there refuses or rejects the navigation, by consumer. */
const AWAITED = new Map([
  [
    "#runStart",
    "functional/routerLifecycle/start/error-handling.test.ts › recovers FSM after async-rejecting start interceptor — subsequent start() succeeds",
  ],
  [
    "resolveAsyncGuard",
    "functional/navigation/superseded-guard-rejection-1609.test.ts › still reports a genuine guard rejection when the navigation is the one in flight",
  ],
  [
    "resumeFrom",
    "functional/navigation/navigate/async-leave-listeners.test.ts › async rejection with guards path → TRANSITION_ERROR",
  ],
  [
    "settleLeavePromises",
    "functional/navigation/navigate/async-leave-listeners.test.ts › async rejection → TRANSITION_ERROR (no guards)",
  ],
]);

const BY_REFUSAL =
  "functional/thenable-refusal-3111.test.ts › %s: refused as the throw ends the call, nothing unhandled";
const BY_PARITY =
  "functional/async-callback-parity-2836.test.ts › $name: a $form failure lands where a synchronous throw does";

/**
 * A place's consumer → the cell that goes red when a rejection it takes lands
 * anywhere but where the place's synchronous throw lands: logged, or the call
 * refused (#3189). A promise core builds around an awaited value (`DERIVED`)
 * is core's own, and `AWAITED` names the cell of the value it awaits.
 */
const CONSUMED = new Map([
  [
    "consumed:#invokeCallback",
    "functional/utils/logger/logger.test.ts › isolates an async callback rejection instead of leaking a Node unhandledRejection (#1161)",
  ],
  ["consumed:#invokeIsolated", BY_PARITY],
  ["consumed:compileGuardFactory", BY_REFUSAL],
  [
    "consumed:objectComparisonKey",
    "functional/thenable-refusal-3111.test.ts › a rejected promise is consumed, and the two values compare by identity",
  ],
  ["consumed:refuseAsyncForward", BY_REFUSAL],
  ["consumed:refuseAsyncInterceptor", BY_REFUSAL],
  ["consumed:resolveOption", BY_REFUSAL],
  [
    "consumed:runChecks",
    "functional/async-callback-parity-2836.test.ts › $position: a $form check refuses at the call and leaves nothing unhandled",
  ],
  ["consumed:runCleanup", BY_PARITY],
  ["consumed:settleCodec", BY_REFUSAL],
  [
    "consumed:settleLeavePromises",
    "functional/navigation/late-leave-rejection-2797.test.ts › is consumed whichever way the navigation ended",
  ],
  [
    "consumed:validatePlugin",
    "functional/thenable-adoption-3110.test.ts › an async plugin factory: refused, and its rejection consumed",
  ],
  [
    "consumed:warnWhenRejected",
    "functional/thenable-adoption-3110.test.ts › $place — $call",
  ],
]);

/**
 * The promises core builds around an awaited value — the promise of an
 * `async` function that awaits it, a `then` with a handler whose promise is
 * kept — by `function › async|then`, and what holds each.
 */
const DERIVED = new Map([
  ["#runStart › then", "consumed:reportUnhandled"],
  ["resolveAsyncGuard › async", "awaited:resumeFrom"],
  ["resumeFrom › async", "consumed:finishAsyncNavigation"],
]);

/**
 * CONTROL: the places class D's issues found (#3109, requirement 2), by their
 * ids. The census finds a place before any result walk runs, so a mutant that
 * takes a consumption away, or one of the walk's filters, leaves this green
 * while a verdict turns red. #2975 and #2851 are outside core.
 */
const KNOWN_D: readonly (readonly [string, string])[] = [
  ["#2797 L1 L2, X5", `${EBN} › awaitLeaveListeners › call:LeaveFn`],
  ["#2827 G1–G4, X3", `${RLN} › #checkGuardSync › call:GuardFn`],
  [
    "#2836 subscribeChanges",
    `${EBN} › subscribeTreeChanged › call:${short(T_TREE)}`,
  ],
  [
    "#2836 subscribeDiagnostic",
    `${EBN} › subscribeDiagnostic › call:${short(T_DIAGNOSTIC)}`,
  ],
  ["#2836 addCheck", `internals.ts › runChecks › call:${short(T_CHECKS)}`],
  [
    "#2836 teardown",
    "namespaces/PluginsNamespace/PluginsNamespace.ts › cleanup › call:Plugin.teardown",
  ],
  [
    "X1 X2",
    `wiring/wireNamespaces.ts › createCompileFactory › call:${short(T_FACTORY)}`,
  ],
  ["X4", `${LOGGER} › #invokeCallback › call:LogCallback`],
  [
    "the start interceptor, X7",
    `internals.ts › executeInterceptorChain › call:${short(T_INTERCEPTORS)}`,
  ],
];

/**
 * The fact's tokens — an adoption, a settle, a consumption — read as text:
 * the sample shares neither the census's types nor the walk.
 */
const TOKENS = [
  /(?<!function )\badoptThenable\(/u,
  /\b(?:[A-Z]\w*)?Promise\.allSettled\(/u,
  /\.catch\(ignoreRejection\)/u,
];

/** The files the token sample reads: code of any dialect, a declaration file too. */
const CODE_EXTENSION = /\.[cm]?[jt]sx?$/u;

/** The walk's filters: each sets a candidate aside. */
const FILTERS = ["after-hold", "narrowing", "seam", "test"];

const LAYOUT: Layout = {
  root: SRC,
  project: CORE,
  entries: exportEntries(),
  surfaces: SURFACES,
  families: FAMILIES,
  transports: new Set(TRANSPORTS.keys()),
  hops: new Set(HOPS.keys()),
  ban: "Router.ts › Router.#assertNotReentrant()",
  emitter: "utils/event-emitter/EventEmitter.ts › EventEmitter",
  adopter: "utils/thenable.ts › adoptThenable()",
  holders: new Map(),
  runners: new Set(),
};

// ---------------------------------------------------------------------------
// The census of core
// ---------------------------------------------------------------------------

describe("the census of core's calls into the application's code (#2786)", () => {
  const found = census(LAYOUT, trackedFiles(), new Set(OWN_PROTOCOL.keys()));
  const results = deriveResults(found, LAYOUT);
  const codeLines = trackedSources()
    .filter((file) => CODE_EXTENSION.test(file))
    .flatMap((file) =>
      readFileSync(file, "utf8")
        .split("\n")
        .map((line, index) => ({
          at: `${relativeTo(SRC, file)}:${index + 1}`,
          line,
        })),
    )
    .filter(({ line }) => !/^\s*(?:\/\/|\/\*|\*)/u.test(line));
  const tokenLines = TOKENS.map((token) =>
    codeLines.filter(({ line }) => token.test(line)).map(({ at }) => at),
  );

  const windowsOf = (id: string): Window[] =>
    found.windows.filter((window) => WINDOWS.get(window.key) === id);
  const titles = new Map(
    [...HELD_BY.values(), ...AWAITED.values(), ...CONSUMED.values()].map(
      (cell) => {
        const file = path.join(CORE, "tests", cell.split(" › ", 1)[0]);

        return [
          file,
          existsSync(file)
            ? cellTitlesOf(readFileSync(file, "utf8"), file.endsWith(".tsx"))
            : new Set<string>(),
        ];
      },
    ),
  );

  it("the surfaces are what the export map hands back, and the rest takes no function", () => {
    const walker = new KindWalker(found.program.getTypeChecker(), LAYOUT);

    for (const [name, type] of found.kinds.returned) {
      if (!SURFACES.has(name)) {
        walker.walkOut(type, name);
      }
    }

    expect([...walker.kinds.keys()]).toStrictEqual([]);
    expect(
      [...SURFACES.keys()].filter((name) => !found.kinds.returned.has(name)),
    ).toStrictEqual([]);
  });

  it("the kinds derived from the published types are the ledger's", () => {
    expect([...found.kinds.kinds.keys()].toSorted(byText)).toStrictEqual(
      [...KINDS.keys()].toSorted(byText),
    );
  });

  it("a kind is called at a leaf of its own type, through a transport, or not at all", () => {
    const leaves = [...KINDS].filter(([, how]) => how === LEAF);
    const carried = [...KINDS].filter(([, how]) => TRANSPORTS.has(how));

    expect([...found.reached].toSorted(byText)).toStrictEqual(
      leaves.map(([kind]) => kind).toSorted(byText),
    );
    expect(
      carried.filter(([, transport]) => !found.transported.has(transport)),
    ).toStrictEqual([]);
    expect(
      [...KINDS.values()].filter(
        (how) => how !== LEAF && how !== UNCALLED && !TRANSPORTS.has(how),
      ),
    ).toStrictEqual([]);
  });

  it("every call resolves to core, to the application's code or to a hop", () => {
    expect([...found.unclassified].toSorted(byText)).toStrictEqual([]);
    expect(found.unresolved).toStrictEqual([]);
  });

  it("every transport, hop and own protocol call accounts for a call", () => {
    expect(
      [...TRANSPORTS.keys()].filter((site) => !found.transported.has(site)),
    ).toStrictEqual([]);
    expect(
      [...HOPS.keys()].filter((prefix) => !found.hopped.has(prefix)),
    ).toStrictEqual([]);
    expect(
      [...OWN_PROTOCOL.keys()].filter((key) => !found.ownProtocol.has(key)),
    ).toStrictEqual([]);
  });

  it("the places found are the ledger", () => {
    expect([...found.places.keys()].toSorted(byText)).toStrictEqual(
      [...PLACES.keys()].toSorted(byText),
    );
    expect([...found.dispatched.keys()].toSorted(byText)).toStrictEqual(
      DISPATCHED.toSorted(byText),
    );
  });

  it("the windows are the regions whose counters the ban reads", () => {
    expect(
      found.windows.map((window) => window.key).toSorted(byText),
    ).toStrictEqual([...WINDOWS.keys()].toSorted(byText));
    expect(
      [...found.counters].filter((counter) =>
        found.windows.every((window) => !window.key.endsWith(` [${counter}]`)),
      ),
    ).toStrictEqual([]);
  });

  it("a counted place stands in its window, or every path of its callers does", () => {
    const unheld = [...PLACES]
      .filter(([, verdict]) => verdict.startsWith("counted:"))
      .filter(([key, verdict]) => {
        const windows = windowsOf(verdict.slice("counted:".length));

        return (
          windows.length === 0 ||
          (found.places.get(key) ?? []).some(
            (call) => !heldBy(call, windows, found),
          )
        );
      })
      .map(([key]) => key);

    expect(unheld).toStrictEqual([]);
  });

  it("a place with any other verdict runs outside every window", () => {
    const stale = [...PLACES]
      .filter(([, verdict]) => !verdict.startsWith("counted:"))
      .filter(([key]) => {
        const calls = found.places.get(key) ?? [];

        return (
          calls.length > 0 &&
          calls.every((call) => heldBy(call, found.windows, found))
        );
      })
      .map(([key]) => key);

    expect(stale).toStrictEqual([]);
  });

  it("every verdict is in the vocabulary, and an exception names what holds it", () => {
    const verdicts = new Set(PLACES.values());
    const outside = [...verdicts].filter(
      (verdict) =>
        verdict !== INHERITS &&
        !HELD_BY.has(verdict) &&
        !UNSUPPORTED.has(verdict) &&
        !(
          verdict.startsWith("counted:") &&
          [...WINDOWS.values()].includes(verdict.slice("counted:".length))
        ),
    );
    const unheld = [...HELD_BY].filter(([, cell]) => {
      const [file, title] = cell.split(" › ", 2);

      return !(
        titles.get(path.join(CORE, "tests", file))?.has(title ?? "") ?? false
      );
    });

    expect(outside).toStrictEqual([]);
    expect(unheld).toStrictEqual([]);
    expect(
      [...HELD_BY.keys(), ...UNSUPPORTED.keys()].filter(
        (verdict) => !verdicts.has(verdict),
      ),
    ).toStrictEqual([]);
  });

  it("CONTROL — the leaf of every place of the B1 census is found", () => {
    const owners = new Set(
      [...found.places.keys()].map((key) =>
        key.slice(0, key.lastIndexOf(" › ")),
      ),
    );
    const missing = B1_ROWS.filter(([, owner]) => !owners.has(owner)).map(
      ([rows, owner]) => `${rows}: ${owner}`,
    );

    expect(missing).toStrictEqual([]);
  });

  it("every place and dispatched leaf has a result verdict (#3112)", () => {
    expect([...results.verdicts.keys()].toSorted(byText)).toStrictEqual(
      [...RESULTS.keys()].toSorted(byText),
    );
  });

  it("each result is the walk's, path by path, and an unsupported one reaches no holder (#3112)", () => {
    const differing = [...RESULTS]
      .filter(([key, verdict]) => {
        const derived = results.verdicts.get(key) ?? "";

        return RESULT_UNSUPPORTED.has(verdict)
          ? endsOf(derived).some((end) => !end.startsWith("dropped:"))
          : derived !== verdict;
      })
      .map(([key]) => `${key} => ${results.verdicts.get(key) ?? ""}`);

    expect(differing).toStrictEqual([]);
  });

  it("a promise core builds around an awaited value reaches a holder on every path (#3112)", () => {
    expect(
      [...results.derived].toSorted(([a], [b]) => byText(a, b)),
    ).toStrictEqual([...DERIVED].toSorted(([a], [b]) => byText(a, b)));
  });

  it("every result is in the vocabulary, each kind has members, and an awaited one or a place's consumer names its cell (#3112, #3189)", () => {
    const held = [...RESULTS.values(), ...DERIVED.values()]
      .filter((verdict) => !RESULT_UNSUPPORTED.has(verdict))
      .flatMap((verdict) => endsOf(verdict));
    const takers = new Set(
      [...RESULTS.values()]
        .filter((verdict) => !RESULT_UNSUPPORTED.has(verdict))
        .flatMap((verdict) => endsOf(verdict))
        .filter((end) => end.startsWith("consumed:")),
    );
    const kinds = new Set([
      ...held.map((end) => end.slice(0, end.indexOf(":"))),
      ...[...RESULTS.values()]
        .filter((verdict) => RESULT_UNSUPPORTED.has(verdict))
        .map(() => "unsupported"),
    ]);
    const consumers = new Set(
      held
        .filter((end) => end.startsWith("awaited:"))
        .map((end) => end.slice("awaited:".length)),
    );
    const unheld = [...AWAITED.values(), ...CONSUMED.values()].filter(
      (cell) => {
        const [file, title] = cell.split(" › ", 2);

        return !(
          titles.get(path.join(CORE, "tests", file))?.has(title ?? "") ?? false
        );
      },
    );

    expect(held.filter((end) => !isHeld(end))).toStrictEqual([]);
    expect([...kinds].toSorted(byText)).toStrictEqual([
      "awaited",
      "consumed",
      "returned",
      "unsupported",
    ]);
    expect([...consumers].toSorted(byText)).toStrictEqual(
      [...AWAITED.keys()].toSorted(byText),
    );
    expect([...takers].toSorted(byText)).toStrictEqual(
      [...CONSUMED.keys()].toSorted(byText),
    );
    expect(unheld).toStrictEqual([]);
    expect(
      [...RESULT_UNSUPPORTED.keys()].filter(
        (verdict) => ![...RESULTS.values()].includes(verdict),
      ),
    ).toStrictEqual([]);
  });

  it("each unsupported result reason applies where it is written (#3189)", () => {
    const callsOf = (key: string): readonly ts.Node[] =>
      found.places.get(key) ?? found.dispatched.get(key) ?? [];
    // CONTROL: a place given another place's reason is reported.
    const planted = [
      "helpers.ts › objectComparisonKey › then:Reflect.apply",
      THEN_RESULT,
    ] as const;
    const misapplied = [...RESULTS, planted]
      .filter(([, verdict]) => RESULT_UNSUPPORTED.has(verdict))
      .filter(
        ([key, verdict]) =>
          !(APPLIES.get(verdict)?.(key, callsOf(key)) ?? false),
      )
      .map(([key, verdict]) => `${key} => ${verdict}`);
    const applies = (reason: string, key: string): boolean =>
      APPLIES.get(reason)?.(key, callsOf(key)) ?? false;

    // CONTROL: each predicate refuses a place of another kind.
    expect({
      family: applies(LOGGER_RESULT, "types/router.ts › RouterLogger › family"),
      callback: applies(
        LOGGER_RESULT,
        `${LOGGER} › #invokeCallback › call:LogCallback`,
      ),
      settle: applies(
        THEN_RESULT,
        "utils/thenable.ts › settleThrough › then:Reflect.apply",
      ),
      key: applies(
        THEN_RESULT,
        "helpers.ts › objectComparisonKey › then:Reflect.apply",
      ),
    }).toStrictEqual({
      family: true,
      callback: false,
      settle: true,
      key: false,
    });
    expect([...APPLIES.keys()].toSorted(byText)).toStrictEqual(
      [...RESULT_UNSUPPORTED.keys()].toSorted(byText),
    );
    expect(misapplied).toStrictEqual([`${planted[0]} => ${planted[1]}`]);
  });

  it("each filter of the walk sets a candidate aside, so none is vacuous (#3112)", () => {
    expect([...results.discarded.keys()].toSorted(byText)).toStrictEqual(
      FILTERS,
    );
  });

  it("CONTROL — the census finds the places class D's issues found (#3112)", () => {
    const missing = KNOWN_D.filter(
      ([, key]) => !found.places.has(key) && !found.dispatched.has(key),
    ).map(([ids, key]) => `${ids}: ${key}`);

    expect(missing).toStrictEqual([]);
  });

  it("the token sample: every adoption, settle and refusal's consumption a text scan finds is one a walk reaches (#3112)", () => {
    expect(tokenLines.map((lines) => lines.length > 0)).toStrictEqual(
      TOKENS.map(() => true),
    );
    expect(
      tokenLines.flat().filter((line) => !results.reached.has(line)),
    ).toStrictEqual([]);
  });
});

// ---------------------------------------------------------------------------
// Fixtures: each spelling the census reads, on a synthetic source
// ---------------------------------------------------------------------------

describe("the census reads every spelling (#2786)", () => {
  const SYNTHETIC = path.join(SRC, "__census_synthetic__");

  const TYPES = `
    export type Listener = (value: number) => void;
    export type StringListener = (value: string) => void;
    export type Later = () => void;
    export type Hook = () => void;
    export type Made = () => void;
    export type Factory = () => Made;
    export type Tag = (parts: TemplateStringsArray) => string;
    export type Ctor = new () => object;
    export type Handler = (event: string) => void;
    export type Watcher = () => void;
    export interface Options {
      readonly onValue: Listener;
      readonly later: Later;
      readonly hooks: readonly Hook[];
      readonly make: Factory;
      readonly either: Listener | StringListener;
      readonly tag: Tag;
      readonly Thing: Ctor;
      readonly thenable: PromiseLike<number>;
    }
    export interface Checker { check(value: number): void }
    export interface Bag { log: (message: string) => void }
    export interface Api {
      register(handler: Handler): void;
      validator: Checker | null;
      readonly bag: Bag;
      readonly nested: { readonly subscribe: (cb: Watcher) => void };
    }
  `;
  const EMITTER = `
    export class Emitter {
      readonly #listeners: ((value: number) => void)[] = [];
      on(listener: (value: number) => void): void { this.#listeners.push(listener); }
      emit(value: number): void { for (const listener of this.#listeners) { listener(value); } }
    }
  `;
  const MACHINE = `
    import { Emitter } from "./emitter";
    import type { Options, Watcher } from "./types";
    interface Deps { readonly fire: () => void }
    const Base = class {};
    export class Machine extends Base {
      #depth = 0;
      #busy = false;
      readonly #emitter = new Emitter();
      readonly #options: Options;
      readonly #deps: Deps = { fire: () => { this.#options.hooks[1]?.(); } };
      constructor(options: Options) { super(); this.#options = options; }
      isDispatching(): boolean { return this.#depth > 0; }
      isBusy(): boolean { return this.#busy; }
      #assertNotReentrant(): void { if (this.isDispatching() || this.isBusy()) { throw new Error("reentrant"); } }
      go(): void { this.#assertNotReentrant(); }
      dispatch(): void {
        this.#depth++;
        try {
          this.#options.onValue(1);
          this.#emitter.emit(1);
          [1].forEach(() => { this.#options.later(); });
          this.#helper();
          this.#deps.fire();
        } finally {
          this.#depth--;
        }
      }
      #helper(): void { this.#options.hooks[0]?.(); }
      #shared(): void { this.#options.make()(); }
      busy(): void { this.#busy = true; try { this.#shared(); } finally { this.#busy = false; } }
      idle(): void { this.#shared(); }
      raisesOnly(): void { this.#depth++; try { this.#options.either(1 as never); } finally { void 0; } }
      lowersOnly(): void { try { void this.#options.tag\`x\`; } finally { this.#depth--; } }
      subscribe(): void { this.#emitter.on((value) => { this.#options.onValue(value); }); }
      build(): object { return new this.#options.Thing(); }
      settle(): void { void Promise.resolve(this.#options.thenable); }
      settleOwn(): void { void Promise.resolve(1).catch(() => undefined); }
      watch(cb: Watcher): void { cb(); }
      #run(step: () => void): void { step(); }
      run(): void { this.#run(() => undefined); }
    }
  `;
  const INDEX = `
    import { Machine } from "./machine";
    import type { Api, Options } from "./types";
    export { Machine } from "./machine";
    export function create(options: Options): Api {
      const machine = new Machine(options);
      const api: Api = {
        register(handler) { handler("ready"); },
        validator: null,
        bag: { log: () => undefined },
        nested: { subscribe: (cb) => { machine.watch(cb); } },
      };
      api.validator?.check(1);
      api.bag.log("created");
      return api;
    }
  `;
  const overrides = new Map(
    Object.entries({
      "types.ts": TYPES,
      "emitter.ts": EMITTER,
      "machine.ts": MACHINE,
      "index.ts": INDEX,
    }).map(([name, text]) => [path.join(SYNTHETIC, name), text]),
  );
  const layout: Layout = {
    root: SYNTHETIC,
    project: CORE,
    entries: ["index.ts"],
    surfaces: new Map([["Api", "types.ts"]]),
    families: ["types.ts › Checker"],
    transports: new Set(["emitter.ts › Emitter.#listeners"]),
    hops: new Set(["machine.ts › Deps", "machine.ts › Machine.#run()"]),
    ban: "machine.ts › Machine.#assertNotReentrant()",
    emitter: "emitter.ts › Emitter",
    adopter: "adopt.ts › adoptThenable()",
    holders: new Map(),
    runners: new Set(),
  };
  const found = census(
    layout,
    [...overrides.keys()],
    new Set([
      "machine.ts › settleOwn › then:Promise.resolve",
      "machine.ts › settleOwn › then:catch",
    ]),
    overrides,
  );
  const held = (key: string): boolean[] =>
    (found.places.get(key) ?? []).map((call) =>
      heldBy(call, found.windows, found),
    );

  it("a kind from a parameter, a method, a writable member, a factory's result, a container and a nested surface", () => {
    expect([...found.kinds.kinds.keys()].toSorted(byText)).toStrictEqual([
      "types.ts › Bag.log",
      "types.ts › Checker.*",
      "types.ts › Factory",
      "types.ts › Handler",
      "types.ts › Hook",
      "types.ts › Later",
      "types.ts › Listener",
      "types.ts › Made",
      "types.ts › StringListener",
      "types.ts › Tag",
      "types.ts › Watcher",
    ]);
  });

  it("a direct call, a call through a union, a tagged template and a family", () => {
    expect([...found.places.keys()].toSorted(byText)).toStrictEqual([
      "index.ts › create › call:Bag.log",
      "index.ts › register › call:Handler",
      "machine.ts › #helper › call:Hook",
      "machine.ts › #shared › call:Factory",
      "machine.ts › #shared › call:Made",
      "machine.ts › dispatch › call:Later",
      "machine.ts › dispatch › call:Listener",
      "machine.ts › dispatch › emit:1",
      "machine.ts › fire › call:Hook",
      "machine.ts › lowersOnly › call:Tag",
      "machine.ts › raisesOnly › call:Listener | StringListener",
      "machine.ts › settle › then:Promise.resolve",
      "machine.ts › watch › call:Watcher",
      "types.ts › Checker › family",
    ]);
  });

  it("the emitter dispatches its own transport and a closure handed to `on`", () => {
    expect([...found.dispatched.keys()].toSorted(byText)).toStrictEqual([
      "emitter.ts › emit › call:Emitter.#listeners",
      "machine.ts › subscribe › call:Listener",
    ]);
    expect([...found.transported.keys()]).toStrictEqual([
      "emitter.ts › Emitter.#listeners",
    ]);
  });

  it("a hop, an own protocol call, and a `new` of the application's constructor left unclassified", () => {
    expect([...found.hopped.keys()].toSorted(byText)).toStrictEqual([
      "machine.ts › Deps",
      "machine.ts › Machine.#run()",
    ]);
    expect([...found.ownProtocol].toSorted(byText)).toStrictEqual([
      "machine.ts › settleOwn › then:catch",
      "machine.ts › settleOwn › then:Promise.resolve",
    ]);
    expect([...found.unclassified]).toStrictEqual(["types.ts › Ctor"]);
    expect(found.unresolved).toStrictEqual([]);
  });

  it("a window needs a raise before the `try` and a lowering in its `finally`", () => {
    expect([...found.counters].toSorted(byText)).toStrictEqual([
      "#busy",
      "#depth",
    ]);
    expect(
      found.windows.map((window) => window.key).toSorted(byText),
    ).toStrictEqual([
      "machine.ts › busy [#busy]",
      "machine.ts › dispatch [#depth]",
    ]);
    expect(
      held("machine.ts › raisesOnly › call:Listener | StringListener"),
    ).toStrictEqual([false]);
    expect(held("machine.ts › lowersOnly › call:Tag")).toStrictEqual([false]);
  });

  it("a window holds its own lines and every-caller paths, not a function handed on or a second caller", () => {
    expect(held("machine.ts › dispatch › call:Listener")).toStrictEqual([true]);
    expect(held("machine.ts › dispatch › emit:1")).toStrictEqual([true]);
    expect(held("machine.ts › #helper › call:Hook")).toStrictEqual([true]);
    expect(held("machine.ts › fire › call:Hook")).toStrictEqual([true]);
    expect(held("machine.ts › dispatch › call:Later")).toStrictEqual([false]);
    expect(held("machine.ts › #shared › call:Made")).toStrictEqual([false]);
  });
});

// ---------------------------------------------------------------------------
// Fixtures: each spelling and each shape the result walk reads
// ---------------------------------------------------------------------------

describe("the result walk reads every spelling and every shape (#3112)", () => {
  const SYNTHETIC = path.join(SRC, "__results_synthetic__");

  const TYPES = `
    export type Listener = (value: number) => unknown;
    export type Hook = () => unknown;
    export type Later = () => unknown;
    export type Handler = (value: number) => unknown;
    export type Guard = () => unknown;
    export type Next = () => unknown;
    export type Interceptor = (next: Next) => unknown;
    export interface Validator { check(value: number): unknown }
    export interface Options {
      readonly onValue: Listener;
      readonly hooks: readonly Hook[];
      readonly later: Later;
      readonly handlers: ReadonlyMap<string, Handler>;
      readonly validator: Validator;
      readonly guard: Guard;
      readonly intercept: Interceptor;
    }
  `;
  const ADOPT = `
    export function adoptThenable(value: unknown): Promise<unknown> | undefined {
      return value instanceof Promise ? value : undefined;
    }
    export const ignore = (): undefined => undefined;
    export const IntrinsicPromise = Promise;
  `;
  const EMITTER = `
    import { adoptThenable, ignore } from "./adopt";
    export class Emitter {
      readonly #listeners: ((value: number) => unknown)[] = [];
      on(listener: (value: number) => unknown): void { this.#listeners.push(listener); }
      emit(value: number): void { for (const listener of this.#listeners) { this.#invoke(listener, value); } }
      #invoke(listener: (value: number) => unknown, value: number): void {
        const result = listener(value);
        adoptThenable(result)?.catch(ignore);
      }
    }
  `;
  const MACHINE = `
    import { adoptThenable, ignore, IntrinsicPromise } from "./adopt";
    import { Emitter } from "./emitter";
    import type { Handler, Options } from "./types";
    export class Machine {
      readonly #options: Options;
      readonly #handlers: ReadonlyMap<string, Handler>;
      readonly #emitter = new Emitter();
      #stored: unknown;
      constructor(options: Options) { this.#options = options; this.#handlers = options.handlers; }

      direct(): void { adoptThenable(this.#options.onValue(1))?.catch(ignore); }
      directDropped(): void { this.#options.onValue(2); }
      optional(): void { adoptThenable(this.#options.hooks[0]?.())?.catch(ignore); }
      optionalDropped(): void { this.#options.hooks[1]?.(); }
      wrapped(): void { const run = (): unknown => this.#options.later(); adoptThenable(run())?.catch(ignore); }
      wrappedDropped(): void { const runDropped = (): void => { this.#options.later(); }; runDropped(); }
      fromMap(): void { adoptThenable(this.#handlers.get("a")?.(1))?.catch(ignore); }
      fromMapDropped(): void { this.#handlers.get("b")?.(2); }
      method(): void { adoptThenable(this.#options.validator.check(1))?.catch(ignore); }
      methodDropped(): void { this.#options.validator.check(2); }

      narrowed(): boolean {
        const answer = this.#options.guard();
        if (typeof answer === "boolean") { return answer; }
        adoptThenable(answer)?.catch(ignore);
        return false;
      }
      unconsumed(): boolean {
        const answer = this.#options.guard();
        if (typeof answer === "boolean") { return answer; }
        const pending = adoptThenable(answer);
        return pending === undefined;
      }
      #produce(): unknown { return this.#options.onValue(3); }
      produced(): void { adoptThenable(this.#produce())?.catch(ignore); }
      async #awaitIt(): Promise<void> { await adoptThenable(this.#options.onValue(4)); }
      awaitCaller(): void { this.#awaitIt().catch(ignore); }
      async #awaitLost(): Promise<void> { await adoptThenable(this.#options.onValue(5)); }
      lostCaller(early: boolean): void {
        const pending = this.#awaitLost();
        if (early) { throw new Error("left"); }
        pending.catch(ignore);
      }
      chained(): void { void adoptThenable(this.#options.onValue(6))?.then(ignore).catch(ignore); }
      chainedDropped(): void { void adoptThenable(this.#options.onValue(7))?.then(ignore); }
      intercepted(): void { adoptThenable(this.#options.intercept(() => this.#options.onValue(8)))?.catch(ignore); }
      store(): void { this.#stored = this.#options.onValue(9); }
      drain(): void { adoptThenable(this.#stored)?.catch(ignore); }
      subscribe(): void { this.#emitter.on((value) => this.#options.onValue(value)); }
      fire(): void { this.#emitter.emit(10); }
      #run(sanitise?: (value: unknown) => unknown): unknown {
        const value = this.#options.onValue(11);
        return sanitise === undefined ? value : sanitise(value);
      }
      seamA(): void { adoptThenable(this.#run())?.catch(ignore); }
      seamB(): void { this.#run((value) => { adoptThenable(value)?.catch(ignore); return undefined; }); }

      #settle(promises: Promise<unknown>[], aborted: boolean): Promise<void> {
        return new Promise<void>((resolve) => {
          if (aborted) { void Promise.allSettled(promises); resolve(); return; }
          void IntrinsicPromise.allSettled(promises).then(() => { resolve(); });
        });
      }
      #settleEarly(promises: Promise<unknown>[], aborted: boolean): Promise<void> {
        return new Promise<void>((resolve) => {
          if (aborted) { resolve(); return; }
          void Promise.allSettled(promises).then(() => { resolve(); });
        });
      }
      leave(aborted: boolean): Promise<void> | undefined {
        let promises: Promise<unknown>[] | undefined;
        for (const hook of this.#options.hooks) {
          const pending = adoptThenable(hook());
          if (pending !== undefined) { promises ??= []; promises.push(pending); }
        }
        return promises === undefined ? undefined : this.#settle(promises, aborted);
      }
      leaveEarly(aborted: boolean): Promise<void> | undefined {
        let promises: Promise<unknown>[] | undefined;
        for (const hook of this.#options.hooks) {
          const pending = adoptThenable(hook());
          if (pending !== undefined) { promises ??= []; promises.push(pending); }
        }
        return promises === undefined ? undefined : this.#settleEarly(promises, aborted);
      }
    }
  `;
  const INDEX = `
    import { Machine } from "./machine";
    import type { Options } from "./types";
    export function create(options: Options): Machine { return new Machine(options); }
  `;
  const overrides = new Map(
    Object.entries({
      "types.ts": TYPES,
      "adopt.ts": ADOPT,
      "emitter.ts": EMITTER,
      "machine.ts": MACHINE,
      "index.ts": INDEX,
    }).map(([name, text]) => [path.join(SYNTHETIC, name), text]),
  );
  const layout: Layout = {
    root: SYNTHETIC,
    project: CORE,
    entries: ["index.ts"],
    surfaces: new Map(),
    families: [],
    transports: new Set(["emitter.ts › Emitter.#invoke().listener"]),
    hops: new Set(),
    ban: "machine.ts › Machine.#assertNotReentrant()",
    emitter: "emitter.ts › Emitter",
    adopter: "adopt.ts › adoptThenable()",
    holders: new Map(),
    runners: new Set(),
  };
  const found = census(
    layout,
    [...overrides.keys()],
    new Set(["emitter.ts › #invoke › then:catch"]),
    overrides,
  );
  const results = deriveResults(found, layout);
  // The fixture's own promise calls are protocol places to the census, and
  // core's own here: the comparison leaves them out.
  const verdictsOf = (keys: readonly string[]): [string, string][] =>
    keys.map((key) => [key, results.verdicts.get(key) ?? "<no place>"]);

  it("CONTROL — a call spelled directly, with `?.()`, in a wrapper closure, through a `Map` value or as an options method: found, held and lost", () => {
    const expected: [string, string][] = [
      ["machine.ts › direct › call:Listener", "consumed:direct"],
      ["machine.ts › directDropped › call:Listener", "dropped:directDropped"],
      ["machine.ts › optional › call:Hook", "consumed:optional"],
      ["machine.ts › optionalDropped › call:Hook", "dropped:optionalDropped"],
      ["machine.ts › run › call:Later", "consumed:wrapped"],
      ["machine.ts › runDropped › call:Later", "dropped:runDropped"],
      ["machine.ts › fromMap › call:Handler", "consumed:fromMap"],
      ["machine.ts › fromMapDropped › call:Handler", "dropped:fromMapDropped"],
      ["machine.ts › method › call:Validator.check", "consumed:method"],
      [
        "machine.ts › methodDropped › call:Validator.check",
        "dropped:methodDropped",
      ],
    ];

    expect(verdictsOf(expected.map(([key]) => key))).toStrictEqual(expected);
  });

  it("a narrowing, an adoption nothing consumes, a return, an await, a chain, a hand-off, a field, the emitter and a seam", () => {
    const expected: [string, string][] = [
      ["machine.ts › narrowed › call:Guard", "consumed:narrowed"],
      ["machine.ts › unconsumed › call:Guard", "dropped:unconsumed"],
      ["machine.ts › #produce › call:Listener", "consumed:produced"],
      ["machine.ts › #awaitIt › call:Listener", "awaited:#awaitIt"],
      ["machine.ts › #awaitLost › call:Listener", "awaited:#awaitLost"],
      ["machine.ts › chained › call:Listener", "consumed:chained"],
      ["machine.ts › chainedDropped › call:Listener", "dropped:chainedDropped"],
      ["machine.ts › intercepted › call:Interceptor", "consumed:intercepted"],
      ["machine.ts › intercepted › call:Listener", "returned:next"],
      ["machine.ts › store › call:Listener", "consumed:drain"],
      ["machine.ts › subscribe › call:Listener", "consumed:#invoke"],
      ["machine.ts › fire › emit:10", "consumed:#invoke"],
      [
        "emitter.ts › #invoke › call:Emitter.#invoke().listener",
        "consumed:#invoke",
      ],
      [
        "machine.ts › #run › call:Listener",
        "seamA: consumed:seamA; seamB: consumed:seamB",
      ],
    ];

    expect(verdictsOf(expected.map(([key]) => key))).toStrictEqual(expected);
  });

  it("an early exit that skips the settle drops the value, and a promise built around an awaited one is followed past a throw", () => {
    expect(
      verdictsOf([
        "machine.ts › leave › call:Hook",
        "machine.ts › leaveEarly › call:Hook",
      ]),
    ).toStrictEqual([
      ["machine.ts › leave › call:Hook", "awaited:#settle | consumed:#settle"],
      [
        "machine.ts › leaveEarly › call:Hook",
        "awaited:#settleEarly | dropped:#settleEarly",
      ],
    ]);
    expect(
      [...results.derived].toSorted(([a], [b]) => byText(a, b)),
    ).toStrictEqual([
      ["#awaitIt › async", "consumed:awaitCaller"],
      ["#awaitLost › async", "consumed:lostCaller | dropped:lostCaller"],
    ]);
  });

  it("every place of the fixture is one of the spellings and shapes above, or its own promise calls", () => {
    expect(
      [...results.verdicts.keys()]
        .filter((key) => !signOf(key).startsWith("then:"))
        .toSorted(byText),
    ).toStrictEqual(
      [
        "emitter.ts › #invoke › call:Emitter.#invoke().listener",
        "machine.ts › #awaitIt › call:Listener",
        "machine.ts › #awaitLost › call:Listener",
        "machine.ts › #produce › call:Listener",
        "machine.ts › #run › call:Listener",
        "machine.ts › chained › call:Listener",
        "machine.ts › chainedDropped › call:Listener",
        "machine.ts › direct › call:Listener",
        "machine.ts › directDropped › call:Listener",
        "machine.ts › fire › emit:10",
        "machine.ts › fromMap › call:Handler",
        "machine.ts › fromMapDropped › call:Handler",
        "machine.ts › intercepted › call:Interceptor",
        "machine.ts › intercepted › call:Listener",
        "machine.ts › leave › call:Hook",
        "machine.ts › leaveEarly › call:Hook",
        "machine.ts › method › call:Validator.check",
        "machine.ts › methodDropped › call:Validator.check",
        "machine.ts › narrowed › call:Guard",
        "machine.ts › optional › call:Hook",
        "machine.ts › optionalDropped › call:Hook",
        "machine.ts › run › call:Later",
        "machine.ts › runDropped › call:Later",
        "machine.ts › store › call:Listener",
        "machine.ts › subscribe › call:Listener",
        "machine.ts › unconsumed › call:Guard",
      ].toSorted(byText),
    );
  });
});
