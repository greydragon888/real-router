import {
  errorCodes,
  events,
  RouterError,
  UNKNOWN_ROUTE,
} from "@real-router/core";
import { isExpectedRejection } from "@real-router/core/utils";

import { depositHydrationState } from "./hydrationScratchpad";

import type { PluginApi } from "@real-router/core/api";
import type {
  PathReading,
  Router,
  SerializedRouterState,
  State,
} from "@real-router/core/types";

const LOGGER_CONTEXT = "ssr-utils";
const NAMESPACE = "hydration";

/**
 * What `state.context.hydration` holds on the commit `completeHydration()`
 * makes (#3234). `keepsPage` is `true` when that commit stays on the page the
 * server rendered — the same route with the same params, the query (or a
 * not-found page's path) taken from the address — and `false` when it moves
 * to another page. The listeners of that commit see it; it is removed when the
 * navigation settles.
 */
export interface HydrationMark {
  readonly completes: true;
  readonly keepsPage: boolean;
}

const KEEPS_PAGE: HydrationMark = Object.freeze({
  completes: true,
  keepsPage: true,
});
const LEAVES_PAGE: HydrationMark = Object.freeze({
  completes: true,
  keepsPage: false,
});

/** A router a URL plugin extends: it reads the address and holds it. */
export type UrlRouter = Router & {
  getLocation: () => string;
  holdAddress: () => () => void;
};

/** What {@link installCompletion} hands to the start it wraps. */
export interface Completion {
  /**
   * The start answered `state`: the server's state, which the step moves from,
   * another page's, or what a `start` interceptor answered in its place.
   */
  readonly started: (state: State | undefined) => void;
  /**
   * The start failed with `error`: the step is removed, the hold ends, and a
   * step taken while the start ran rejects with `error`.
   */
  readonly abandon: (error: unknown) => void;
}

interface Claim {
  write: (state: State, value: HydrationMark) => void;
  release: () => void;
}

/** The router as a URL plugin extends it, or `undefined` without one. */
export function urlRouterOf(router: Router): UrlRouter | undefined {
  const url = router as Partial<UrlRouter>;

  return typeof url.getLocation === "function" &&
    typeof url.holdAddress === "function"
    ? (router as UrlRouter)
    : undefined;
}

/**
 * The same state: the same route with the same params and query, and for two
 * not-found states the same path. `left` is absent on a stopped router, and
 * `validation-plugin` refuses to compare an absent state.
 */
export function isSameState(
  router: Router,
  left: State | undefined,
  right: State,
): boolean {
  return right.name === UNKNOWN_ROUTE
    ? left?.name === UNKNOWN_ROUTE && left.path === right.path
    : left !== undefined && router.areStatesEqual(left, right, false);
}

// A cancel, core's own or one a guard or a listener raised. An application's
// error that only carries the code is a failure.
const isCancellation = (error: unknown): boolean =>
  error instanceof RouterError &&
  error.code === errorCodes.TRANSITION_CANCELLED;

/** The reaction that keeps a dropped step from being reported unhandled. */
const ignoreRejection = (): undefined => undefined;

/** What {@link complete} answers when its navigation is cancelled. */
interface Cancelled {
  readonly error: unknown;
}

/**
 * The step's one line for a failure core does not report: its warning for a
 * refusal or a cancel the router expects — the router then stays on a state
 * the address does not show — and an error for any other.
 */
function reportFailure(api: PluginApi, error: unknown): void {
  if (isExpectedRejection(error)) {
    api.logger.warn(
      LOGGER_CONTEXT,
      "completeHydration: the router stays on the page the server rendered",
      error,
    );

    return;
  }

  api.logger.error(LOGGER_CONTEXT, "Unexpected completeHydration error", error);
}

