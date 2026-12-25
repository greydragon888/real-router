// packages/logger-plugin/src/plugin.ts

import {
  createGroupManager,
  supportsConsoleGroups,
} from "./internal/console-groups";
import {
  formatErrorLabel,
  formatRouteName,
  formatTiming,
  createTransitionLabel,
} from "./internal/formatting";
import { getParamsDiff, logParamsDiff } from "./internal/params-diff";
import { createPerformanceTracker } from "./internal/performance-marks";
import { now } from "./internal/timing";

import type { GroupManager } from "./internal/console-groups";
import type {
  PerformanceSpan,
  PerformanceTracker,
} from "./internal/performance-marks";
import type { LoggerPluginConfig } from "./types";
import type {
  NavigationOptions,
  Plugin,
  RouterError,
  State,
} from "@real-router/core";

/** A transition whose start the plugin heard and whose end it has not. */
interface HeardTransition {
  /** Every event of one transition carries this object in its state (#2779). */
  readonly context: State["context"];
  readonly startTime: number | null;
  readonly label: string;
  readonly span: PerformanceSpan | undefined;
}

export class LoggerPlugin {
  readonly #logLifecycle: boolean;
  readonly #logTransition: boolean;
  readonly #logError: boolean;

  readonly #shouldLogParams: boolean;
  readonly #shouldShowTiming: boolean;

  readonly #prefix: string;
  readonly #context: string;

  readonly #groups: GroupManager;
  readonly #perf: PerformanceTracker;

  // Opened by `onStart`, which a plugin registered after `start()` does not hear.
  #lifetime: PerformanceSpan | undefined = undefined;
  #transition: HeardTransition | undefined = undefined;

