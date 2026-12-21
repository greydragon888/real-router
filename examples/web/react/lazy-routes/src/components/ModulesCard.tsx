import { getPluginApi } from "@real-router/core/api";
import { useRouter } from "@real-router/react";

import { useFeatureState } from "./useFeatureState";

import type { Feature, FeatureLoader, FeatureState } from "../features";
import type { JSX } from "react";

const statusText: Record<FeatureState["status"], string> = {
  idle: "not loaded",
  loading: "loading",
  loaded: "loaded",
  failed: "failed",
};

/** A feature's module and the routes the router holds under its mount. */
function ModuleRow({
  loader,
  feature,
}: Readonly<{ loader: FeatureLoader; feature: Feature }>): JSX.Element {
  const router = useRouter();
  // Re-rendered when the loader reports a change: it adds the routes before.
  const { status } = useFeatureState(loader, feature.name);
  const mount = getPluginApi(router).getTree().children.get(feature.name);
  const children = mount === undefined ? [] : [...mount.children.values()];

  return (
    <li data-feature={feature.name}>
      {feature.label} — {statusText[status]}
      <pre style={{ margin: "4px 0 0", color: "#444", lineHeight: "1.6" }}>
        {[
          `${feature.name} (${mount?.path ?? "?"})`,
          ...children.map((child) => `  ${child.fullName} (${child.path})`),
        ].join("\n")}
      </pre>
    </li>
  );
}

/** Each feature's module and its routes, as the router holds them now. */
export function ModulesCard({
  loader,
}: Readonly<{ loader: FeatureLoader }>): JSX.Element {
  return (
    <section
      aria-label="Feature modules"
      className="card"
      style={{ marginBottom: "16px", fontSize: "13px" }}
    >
      <strong>Feature modules</strong>
      <ul style={{ listStyle: "none", padding: 0, margin: "8px 0 0" }}>
        {loader.features.map((feature) => (
          <ModuleRow key={feature.name} loader={loader} feature={feature} />
        ))}
      </ul>
    </section>
  );
}