/**
 * Holds the address and puts `completeHydration()` on `router` before the
 * start that commits the server's state (#3234). The step, taken after the
 * UI's first render, moves the router from that state to the one `address`
 * shows, and then ends the hold. It waits for the start and for any navigation
 * that runs, and moves only while the router is still on the server's state
 * and the browser on the address it opened: a navigation that takes the router
 * elsewhere ends it — with what refuses an address that cannot be read, which
 * only the step names — and after a newer navigation supersedes the step's own,
 * or a call for the page shown cancels it (#3513), it moves once more. A failure
 * of the start's own transition removes the step and ends the hold at once, so a
 * navigation that commits in its place writes its address. So does a navigation
 * made in the place of a start whose path shows no page, and a stop of the
 * router after that transition began.
 *
 * A listener or a name the router refuses throws before the address is
 * held, with nothing left registered: the router has one hold, and the one
 * another call took stays.
 */
export function installCompletion(
  router: UrlRouter,
  api: PluginApi,
  payload: SerializedRouterState,
  address: string,
): Completion {
  // The address hold, taken once the step is registered.
  const hold: { release?: () => void } = {};
  const release = (): void => {
    hold.release?.();
  };
  const removers: (() => void)[] = [];
  let removeMember: (() => void) | undefined;
  let starting = true;
  // A router started again after a stop has a state too, and no step.
  let stopped = false;
  let startContext: object | undefined;
  // The start's failure, which a step taken while the start ran rejects with.
  let failure: { readonly error: unknown } | undefined;
  let running: State | undefined;
  // The transitions that started, the start's own included, and the calls core
  // refused while one ran.
  let calls = 0;
  // The contexts of the transitions that ended: a listener called before the
  // step's can end a navigation inside its announce, so its end can reach the
  // step before its start does.
  const ended = new WeakSet<object>();
  let adopted: State | undefined;
  // The step's wait for the start to end, while the start runs.
  const waiting: (() => void)[] = [];
  // The step's wait for the navigation that runs to settle.
  const settling: (() => void)[] = [];
  // The step, taken once.
  let step: Promise<void> | undefined;
  // The rejections the step leaves to core to report.
  const reportedByCore = new Set<unknown>();

  const keep = (remove: () => void): void => {
    removers.push(remove);
  };

  // Core's remover runs once, and a later call does nothing.
  const dropMember = (): void => {
    removeMember?.();
  };

  const uninstall = (): void => {
    dropMember();

    for (const remove of removers.splice(0)) {
      remove();
    }
  };

  const settle = (toState?: State): void => {
    if (toState !== undefined) {
      ended.add(toState.context);
    }

    running = undefined;

    for (const resume of settling.splice(0)) {
      resume();
    }
  };

  const letGo = (): void => {
    dropMember();
    release();
  };

  // A cancel or an error of the start's own transition.
  const failsStart = (toState: State): void => {
    if (toState.context === startContext) {
      letGo();
    }
  };

  // The start's own transition is the first to start while it runs; a start
  // that commits a not-found page starts none, and its commit comes first. Over
  // a path that shows no page the start has neither, and the first is that of a
  // navigation made in its place.
  const takesStart = (toState: State): void => {
    if (startContext !== undefined) {
      return;
    }

    if (api.readPath(payload.path).state === undefined) {
      startContext = {};
      letGo();
    } else {
      startContext = toState.context;
    }
  };

  const endStart = (): void => {
    starting = false;

    for (const resume of waiting.splice(0)) {
      resume();
    }
  };

  // The server's state, while the router stands on it; a stopped router
  // stands on none. The step looks only once the start has set `adopted`, so
  // its check narrows the type.
  const onServerState = (): State | undefined =>
    adopted !== undefined && isSameState(router, router.getState(), adopted)
      ? adopted
      : undefined;

  // One move from `from`, the server's state. Answers the cancel of its
  // navigation when a newer call ends it, and `undefined` when the step is
  // over. Throws what the move fails with.
  const attempt = async (from: State): Promise<Cancelled | undefined> => {
    const here = router.getLocation();

    // The browser no longer shows the address it opened: a traversal moved
    // it off that entry — the URL plugin returns it from one the router
    // refused, later, and a commit before that would rewrite the entry the
    // traversal landed on — or a script rewrote the address in place. At the
    // server's path, as the router prints it, the router and the address
    // agree. The check reads the address, not the entry.
    if (here !== address) {
      if (here === from.path) {
        return undefined;
      }

      throw new RouterError(errorCodes.TRANSITION_CANCELLED, {
        path: here,
        message:
          "completeHydration: the browser no longer shows the address it opened",
      });
    }

    const before = calls;
    const cancelled = await complete(
      router,
      api,
      from,
      api.readPath(address),
      payload,
      reportedByCore,
    );

    // A move that committed — the server-state check below ends it too — or
    // a call after the step's own, which superseded it or, made for the page
    // shown, cancelled it (#3513).
    if (cancelled === undefined || calls > before + 1) {
      return cancelled;
    }

    // A stop cancels it too, and so does a not-found page, which commits
    // without a start.
    if (onServerState() === undefined) {
      return undefined;
    }

    // A cancel nothing took over — a guard's or a listener's — refuses the
    // move.
    throw cancelled.error;
  };

  // What refuses the address, once the application has taken the router off the
  // server's state. Where it did so before the step moved, nothing else names
  // it: the step's move, which reads the address, does not run. The rejection is
  // core's, which starts no transition, so the router stays where it is. A stop
  // ended the step, so nothing is read after one.
  const refuseUnreadableAddress = async (): Promise<void> => {
    if (stopped) {
      return;
    }

    const reading = api.readPath(address);

    if (reading.refused === undefined) {
      return;
    }

    reportedByCore.add(reading.refused);

    await reading.navigate();
  };

  const takeStep = async (): Promise<void> => {
    if (starting) {
      await new Promise<void>((resolve) => {
        waiting.push(resolve);
      });
    }

    dropMember();

    try {
      if (failure !== undefined) {
        throw failure.error;
      }

      // The cancel of the step's last move a newer call ended.
      let superseded: unknown;
      let supersedes = 0;

      // A navigation that runs is never superseded: the step waits for it,
      // and moves only if the router is still on the server's state.
      for (
        let from = onServerState();
        from !== undefined;
        from = onServerState()
      ) {
        if (running !== undefined) {
          await new Promise<void>((resolve) => {
            settling.push(resolve);
          });

          continue;
        }

        // One move more after a newer call ends the step's own.
        if (supersedes > 1) {
          throw superseded;
        }

        const cancelled = await attempt(from);

        if (cancelled === undefined) {
          return;
        }

        superseded = cancelled.error;
        supersedes += 1;
      }

      await refuseUnreadableAddress();
    } catch (error) {
      // Each failure is one line at most. The start's failure is the start's
      // to report, and core reports an error of the step's navigation it does
      // not expect. The line for a refusal or a cancel the router expects says
      // that the router stays on the server's state, so there is none when the
      // application has left it by now.
      if (
        failure === undefined &&
        !reportedByCore.has(error) &&
        !(isExpectedRejection(error) && onServerState() === undefined)
      ) {
        reportFailure(api, error);
      }

      throw error;
    } finally {
      uninstall();
      release();
    }
  };

  // The body runs a microtask after the first call, so every call, one from
  // a listener of the step's own navigation included, hands back this
  // promise.
  const completeHydration = (): Promise<void> => {
    if (step === undefined) {
      step = Promise.resolve().then(takeStep);
      step.catch(ignoreRejection);
    }

    return step;
  };

  try {
    keep(
      api.addEventListener(events.TRANSITION_START, (toState: State) => {
        if (!ended.has(toState.context)) {
          running = toState;
        }

        calls += 1;
        takesStart(toState);
      }),
    );
    keep(
      api.addEventListener(events.TRANSITION_SUCCESS, (toState: State) => {
        settle(toState);
        takesStart(toState);
      }),
    );
    keep(
      api.addEventListener(
        events.TRANSITION_ERROR,
        (toState: State | undefined) => {
          // Core reports a failure that starts no transition on this event
          // too, while another transition runs (#2779): only a transition's
          // own error settles it.
          if (running === undefined || toState?.context === running.context) {
            settle(toState);
          } else {
            calls += 1;
          }

          // A failure before any transition starts names no state.
          if (toState !== undefined) {
            failsStart(toState);
          }
        },
      ),
    );
    keep(
      api.addEventListener(events.TRANSITION_CANCEL, (toState: State) => {
        // A transition a newer one supersedes is cancelled before the newer
        // one starts, so the cancelled one is the one that runs.
        settle(toState);
        failsStart(toState);
      }),
    );
    keep(
      api.addEventListener(events.ROUTER_STOP, () => {
        // Before the start's own transition a stop is the one `start()` makes
        // of a router that shows no page, and the step belongs to the start
        // that follows. One that ends this start rejects it, and `abandon`
        // removes the step.
        if (startContext === undefined) {
          return;
        }

        stopped = true;
        uninstall();
        release();
      }),
    );
    removeMember = api.extendRouter({ completeHydration });
  } catch (error) {
    uninstall();

    throw error;
  }

  hold.release = router.holdAddress();

  return {
    started: (state) => {
      // A guard that redirects makes the start resolve with the page it led to,
      // which is not the server's, and a `start` interceptor may answer nothing.
      if (state?.context === startContext) {
        adopted = state;
      }

      endStart();
    },
    abandon: (error) => {
      failure = { error };
      uninstall();
      release();
      endStart();
    },
  };
}

