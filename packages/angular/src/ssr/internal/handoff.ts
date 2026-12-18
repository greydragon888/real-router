import { InjectionToken, makeStateKey } from "@angular/core";

/**
 * The `TransferState` key of the state the server's router rendered, as the
 * JSON `serializeRouterState` prints: `startServerRouter` writes it on a render
 * that serves a request, and `provideClientRouter` hydrates from it and
 * removes it.
 */
export const ROUTER_STATE_KEY = makeStateKey<string>(
  "@real-router/angular:ssrState",
);

/**
 * Provided by the configuration `startServerRouter` hands back, so it is in
 * every application a server renders with it: `provideClientRouter` refuses
 * to run where it finds it.
 */
export const SERVER_ROUTER = new InjectionToken<true>("SERVER_ROUTER");
