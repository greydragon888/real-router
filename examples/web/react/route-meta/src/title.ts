import { APP_NAME, pageTitle } from "./meta";

import type { PluginFactory } from "@real-router/core";

/**
 * Writes the title of every state the router commits into `target` — the
 * document in the app, a plain object in the tests.
 */
export function titlePluginFactory(target: { title: string }): PluginFactory {
  return (router) => ({
    onTransitionSuccess(toState) {
      const title = pageTitle(router, toState);

      target.title = title === APP_NAME ? APP_NAME : `${title} · ${APP_NAME}`;
    },
  });
}
