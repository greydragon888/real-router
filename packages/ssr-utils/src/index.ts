export { createRequestScope } from "./createRequestScope";

export type { RequestLike, RequestScope } from "./createRequestScope";

export {
  LoaderNotFound,
  LoaderRedirect,
  LoaderTimeout,
  withTimeout,
} from "./errors";

export { getStaticPaths } from "./getStaticPaths";

export { getHydrationState } from "./hydrationScratchpad";

export { hydrateRouter } from "./hydrateRouter";

export type { HydrationMark } from "./completeHydration";

export type { Deserialize, HydrateRouterOptions } from "./hydrateRouter";

export { serializeRouterState } from "./serializeRouterState";

export type { SerializeRouterStateOptions } from "./serializeRouterState";

export type { SerializedRouterState } from "@real-router/core/types";

export { serializeState } from "./serializeState";

export type { Serialize, SerializeStateOptions } from "./serializeState";

export type { StaticPathEntries, StaticPathEntry } from "./getStaticPaths";

declare module "@real-router/core/types" {
  interface StateContext {
    /**
     * `{ completes: true, keepsPage }` on the commit `completeHydration()`
     * makes, while that commit's listeners run (#3234); `keepsPage` says
     * whether it stays on the page the server rendered.
     */
    hydration?: import("./completeHydration").HydrationMark;
  }
}

declare module "@real-router/core" {
  interface Router {
    /**
     * Moves the router from the server's state `hydrateRouter` committed to
     * the state the address shows, after the UI's first render (#3234).
     * Present after `hydrateRouter` on a router a URL plugin extends, while
     * the address shows another state than the server's, until the step runs.
     * Every call returns one promise: it resolves once the router shows what
     * the address shows, or has stopped. A step that fails rejects it with the
     * failure, also when the application then moves the router or stops it.
     */
    readonly completeHydration?: () => Promise<void>;
  }
}
