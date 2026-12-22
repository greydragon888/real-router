import type { JSX, ReactNode } from "react";

/** A notice in the page that the user can dismiss. */
export function AccessAlert({
  children,
  onDismiss,
}: Readonly<{ children: ReactNode; onDismiss: () => void }>): JSX.Element {
  return (
    <div
      role="alert"
      className="card"
      style={{ borderLeft: "4px solid #c62828", marginBottom: "16px" }}
    >
      <p>{children}</p>
      <button type="button" onClick={onDismiss} style={{ marginTop: "8px" }}>
        Dismiss
      </button>
    </div>
  );
}
