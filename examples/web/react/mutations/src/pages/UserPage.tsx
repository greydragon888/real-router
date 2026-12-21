import { useRoute } from "@real-router/react";

import { errorKey, userId, userKey } from "../data";
import { useStoreValue } from "../useStoreValue";
import { Loading } from "./Loading";
import { UserForm } from "./UserForm";

import type { User } from "../../../../../shared/api";
import type { JSX } from "react";

export function UserPage(): JSX.Element {
  const { route } = useRoute();
  const id = userId(route.params);
  const user = useStoreValue(userKey(id)) as User | null | undefined;
  const error = useStoreValue(errorKey(userKey(id))) as
    string | null | undefined;

  if (error) {
    return <p>Error: {error}</p>;
  }

  if (user === undefined) {
    return <Loading what={`user #${id}`} />;
  }

  if (user === null) {
    return <p>No user #{id}.</p>;
  }

  return (
    <div>
      <h2>{user.name}</h2>
      <p style={{ color: "#888", marginBottom: "16px" }}>
        {user.email} · {user.role}
      </p>
      {/* A form per user: another user starts from its own data. */}
      <UserForm key={user.id} user={user} />
    </div>
  );
}
