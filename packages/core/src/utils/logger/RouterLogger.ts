// packages/core/src/utils/logger/RouterLogger.ts

import { assertLoggerConfig } from "../../guards";
import { LOG_LEVELS, LEVEL_CONFIGS } from "./constants";

import type {
  LogLevel,
  LoggerConfig,
  LogLevelConfig,
  LogCallback,
} from "../../types";

/**
 * Intrinsics captured at module load (#1971).
 *
 * ⚑ These DECIDE — each answers "what is on this object" for a value this module
 * did not build, so read off the live global they are the weakest point of every
 * check built on them. `guards.ts` states the doctrine and its measurement: one
 * naive `Object.hasOwn` polyfill walked straight through five sibling readers
 * while the single captured guard held.
 *
 * ⚠ Capture narrows the window from "any time after boot" to "before this module
 * loads". It does not close it — a shim evaluated ahead of core still wins
 * (#1798), which is the doctrine's own caveat and travels with it.
 */
const hasOwn = Object.hasOwn;

/**
 * Internal config type with required callbackIgnoresLevel
 * (always initialized to false)
 */
interface InternalLoggerConfig {
  level: LogLevelConfig;
  callback?: LogCallback | undefined;
  callbackIgnoresLevel: boolean;
}

/**
 * Logger class for centralized logging with configurable levels and callbacks.
 *
 * Features:
 * - Three log levels: log, warn, error
 * - Configurable threshold filtering (all, warn-error, error-only, none)
 * - Optional callback for custom log processing
 * - Callback can optionally ignore level threshold
 * - Context-based message formatting
 *
 * @example
 * ```ts
 * import { logger } from './Logger';
 *
 * // Configure logger
 * logger.configure({ level: 'warn-error' });
 *
 * // Use logger
 * logger.log('router.navigate', 'Navigation started'); // Won't show (below threshold)
 * logger.warn('router', 'Deprecated API used'); // Will show
 * ```
 */