  constructor(config: Required<LoggerPluginConfig>) {
    this.#logLifecycle = config.level === "all";
    this.#logTransition = config.level !== "none" && config.level !== "errors";
    this.#logError = config.level !== "none";

    this.#shouldLogParams = this.#logTransition && config.showParamsDiff;
    this.#shouldShowTiming = config.showTiming;

    this.#prefix = `[${config.context}]`;
    this.#context = config.context;

    this.#groups = createGroupManager(supportsConsoleGroups());
    this.#perf = createPerformanceTracker(
      config.usePerformanceMarks,
      config.context,
    );
  }

  getPlugin(): Plugin {
    return {
      onStart: () => {
        this.#lifetime = this.#perf.start("router:start");

        if (this.#logLifecycle) {
          console.log(`${this.#prefix} Router started`);
        }
      },

      onStop: () => {
        this.#groups.close();

        this.#lifetime?.end("router:stop", "router:lifetime");
        this.#lifetime = undefined;

        if (this.#logLifecycle) {
          console.log(`${this.#prefix} Router stopped`);
        }
      },

      onTransitionStart: (toState: State, fromState?: State) => {
        // A plugin registered earlier can cancel a transition as it starts. Its
        // end is then heard before its start, and the group and the mark of that
        // start are left to the next one.
        this.#resetTransitionState();

        // A console.group is itself console output — open it only when the
        // transition log below will populate it, so level "none"/"errors" stay
        // silent instead of emitting an empty expandable group per transition
        // (#794). Close (#resetTransitionState) is idempotent, so it is unchanged.
        if (this.#logTransition) {
          this.#groups.open("Router transition");
        }

        const fromRoute = formatRouteName(fromState);
        const toRoute = formatRouteName(toState);
        const label = createTransitionLabel(fromRoute, toRoute);

        this.#transition = {
          context: toState.context,
          startTime: this.#shouldShowTiming ? now() : null,
          label,
          span: this.#perf.start(`router:transition-start:${label}`),
        };

        if (this.#logTransition) {
          console.log(`${this.#prefix} Transition: ${fromRoute} → ${toRoute}`, {
            from: fromState,
            to: toState,
          });

          this.#logParamsIfNeeded(toState, fromState);
        }
      },

      onTransitionLeaveApprove: (toState: State, fromState?: State) => {
        const transition = this.#transitionOf(toState);

        transition?.span?.mark(`router:leave-approved:${transition.label}`);

        if (this.#logTransition) {
          console.log(`${this.#prefix} Leave approved`, {
            to: toState,
            from: fromState,
          });
        }
      },

      onTransitionSuccess: (
        toState: State,
        fromState: State | undefined,
        opts: NavigationOptions,
      ) => {
        const transition = this.#transitionOf(toState);

        transition?.span?.end(
          `router:transition-end:${transition.label}`,
          `router:transition:${transition.label}`,
        );

        if (this.#logTransition) {
          const timing = formatTiming(transition?.startTime ?? null, now);
          // `replace()` announces the state it revalidated as a success, and no
          // transition ends with it.
          const line = opts.revalidate
            ? `State revalidated: ${formatRouteName(fromState)} → ${formatRouteName(toState)}`
            : `Transition success${timing}`;

          console.log(`${this.#prefix} ${line}`, {
            to: toState,
            from: fromState,
          });
        }

        if (transition) {
          this.#resetTransitionState();
        }
      },

      onTransitionCancel: (toState: State, fromState?: State) => {
        const transition = this.#transitionOf(toState);

        transition?.span?.end(
          `router:transition-cancel:${transition.label}`,
          `router:transition-cancelled:${transition.label}`,
        );

        if (this.#logTransition) {
          const timing = formatTiming(transition?.startTime ?? null, now);

          console.warn(`${this.#prefix} Transition cancelled${timing}`, {
            to: toState,
            from: fromState,
          });
        }

        // Core runs one transition at a time, so a cancel leaves none running.
        this.#resetTransitionState();
      },

      onTransitionError: (
        toState: State | undefined,
        fromState: State | undefined,
        err: RouterError | Error,
      ) => {
        // Core also reports a failure that starts no transition here, and
        // may do so while another transition runs. A transition's own error
        // carries a `toState` with that transition's `context`, so another one
        // is logged without the transition's timing or marks and leaves its
        // group open (#2779).
        const transition = this.#transitionOf(toState);

        transition?.span?.end(
          `router:transition-error:${transition.label}`,
          `router:transition-failed:${transition.label}`,
        );

        // A console may throw on an error it cannot print, and the group of the
        // transition that ended closes all the same. Core logs the throw.
        try {
          if (this.#logError) {
            const timing = formatTiming(transition?.startTime ?? null, now);

            console.error(
              `${this.#prefix} Transition error: ${formatErrorLabel(err)}${timing}`,
              {
                error: err,
                stack: err.stack,
                to: toState,
                from: fromState,
              },
            );
          }
        } finally {
          if (transition) {
            this.#resetTransitionState();
          }
        }
      },

      teardown: () => {
        // Removed from a running router, the plugin hears no end that would
        // clear its marks.
        this.#lifetime?.drop();
        this.#resetTransitionState();
      },
    };
  }

  #logParamsIfNeeded(toState: State, fromState?: State): void {
    if (!this.#shouldLogParams || !fromState) {
      return;
    }

    if (toState.name !== fromState.name) {
      return;
    }

    // Diff both channels (RFC-4 M2 / #1548): path params and query search are
    // separate now, so a query-only change (pagination) shows under `search`.
    const paramsDiff = getParamsDiff(fromState.params, toState.params);
    const searchDiff = getParamsDiff(fromState.search, toState.search);

    if (paramsDiff) {
      logParamsDiff(paramsDiff, this.#context, "params");
    }

    if (searchDiff) {
      logParamsDiff(searchDiff, this.#context, "search");
    }
  }

  /**
   * The transition in flight, when an event that carries `toState` is its own.
   * Core also announces ends no start came before — a revalidation, a
   * not-found commit — and a plugin registered while a transition runs hears
   * its end alone (#3194).
   */
  #transitionOf(toState: State | undefined): HeardTransition | undefined {
    return toState?.context === this.#transition?.context
      ? this.#transition
      : undefined;
  }

  #resetTransitionState(): void {
    this.#groups.close();
    this.#transition?.span?.drop();
    this.#transition = undefined;
  }
}
