import { useRouter } from "@real-router/react";

import { api } from "../../../../../shared/api";
import { signOut } from "../session";

import type { Session } from "../../../../../shared/api";
import type { JSX } from "react";

/**
 * Who is signed in, and two ways out: the API ending the session — as when it
 * times out or is revoked, which the app learns from the next request — and a
 * sign-out.
 */
export function SessionCard({
  session,
}: Readonly<{ session: Session }>): JSX.Element {
  const router = useRouter();

  return (
    <section
      aria-label="Session"
      className="card"
      style={{ marginBottom: "16px" }}
    >
      <p>
        Signed in as <strong>{session.user.name}</strong> ({session.user.email})
      </p>
      <div style={{ display: "flex", gap: "8px", marginTop: "8px" }}>
        <button
          type="button"
          className="danger"
          onClick={() => {
            api.endSession(session.token);
          }}
        >
          End the session on the server
        </button>
        <button
          type="button"
          onClick={() => {
            void signOut(router);
          }}
        >
          Sign out
        </button>
      </div>
    </section>
  );
}
