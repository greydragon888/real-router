import { RouteView } from "@real-router/react";

import { Layout } from "../../shared/Layout";
import { FeaturePage } from "./components/FeaturePage";
import { ModulesCard } from "./components/ModulesCard";
import { PendingNotice } from "./components/PendingNotice";
import { Home } from "./pages/Home";
import { NotFound } from "./pages/NotFound";

import type { FeatureLoader } from "./features";
import type { JSX } from "react";

export function App({
  loader,
}: Readonly<{ loader: FeatureLoader }>): JSX.Element {
  const links = [
    { routeName: "home", label: "Home" },
    ...loader.features.map((feature) => ({
      routeName: feature.name,
      label: feature.label,
    })),
  ];

  return (
    <Layout title="Real-Router — Lazy Routes" links={links}>
      <PendingNotice loader={loader} />
      <ModulesCard loader={loader} />
      <RouteView nodeName="">
        <RouteView.Match segment="home">
          <Home />
        </RouteView.Match>
        {loader.features.map((feature) => (
          <RouteView.Match key={feature.name} segment={feature.name}>
            <FeaturePage loader={loader} feature={feature} />
          </RouteView.Match>
        ))}
        <RouteView.NotFound>
          <NotFound loader={loader} />
        </RouteView.NotFound>
      </RouteView>
    </Layout>
  );
}
