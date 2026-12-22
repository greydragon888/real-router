import { useRouterTransition } from "@real-router/react";
import { useSyncExternalStore } from "react";

import type { FeatureLoader } from "../features";
import type { JSX } from "react";

/**
 * Says which module a navigation waits for. The page on screen stays until
 * the mount's guard lets the navigation through.
 */
export function PendingNotice({
  loader,
}: Readonly<{ loader: FeatureLoader }>): JSX.Element | null {
  const { isTransitioning, toRoute } = useRouterTransition();
  const target = isTransitioning ? toRoute?.name.split(".", 1)[0] : undefined;
  const feature = loader.features.find((entry) => entry.name === target);
  const status = useSyncExternalStore(loader.subscribe, () =>
    feature === undefined ? "idle" : loader.state(feature.name).status,
  );

  if (feature === undefined || status !== "loading") {
    return null;
  }

  return (
    <p role="status" className="card" style={{ marginBottom: "16px" }}>
      Loading the {feature.label} module…
    </p>
  );
}
