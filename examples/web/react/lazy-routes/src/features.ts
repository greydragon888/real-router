import { getRoutesApi } from "@real-router/core/api";

import type { Route } from "@real-router/core";
import type { Router } from "@real-router/core/types";
import type { ComponentType } from "react";

/** What a feature's module exports. */
export interface FeatureModule {
  /** The routes under the feature's mount route, as the module declares them. */
  routes: Route[];
  /** Rendered on the mount route and on every route under it. */
  Page: ComponentType;
}

/** A feature the shell knows by its mount route and loads on demand. */
export interface Feature {
  /** The name of the mount route the shell declares. */
  name: string;
  label: string;
  load: () => Promise<FeatureModule>;
}

export type FeatureState =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "loaded"; module: FeatureModule }
  | { status: "failed"; error: Error };

const IDLE: FeatureState = { status: "idle" };

/** The path of `path`, without its query and its fragment. */
function pathOf(path: string): string {
  return path.split(/[?#]/, 1)[0];
}

/**
 * Loads each feature's module once and adds its routes under the feature's
 * mount route. The UI reads each feature's state through `subscribe` and
 * `state`; a state is replaced, never changed, so a snapshot stays as it was.
 */
export class FeatureLoader {
  readonly features: readonly Feature[];
  readonly #router: Router;
  readonly #states = new Map<string, FeatureState>();
  readonly #pending = new Map<string, Promise<FeatureModule>>();
  readonly #listeners = new Set<() => void>();

  constructor(router: Router, features: readonly Feature[]) {
    this.#router = router;
    this.features = features;
  }

  state(name: string): FeatureState {
    return this.#states.get(name) ?? IDLE;
  }

  /** Bound, so `useSyncExternalStore` takes it as it is. */
  readonly subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);

    return () => {
      this.#listeners.delete(listener);
    };
  };

  /** The feature whose mount route's path is `path` or a prefix of it. */
  owning(path: string): Feature | undefined {
    const target = pathOf(path);

    return this.features.find((feature) => {
      const mount = this.#router.buildPath(feature.name);

      return target === mount || target.startsWith(`${mount}/`);
    });
  }

  /**
   * The feature's module, its routes added. Callers that ask while it loads
   * share one load; a load that failed is tried again on the next call.
   */
  load(name: string): Promise<FeatureModule> {
    const current = this.state(name);

    if (current.status === "loaded") {
      return Promise.resolve(current.module);
    }

    const pending = this.#pending.get(name);

    if (pending !== undefined) {
      return pending;
    }

    const feature = this.features.find((entry) => entry.name === name);

    if (feature === undefined) {
      return Promise.reject(new Error(`No feature is named "${name}"`));
    }

    const loading = feature
      .load()
      .then((module) => {
        getRoutesApi(this.#router).add(module.routes, { parent: name });
        this.#settle(name, { status: "loaded", module });

        return module;
      })
      .catch((error: unknown) => {
        this.#settle(name, {
          status: "failed",
          error: error instanceof Error ? error : new Error(String(error)),
        });

        throw error;
      });

    this.#pending.set(name, loading);
    this.#set(name, { status: "loading" });

    return loading;
  }

  #settle(name: string, state: FeatureState): void {
    this.#pending.delete(name);
    this.#set(name, state);
  }

  #set(name: string, state: FeatureState): void {
    this.#states.set(name, state);

    for (const listener of this.#listeners) {
      listener();
    }
  }
}
