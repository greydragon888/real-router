// packages/core/src/namespaces/PluginsNamespace/PluginsNamespace.ts

import { DIAGNOSTIC, POSITION } from "../../internals";
import { adoptThenable } from "../../utils/thenable";
import { EVENTS_MAP, EVENT_METHOD_NAMES, LOGGER_CONTEXT } from "./constants";
import { validateNotDisposed, validatePlugin } from "./validators";

import type {
  DefaultDependencies,
  Plugin,
  Unsubscribe,
  PluginFactory,
} from "../../types";
import type { PluginsDependencies } from "./types";

/** Captured like the deciding seven, but this one BUILDS the guarantee (#2073). */
const freeze = Object.freeze;

/** A started plugin's cleanup; it returns what the plugin's `teardown` did. */
type Cleanup = () => unknown;

/**
 * Runs a cleanup, and hands its failure — a throw, or a rejection of what
 * `teardown` returned — to the one report its call site makes (#2836).
 */
function runCleanup(cleanup: Cleanup, report: (error: unknown) => void): void {
  try {
    adoptThenable(cleanup())?.catch(report);
  } catch (error) {
    report(error);
  }
}

/**
 * Independent namespace for managing plugins.
 *
 * Static methods handle validation (called by facade).
 * Instance methods handle storage and business logic.
 */
export class PluginsNamespace<
  Dependencies extends DefaultDependencies = DefaultDependencies,
