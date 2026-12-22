import { Link, RouteView } from "@real-router/react";

import { errorKey, REQUESTS_KEY, USERS_KEY } from "../data";
import { useStoreValue } from "../useStoreValue";
import { Loading } from "./Loading";
import { UserPage } from "./UserPage";

import type { User } from "../../../../../shared/api";
import type { DataRequest } from "../data";
import type { JSX } from "react";

function UserList(): JSX.Element {
  const users = useStoreValue(USERS_KEY) as User[] | undefined;
  const error = useStoreValue(errorKey(USERS_KEY)) as string | null | undefined;

  if (error) {
    return <p>Error: {error}</p>;
  }

  if (users === undefined) {
    return <Loading what="users" />;
  }

  return (
    <ul aria-label="Users" style={{ listStyle: "none", padding: 0 }}>
      {users.map((user) => (
        <li key={user.id} className="card">
          <Link routeName="users.user" routeParams={{ id: user.id }}>
            {user.name}
          </Link>
          <div style={{ color: "#888" }}>
            {user.email} · {user.role}
          </div>
        </li>
      ))}
    </ul>
  );
}

function Requests(): JSX.Element {
  const requests =
    (useStoreValue(REQUESTS_KEY) as DataRequest[] | undefined) ?? [];

  return (
    <div className="card" style={{ marginTop: "24px" }}>
      <h3>Requests</h3>
      <ul
        aria-label="Requests"
        style={{ paddingLeft: "20px", marginTop: "8px" }}
      >
        {requests.map((request) => (
          <li key={request.id} data-status={request.status}>
            <code>{request.label}</code> — {request.status}
          </li>
        ))}
      </ul>
    </div>
  );
}

export function UsersLayout(): JSX.Element {
  return (
    <div>
      <h1>Users</h1>
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "260px 1fr",
          gap: "24px",
          alignItems: "start",
        }}
      >
        <UserList />
        <section aria-label="User">
          <RouteView nodeName="users">
            <RouteView.Self>
              <p style={{ color: "#888" }}>Pick a user.</p>
            </RouteView.Self>
            <RouteView.Match segment="user">
              <UserPage />
            </RouteView.Match>
          </RouteView>
        </section>
      </div>
      <Requests />
    </div>
  );
}
