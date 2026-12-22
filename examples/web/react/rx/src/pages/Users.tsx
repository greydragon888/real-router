import { Link, useRoute } from "@real-router/react";

import { SearchInput } from "../components/SearchInput";
import { usersKey } from "../data";
import { queryOf } from "../params";
import { useStoreValue } from "../useStoreValue";

import type { User } from "../../../../../shared/api";
import type { Loaded } from "../data";
import type { JSX } from "react";

export function Users(): JSX.Element {
  const { route } = useRoute();
  const q = queryOf(route);
  const loaded = useStoreValue(usersKey(q)) as Loaded<User[]> | undefined;

  let content: JSX.Element;

  if (loaded === undefined) {
    content = (
      <div>
        <span className="spinner" />
        <span style={{ marginLeft: "12px" }}>Loading users…</span>
      </div>
    );
  } else if (loaded.status === "failed") {
    content = <p>Error: {loaded.error}</p>;
  } else if (loaded.value.length === 0) {
    content = <p>No users match.</p>;
  } else {
    content = (
      <>
        {loaded.value.map((user) => (
          <div key={user.id} className="card">
            <Link routeName="user" routeParams={{ id: user.id }}>
              {user.name}
            </Link>
            <span style={{ marginLeft: "8px", color: "#888" }}>
              {user.email}
            </span>
          </div>
        ))}
      </>
    );
  }

  return (
    <div>
      <h1>Users</h1>
      <SearchInput q={q} />
      <section aria-label="Results" style={{ marginTop: "16px" }}>
        {content}
      </section>
    </div>
  );
}
