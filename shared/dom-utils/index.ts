export { createDirectionTracker } from "./direction-tracker.js";

export { createRouteAnnouncer } from "./route-announcer.js";

export { createScrollRestoration } from "./scroll-restore.js";

export { createScrollSpy } from "./scroll-spy.js";

export { createViewTransitions } from "./view-transitions.js";

export { completeHydration, skipPageLoadCommits } from "./page-load.js";

export {
  shouldNavigate,
  targetsAnotherContext,
  anchorTargetsAnotherContext,
  isLinkActivation,
  isPropagationStopped,
  isInHyperlink,
  leadsAway,
  buildHref,
  buildActiveClassName,
  navigateWithHash,
  resolveLinkTarget,
  shallowEqual,
  areLinkPropsEqual,
  applyLinkA11y,
} from "./link-utils.js";

export type { DirectionTracker } from "./direction-tracker.js";

export type { RouteAnnouncerOptions } from "./route-announcer.js";

export type { ScrollRestorationOptions } from "./scroll-restore.js";

export type { ScrollSpy, ScrollSpyOptions } from "./scroll-spy.js";
