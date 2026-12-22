import { rolePermissions, roles } from "../roles";

import type { Role } from "../roles";
import type { JSX } from "react";

/** The user's role, which the demo lets them switch, and what it holds. */
export function RoleCard({
  role,
  onChange,
}: Readonly<{ role: Role; onChange: (role: Role) => void }>): JSX.Element {
  const held = rolePermissions[role];

  return (
    <section
      aria-label="Role"
      className="card"
      style={{ marginBottom: "16px" }}
    >
      <label>
        Role{" "}
        <select
          value={role}
          onChange={(event) => {
            const next = roles.find((each) => each === event.target.value);

            if (next !== undefined) {
              onChange(next);
            }
          }}
        >
          {roles.map((each) => (
            <option key={each} value={each}>
              {each}
            </option>
          ))}
        </select>
      </label>
      <p>Holds: {held.length === 0 ? "nothing" : held.join(", ")}</p>
    </section>
  );
}