/**
 * The step's move to the address: to the state it shows, the not-found page
 * included, or into the refusal of an address that shows none. A cancel of its
 * navigation is answered, for the step to judge. Any other failure rejects. A
 * rejection of its navigation core does not expect goes into `reportedByCore`
 * first, whether or not it carries a cancel's code: core writes its line for
 * it.
 */
async function complete(
  router: UrlRouter,
  api: PluginApi,
  adopted: State,
  reading: PathReading,
  payload: SerializedRouterState,
  reportedByCore: Set<unknown>,
): Promise<Cancelled | undefined> {
  let claim: Claim | undefined;
  let restore: (() => void) | undefined;
  // `navigate` returned its promise: core's net holds what follows.
  let navigating = false;

  try {
    const { state: target } = reading;
    // The same page: the same route with the same params. Two not-found
    // states are one page whatever their paths.
    const mark =
      target !== undefined &&
      router.areStatesEqual(
        { ...target, search: adopted.search },
        adopted,
        false,
      )
        ? KEEPS_PAGE
        : LEAVES_PAGE;

    if (target !== undefined) {
      claim = claimNamespace(api);
      claim?.write(target, mark);
      restore = depositHydrationState(router, payload);
    }

    // A state that differs from the adopted one only in a key its path hides
    // prints the same path. A check that refuses it throws from the call.
    const navigation = reading.navigate({
      replace: true,
      force: true,
      forceDeactivate: true,
    });

    navigating = true;
    clearMark(await navigation, mark);

    return undefined;
  } catch (error) {
    if (navigating && !isExpectedRejection(error)) {
      reportedByCore.add(error);
    }

    if (isCancellation(error)) {
      return { error };
    }

    throw error;
  } finally {
    restore?.();
    claim?.release();
  }
}

/** Claims the `hydration` namespace, or reports why it cannot. */
function claimNamespace(api: PluginApi): Claim | undefined {
  try {
    return api.claimContextNamespace(NAMESPACE);
  } catch (error) {
    api.logger.warn(
      LOGGER_CONTEXT,
      `completeHydration: the "${NAMESPACE}" context namespace is held by another plugin, so the commit is not marked`,
      error,
    );

    return undefined;
  }
}

/** Removes the completion's mark from the state it committed. */
function clearMark(state: State, mark: HydrationMark): void {
  const context = state.context as Record<string, unknown>;

  if (context[NAMESPACE] === mark) {
    Reflect.deleteProperty(context, NAMESPACE);
  }
}
