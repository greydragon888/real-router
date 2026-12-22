import { Link, useRoute } from "@real-router/react";

import { userKey } from "../data";
import { idOf } from "../params";
import { useStoreValue } from "../useStoreValue";

import type { User as UserData } from "../../../../../shared/api";
import type { Loaded } from "../data";
import type { JSX } from "react";

const TABS = [
  { tab: "profile", label: "Profile" },
  { tab: "contact", label: "Contact" },
] as const;

export function User(): JSX.Element {
  const { route } = useRoute();
  const id = idOf(route);
  const tab = route.search.tab === "contact" ? "contact" : "profile";
  const loaded = useStoreValue(userKey(id)) as
    Loaded<UserData | undefined> | undefined;

  let content: JSX.Element;

  if (loaded === undefined) {
    content = (
      <div>
        <span className="spinner" />
        <span style={{ marginLeft: "12px" }}>Loading user…</span>
      </div>
    );
  } else if (loaded.status === "failed") {
    content = <p>Error: {loaded.error}</p>;
  } else if (loaded.value === undefined) {
    content = <p>No user #{id}.</p>;
  } else if (tab === "contact") {
    content = (
      <p>
        Email: <a href={`mailto:${loaded.value.email}`}>{loaded.value.email}</a>
      </p>
    );
  } else {
    content = (
      <p>
        <strong>{loaded.value.name}</strong> — {loaded.value.role}
      </p>
    );
  }

  return (
    <div>
      <h1>User #{id}</h1>
      <nav
        aria-label="Tabs"
        style={{ display: "flex", gap: "16px", marginBottom: "16px" }}
      >
        {TABS.map((item) => (
          <Link
            key={item.tab}
            routeName="user"
            routeParams={{ id }}
            routeSearch={item.tab === "profile" ? {} : { tab: item.tab }}
            aria-current={item.tab === tab ? "page" : undefined}
            style={{ fontWeight: item.tab === tab ? "bold" : "normal" }}
          >
            {item.label}
          </Link>
        ))}
      </nav>
      <section aria-label="User">{content}</section>
      <p style={{ marginTop: "16px" }}>
        <Link routeName="users">← All users</Link>
      </p>
    </div>
  );
}
