import { GuardedLink } from "../components/GuardedLink";

import type { JSX } from "react";

export function Admin(): JSX.Element {
  return (
    <div className="card">
      <p>
        The admin area requires admin:access, and so does every page under it.
        Users adds users:manage; the audit log adds nothing.
      </p>
      <ul aria-label="Admin pages">
        <li>
          <GuardedLink routeName="admin.users">Users</GuardedLink>
        </li>
        <li>
          <GuardedLink routeName="admin.audit">Audit log</GuardedLink>
        </li>
      </ul>
    </div>
  );
}
