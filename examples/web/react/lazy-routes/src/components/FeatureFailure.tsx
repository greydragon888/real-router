import type { Feature } from "../features";
import type { JSX } from "react";

/** What the user sees in place of a feature whose module failed to load. */
export function FeatureFailure({
  feature,
  error,
  onRetry,
}: Readonly<{
  feature: Feature;
  error: Error;
  onRetry: () => void;
}>): JSX.Element {
  return (
    <div
      role="alert"
      className="card"
      style={{ borderLeft: "4px solid #c62828" }}
    >
      <h1>{feature.label} did not load</h1>
      <p>
        The {feature.label} module failed to load: {error.message}
      </p>
      <button type="button" onClick={onRetry} style={{ marginTop: "8px" }}>
        Retry
      </button>
    </div>
  );
}
