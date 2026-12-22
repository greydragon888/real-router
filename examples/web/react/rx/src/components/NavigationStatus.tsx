import { PENDING_KEY, REFUSAL_KEY } from "../streams";
import { useStoreValue } from "../useStoreValue";

import type { Refusal } from "../streams";
import type { JSX } from "react";

/** The bar of a pending navigation and the notice of a refused one. */
export function NavigationStatus(): JSX.Element {
  const pending = useStoreValue(PENDING_KEY) === true;
  const refusal = useStoreValue(REFUSAL_KEY) as Refusal | null | undefined;

  return (
    <>
      {pending && (
        <div
          className="progress-bar"
          role="progressbar"
          aria-label="Navigating"
          style={{ width: "100%" }}
        />
      )}
      {refusal && (
        <div
          role="alert"
          className="card"
          style={{ borderLeft: "4px solid #c62828", marginBottom: "16px" }}
        >
          Navigation to <code>{refusal.path}</code> refused:{" "}
          <code>{refusal.code}</code>
        </div>
      )}
    </>
  );
}
