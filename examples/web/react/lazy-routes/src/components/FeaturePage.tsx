import { FeatureFailure } from "./FeatureFailure";
import { useFeatureState } from "./useFeatureState";

import type { Feature, FeatureLoader } from "../features";
import type { JSX } from "react";

/**
 * A feature's mount route and the routes under it: the module's page once it
 * has loaded. The mount's guard holds the navigation until the load settles,
 * so this shows the page or the failure; Retry loads the module again.
 */
export function FeaturePage({
  loader,
  feature,
}: Readonly<{ loader: FeatureLoader; feature: Feature }>): JSX.Element {
  const state = useFeatureState(loader, feature.name);

  if (state.status === "loaded") {
    return <state.module.Page />;
  }

  if (state.status === "failed") {
    return (
      <FeatureFailure
        feature={feature}
        error={state.error}
        onRetry={() => {
          // A failure is the loader's state, which this component shows.
          loader.load(feature.name).catch(() => undefined);
        }}
      />
    );
  }

  return <p role="status">Loading {feature.label}…</p>;
}