export class RouterLogger {
  /** Internal configuration storage using private field */
  readonly #config: InternalLoggerConfig = {
    level: "all",
    // ⚑ Declared here even though the type makes it optional (#2138). `callback`
    // is both WRITTEN and READ on this record — `configure` assigns it and
    // `getConfig` returns it — so an absent own key sends both through the
    // prototype: an ambient `Object.prototype.callback` setter swallows the
    // sink, and a getter-only one makes an ordinary `configure` call THROW.
    // Present as an own key, neither can be reached.
    callback: undefined,
    callbackIgnoresLevel: false,
  };

  /** Cached numeric threshold value for performance (avoids repeated lookups) */
  #currentThreshold = 0;

  /**
   * True while the user callback is executing — one fact, two readers. The
   * nested-message skip in `#invokeCallback` keeps a callback that calls
   * `logger.*` from recursing (#791; console output is unaffected), and
   * `Router.#assertNotReentrant` refuses a synchronous navigation started from
   * the callback (#2786), through {@link isInCallback}.
   */
  #inCallback = false;

  /**
   * @param config - Optional initial configuration (level / callback /
   *   callbackIgnoresLevel), applied once at construction.
   *
   * Each router owns its own `RouterLogger` instance, built from
   * `options.logger` in the `Router` constructor. This replaces the former
   * process-global singleton whose `configure()` leaked across every router in
   * the process — the last `createRouter` won (#724).
   */
  constructor(config?: Partial<LoggerConfig>) {
    if (config) {
      this.configure(config);
    }
  }

  /** Whether the user callback is on the stack. */
  isInCallback(): boolean {
    return this.#inCallback;
  }

  /**
   * Configures the logger with new settings.
   *
   * @param config - Partial configuration to merge with existing config
   * @param config.level - Minimum log level to output ('all' | 'warn-error' | 'error-only' | 'none')
   * @param config.callback - Optional callback function to receive log messages
   * @param config.callbackIgnoresLevel - If true, callback receives all messages regardless of level
   *
   * @example
   * ```ts
   * // Set minimum level to warnings
   * logger.configure({ level: 'warn-error' });
   *
   * // Add custom callback that ignores level
   * logger.configure({
   *   callback: (level, context, message) => {
   *     sendToAnalytics({ level, context, message });
   *   },
   *   callbackIgnoresLevel: true
   * });
   * ```
   */
  configure(config: Partial<LoggerConfig>): void {
    // ⚑ Validated HERE, through the same door the constructor uses (#1814 /
    // #1842). This method is PUBLIC, so it cannot assume its input was screened
    // — and reading the caller's object independently of `assertLoggerConfig`
    // lets a field answer one thing to the type check and another to the store.
    // The guard reads each field once and hands back core's own record;
    // everything below reads THAT.
    //
    // ⚠ "Read each field ONCE into a local — an unstable getter must not be
    // re-read between validation and storage (#1162)" is NOT the mechanism:
    // reading once into a local pins the REFERENCE, not the checked value. The
    // `typeof` gate lives in `guards.ts` and does not reach here, and the pair
    // below would coerce `level` twice MORE on its own —
    // `hasOwn(LEVEL_CONFIGS, level)` computes a property key and
    // `LEVEL_CONFIGS[level]` computes it again. Measured: a bag whose `toString`
    // answers a valid level and then a bogus one passes the membership test and
    // indexes `undefined`, so `#currentThreshold` is never set and
    // `level: "none"` — the setting that suppresses everything — lets warnings
    // through, with no error anywhere.
    const validated = assertLoggerConfig(config);
    const level = validated.level;

    if (level !== undefined) {
      this.#config.level = level;
      this.#currentThreshold = LEVEL_CONFIGS[level];
    }

    // `hasOwn`, not `!== undefined`: an explicit `callback: undefined` CLEARS
    // the sink, and the normalised record carries presence for exactly that.
    if (hasOwn(validated, "callback")) {
      this.#config.callback = validated.callback;
    }

    if (validated.callbackIgnoresLevel !== undefined) {
      this.#config.callbackIgnoresLevel = validated.callbackIgnoresLevel;
    }
  }

  /**
   * Returns the current logger configuration.
   *
   * @returns Current configuration object with level, callback, and callbackIgnoresLevel
   *
   * @example
   * ```ts
   * const config = logger.getConfig();
   * console.log(config.level); // 'warn'
   * console.log(config.callbackIgnoresLevel); // false
   * ```
   */
  getConfig(): LoggerConfig {
    return {
      level: this.#config.level,
      callback: this.#config.callback,
      callbackIgnoresLevel: this.#config.callbackIgnoresLevel,
    };
  }

  /**
   * Logs an informational message at 'log' level.
   *
   * This is the lowest severity level. Messages are shown when level is 'all'.
   *
   * @param context - The call a reader can look up: `router` where several
   *   doors reach one message, or `router.<door>` for one of them (#2461)
   * @param message - Main log message
   * @param args - Additional arguments to log (objects, arrays, etc.)
   *
   * @example
   * ```ts
   * logger.log('router.navigate', 'Navigation started', { from: '/home', to: '/about' });
   * // Output: [router.navigate] Navigation started { from: '/home', to: '/about' }
   * ```
   */
  log(context: string, message: string, ...args: unknown[]): void {
    this.#writeLog("log", context, message, args);
  }

  /**
   * Logs a warning message at 'warn' level.
   *
   * Use for deprecation notices, non-critical issues, or potential problems.
   * Messages are shown when level is 'all' or 'warn-error'.
   *
   * @param context - The call a reader can look up — see {@link RouterLogger.log}
   * @param message - Warning message
   * @param args - Additional arguments to log
   *
   * @example
   * ```ts
   * logger.warn('router', 'Using deprecated API', { method: 'oldNavigate' });
   * // Output: [router] Using deprecated API { method: 'oldNavigate' }
   * ```
   */
  warn(context: string, message: string, ...args: unknown[]): void {
    this.#writeLog("warn", context, message, args);
  }

  /**
   * Logs an error message at 'error' level.
   *
   * Use for critical errors, exceptions, or failures that require attention.
   * Messages are shown when level is 'all', 'warn-error', or 'error-only'.
   *
   * @param context - The call a reader can look up — see {@link RouterLogger.log}
   * @param message - Text that follows `[context]` in the console line
   * @param args - Additional arguments to log (often error objects)
   *
   * @example
   * ```ts
   * logger.error('router.navigate', 'Navigation failed', new Error('Route not found'));
   * // Output: [router.navigate] Navigation failed Error: Route not found
   * ```
   */
  error(context: string, message: string, ...args: unknown[]): void {
    this.#writeLog("error", context, message, args);
  }

  /**
   * Central logging method that coordinates console output and callback invocation.
   *
   * This method implements the core logging logic:
   * 1. Early exit optimization for 'none' level (unless callback ignores level)
   * 2. Level threshold comparison for console output filtering
   * 3. Delegates to #writeToConsole and #invokeCallback
   *
   * @param level - Log level ('log' | 'warn' | 'error')
   * @param context - Context identifier
   * @param message - Text that follows `[context]` in the console line
   * @param args - Additional arguments
   *
   * @private
   */
  #writeLog(
    level: LogLevel,
    context: string,
    message: string,
    args: unknown[],
  ): void {
    // Early exit optimization: if level is 'none' and callback doesn't ignore level,
    // skip all processing (both console and callback)
    // Stryker disable next-line BlockStatement: equivalent — emptying this early-exit block falls through, but at level "none" the downstream guards already yield no output: #writeToConsole skips (threshold 3 > every message level) and #invokeCallback returns (this branch runs only when callbackIgnoresLevel is false). Pure perf shortcut; the ConditionalExpression →true sibling on this line stays killed (not silenced here).
    if (this.#config.level === "none" && !this.#config.callbackIgnoresLevel) {
      return;
    }

    // Convert message level to numeric value for threshold comparison
    // LOG_LEVELS: { log: 0, warn: 1, error: 2 }
    const messageLevelValue = LOG_LEVELS[level];

    // Determine if this message should skip console output
    // Example: if threshold is 'warn' (1), then 'log' messages (0) are skipped
    const shouldSkipConsole = messageLevelValue < this.#currentThreshold;

    // Console output (respects level threshold)
    if (!shouldSkipConsole) {
      this.#writeToConsole(level, context, message, args);
    }

    // Callback handling (may ignore level threshold based on config)
    this.#invokeCallback(level, context, message, shouldSkipConsole, args);
  }

  /**
   * Writes a formatted log message to the console.
   *
   * Features:
   * - Formats message with context: "[Context] message"
   * - Uses appropriate console method (log/warn/error)
   * - Safe: checks for console existence (for non-browser environments)
   *
   * @param level - Console method to use ('log' | 'warn' | 'error')
   * @param context - Context identifier (prepended to message if present)
   * @param message - Log message
   * @param args - Additional arguments to pass to console
   *
   * @private
   */
  #writeToConsole(
    level: LogLevel,
    context: string,
    message: string,
    args: unknown[],
  ): void {
    // Safety check: ensure console exists and has the required method
    // This is important for environments like Node.js tests or edge cases
    if (
      typeof console !== "undefined" &&
      typeof console[level] === "function"
    ) {
      // Format message with context bracket notation for visual clarity
      // Note: formatting is done inside the check to avoid unnecessary string allocation
      // when console is not available
      const formattedMessage = context ? `[${context}] ${message}` : message;

      console[level](formattedMessage, ...args);
    }
  }

  /**
   * Invokes the configured callback with log data, respecting level settings.
   *
   * Complex logic handling:
   * 1. Skip if no callback configured
   * 2. Skip if callback respects level AND message is below threshold
   * 3. Call callback with error handling (prevents callback errors from breaking logger)
   *
   * The callbackIgnoresLevel flag enables two modes:
   * - false (default): callback only receives messages that pass threshold (same as console)
   * - true: callback receives ALL messages regardless of threshold (useful for analytics)
   *
   * @param level - Log level
   * @param context - Context identifier
   * @param message - Log message
   * @param shouldSkipConsole - Whether console output was skipped (used for level logic)
   * @param args - Additional arguments
   *
   * @private
   */
  #invokeCallback(
    level: LogLevel,
    context: string,
    message: string,
    shouldSkipConsole: boolean,
    args: unknown[],
  ): void {
    // Early exit: no callback configured, or callback respects level and message is filtered
    if (
      !this.#config.callback ||
      (!this.#config.callbackIgnoresLevel && shouldSkipConsole)
    ) {
      return;
    }

    // Re-entrancy guard: a callback calling logger.* re-enters here via
    // #writeLog → #invokeCallback. Skip the nested invocation so the pattern is
    // a safe no-op (console output already happened in #writeLog) instead of
    // recursing to a swallowed RangeError (#791).
    if (this.#inCallback) {
      return;
    }

    // Wrap callback invocation in try-catch to prevent user code errors
    // from breaking the logger or causing cascading failures
    this.#inCallback = true;
    try {
      // An async callback (`(...) => Promise<void>` is assignable to the
      // void-typed LogCallback) returns a Promise whose rejection would otherwise
      // leak as a Node `unhandledRejection` — process-fatal under
      // the default `--unhandled-rejections=throw`. Read the runtime
      // return and isolate it like core's subscribe (#944): duck-check the
      // thenable + `.catch` into the same console.error sink a sync throw uses
      // (#1161).
      // eslint-disable-next-line @typescript-eslint/no-confusing-void-expression -- read the runtime Promise of a void-typed async callback (#1161)
      const result: unknown = this.#config.callback(
        level,
        context,
        message,
        ...args,
      );

      if (
        result !== null &&
        result !== undefined &&
        typeof (result as PromiseLike<unknown>).then === "function"
      ) {
        Promise.resolve(result as PromiseLike<unknown>).catch(
          (error: unknown) => {
            this.#reportError("[router] Error in async callback:", error);
          },
        );
      }
    } catch (error) {
      // Fallback error reporting if the callback throws synchronously
      this.#reportError("[router] Error in callback:", error);
    } finally {
      this.#inCallback = false;
    }
  }

  // Report a callback error via console.error directly — never call the logger
  // (would recurse). Shared by the sync-throw catch and the async-rejection
  // `.catch` (#1161). Console-safety guard mirrors #writeToConsole.
  #reportError(message: string, error: unknown): void {
    if (typeof console !== "undefined" && typeof console.error === "function") {
      console.error(message, error);
    }
  }
}
