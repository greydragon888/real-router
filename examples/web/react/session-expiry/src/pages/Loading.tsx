import type { JSX } from "react";

interface LoadingProps {
  what: string;
}

export function Loading({ what }: Readonly<LoadingProps>): JSX.Element {
  return (
    <div>
      <span className="spinner" />
      <span style={{ marginLeft: "12px" }}>Loading {what}…</span>
    </div>
  );
}
