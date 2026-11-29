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

export type { Deserialize, HydrateRouterOptions } from "./hydrateRouter";

export { serializeRouterState } from "./serializeRouterState";

export type { SerializeRouterStateOptions } from "./serializeRouterState";

export type { SerializedRouterState } from "@real-router/core/types";

export { serializeState } from "./serializeState";

export type { Serialize, SerializeStateOptions } from "./serializeState";

export type { StaticPathEntries, StaticPathEntry } from "./getStaticPaths";
