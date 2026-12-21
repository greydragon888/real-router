import type { JSX } from "react";

export function Audit(): JSX.Element {
  return (
    <ul aria-label="Audit log" className="card">
      <li>Bob renamed Apollo</li>
      <li>Alice gave Carol the auditor role</li>
    </ul>
  );
}