> {
  readonly #plugins = new Set<PluginFactory<Dependencies>>();
  readonly #unsubscribes = new Set<Unsubscribe>();

  #deps!: PluginsDependencies<Dependencies>;

  // =========================================================================
  // Static validation methods (called by facade before instance methods)
  // Proxy to functions in validators.ts for separation of concerns
  // =========================================================================

  static validatePlugin(plugin: Plugin): void {
    validatePlugin(plugin);
  }

  static validateNotDisposed(isDisposed: boolean): void {
    validateNotDisposed(isDisposed);
  }

  // =========================================================================
  // Dependency injection
  // =========================================================================

  setDependencies(deps: PluginsDependencies<Dependencies>): void {
    this.#deps = deps;
  }

  // =========================================================================
  // Instance methods (trust input - already validated by facade)
  // =========================================================================

  /**
   * Returns the number of registered plugins — the count the facade hands
   * `usePlugin:count`.
   */
  count(): number {
    return this.#plugins.size;
  }

  /**
   * Registers one or more plugin factories.
   * Returns unsubscribe function to remove all added plugins.
   * The facade has asked the checks standing at `usePlugin:count` and
   * `usePlugin:entry`.
   *
   * @param factories - The factories of the call, past the facade's checks
   */
  use(...factories: PluginFactory<Dependencies>[]): Unsubscribe {
    this.#deps.emitDiagnostic(
      DIAGNOSTIC.USE_PLUGIN_COUNT,
      this.#plugins.size + factories.length,
    );

    // Fast path for single plugin (common case)
    if (factories.length === 1) {
      const factory = factories[0];
      const cleanup = this.#startPlugin(factory);

      this.#plugins.add(factory);

      let unsubscribed = false;

      const unsubscribe: Unsubscribe = () => {
        if (unsubscribed) {
          return;
        }

        unsubscribed = true;
        this.#plugins.delete(factory);
        this.#unsubscribes.delete(unsubscribe);
        runCleanup(cleanup, this.#reportCleanupError);
      };

      this.#unsubscribes.add(unsubscribe);

      return unsubscribe;
    }

    // Deduplicate within the batch
    const seenInBatch = this.#deduplicateBatch(factories);

    // Track successfully initialized plugins for cleanup
    const initializedPlugins: {
      factory: PluginFactory<Dependencies>;
      cleanup: Cleanup;
    }[] = [];

    // Initialize deduplicated plugins sequentially
    try {
      for (const plugin of seenInBatch) {
        const cleanup = this.#startPlugin(plugin);

        initializedPlugins.push({ factory: plugin, cleanup });
      }
    } catch (error) {
      // Rollback on failure - cleanup all initialized plugins
      for (const { cleanup } of initializedPlugins) {
        runCleanup(cleanup, this.#reportInstallCleanupError);
      }

      throw error;
    }

    // Commit phase - add to registry
    for (const { factory } of initializedPlugins) {
      this.#plugins.add(factory);
    }

    // Return unsubscribe function
    let unsubscribed = false;

    const unsubscribe: Unsubscribe = () => {
      if (unsubscribed) {
        return;
      }

      unsubscribed = true;
      this.#unsubscribes.delete(unsubscribe);

      for (const { factory } of initializedPlugins) {
        this.#plugins.delete(factory);
      }

      for (const { cleanup } of initializedPlugins) {
        runCleanup(cleanup, this.#reportCleanupError);
      }
    };

    this.#unsubscribes.add(unsubscribe);

    return unsubscribe;
  }

  /**
   * Returns registered plugin factories.
   */
  getAll(): PluginFactory<Dependencies>[] {
    return [...this.#plugins];
  }

  /**
   * Disposes all registered plugins by running their teardown callbacks
   * and removing event listener subscriptions.
   * Active disposal is required because plugins have an active lifecycle
   * (event subscriptions, teardown hooks).
   * Named "dispose" (not "clear") because there is active cleanup to perform.
   */
  disposeAll(): void {
    for (const unsubscribe of this.#unsubscribes) {
      unsubscribe();
    }

    this.#plugins.clear();
    this.#unsubscribes.clear();
  }

  // =========================================================================
  // Private methods
  // =========================================================================

  /**
   * The report of a cleanup the returned unsubscribe or `dispose()` runs. Bare
   * `router`: both run this teardown (#2821).
   */
  readonly #reportCleanupError = (error: unknown): void => {
    this.#deps.logger.error("router", "Error during cleanup:", error);
  };

  /** The report of a cleanup that runs inside the `usePlugin` call. */
  readonly #reportInstallCleanupError = (error: unknown): void => {
    this.#deps.logger.error(LOGGER_CONTEXT, "Cleanup error:", error);
  };

  /**
   * Deduplicates the batch; each repeat in it emits
   * `USE_PLUGIN_DUPLICATE_IN_BATCH`. A factory an earlier call registered is
   * not looked for.
   */
  #deduplicateBatch(
    plugins: PluginFactory<Dependencies>[],
  ): Set<PluginFactory<Dependencies>> {
    const seenInBatch = new Set<PluginFactory<Dependencies>>();

    for (const plugin of plugins) {
      if (seenInBatch.has(plugin)) {
        this.#deps.emitDiagnostic(DIAGNOSTIC.USE_PLUGIN_DUPLICATE_IN_BATCH);
      } else {
        seenInBatch.add(plugin);
      }
    }

    return seenInBatch;
  }

  #startPlugin(pluginFactory: PluginFactory<Dependencies>): Cleanup {
    // Asked again here, not only at the facade: see `validateNotDisposed`.
    // A batch that meets a disposed router rolls back like any failed factory.
    PluginsNamespace.validateNotDisposed(this.#deps.isDisposed());

    const appliedPlugin = this.#deps.compileFactory(pluginFactory);

    PluginsNamespace.validatePlugin(appliedPlugin);
    this.#deps.runChecks(POSITION["usePlugin:plugin"], appliedPlugin);

    freeze(appliedPlugin);

    // Collect all unsubscribe functions
    const removeEventListeners: Unsubscribe[] = [];

    // Subscribe plugin methods to corresponding router events
    for (const methodName of EVENT_METHOD_NAMES) {
      if (methodName in appliedPlugin) {
        if (typeof appliedPlugin[methodName] === "function") {
          removeEventListeners.push(
            this.#deps.addEventListener(
              EVENTS_MAP[methodName],
              appliedPlugin[methodName],
            ),
          );

          if (methodName === "onStart" && this.#deps.canNavigate()) {
            this.#deps.emitDiagnostic(
              DIAGNOSTIC.PLUGIN_AFTER_START,
              methodName,
            );
          }
        } else {
          this.#deps.emitDiagnostic(
            DIAGNOSTIC.USE_PLUGIN_HOOK_NOT_FUNCTION,
            methodName,
          );
        }
      }
    }

    const cleanup: Cleanup = () => {
      for (const removeListener of removeEventListeners) {
        removeListener();
      }

      if (typeof appliedPlugin.teardown !== "function") {
        return;
      }

      // eslint-disable-next-line @typescript-eslint/no-confusing-void-expression -- the void-typed teardown's runtime value goes to `runCleanup`, which consumes a thenable (#2836)
      const result: unknown = appliedPlugin.teardown();

      return result;
    };

    // Asked once more after the last application code of the start: nothing
    // has registered this plugin yet, so a `dispose()` from in here never
    // reached it, and it is torn down before the refusal.
    if (this.#deps.isDisposed()) {
      runCleanup(cleanup, this.#reportInstallCleanupError);
    }

    PluginsNamespace.validateNotDisposed(this.#deps.isDisposed());

    return cleanup;
  }
}
