import type { JSX } from "react";

export function Users(): JSX.Element {
  return (
    <ul aria-label="Users" className="card">
      <li>Alice — admin</li>
      <li>Bob — editor</li>
      <li>Carol — auditor</li>
    </ul>
  );
}
