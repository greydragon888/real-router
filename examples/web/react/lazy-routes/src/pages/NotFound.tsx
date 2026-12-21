import { useRoute, useRouter } from "@real-router/react";

import { FeatureFailure } from "../components/FeatureFailure";
import { useFeatureState } from "../components/useFeatureState";
import { retryAddress } from "../router";

import type { Feature, FeatureLoader } from "../features";
import type { JSX } from "react";

function NoPage({ path }: Readonly<{ path: string }>): JSX.Element {
  return (
    <div className="card">
      <h1>404 — Page Not Found</h1>
      <p>
        No page is at <code>{path}</code>.
      </p>
    </div>
  );
}

/**
 * The 404 of an address under a feature. A module that failed to load leaves
 * its addresses unmatched, so the page offers to load it and open the address
 * again; once it has loaded, an address it does not declare is a plain 404.
 */
function FeatureNotFound({
  loader,
  feature,
  path,
}: Readonly<{
  loader: FeatureLoader;
  feature: Feature;
  path: string;
}>): JSX.Element {
  const router = useRouter();
  const state = useFeatureState(loader, feature.name);

  if (state.status === "failed") {
    return (
      <FeatureFailure
        feature={feature}
        error={state.error}
        onRetry={() => {
          // A failure is the loader's state, which this component shows.
          retryAddress(router, loader, feature.name, path).catch(
            () => undefined,
          );
        }}
      />
    );
  }

  if (state.status === "loading") {
    return <p role="status">Loading {feature.label}…</p>;
  }

  return <NoPage path={path} />;
}

export function NotFound({
  loader,
}: Readonly<{ loader: FeatureLoader }>): JSX.Element {
  const { route } = useRoute();
  const feature = loader.owning(route.path);

  return feature === undefined ? (
    <NoPage path={route.path} />
  ) : (
    <FeatureNotFound
      key={feature.name}
      loader={loader}
      feature={feature}
      path={route.path}
    />
  );
}
