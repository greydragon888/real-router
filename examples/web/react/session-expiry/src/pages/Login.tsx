import { useRoute, useRouter } from "@real-router/react";
import { useState } from "react";

import { api } from "../../../../../shared/api";
import { store } from "../../../../../shared/store";
import { EXPIRED_KEY } from "../session";
import { startSession } from "../signIn";
import { useStoreValue } from "../useStoreValue";

import type { JSX, SyntheticEvent } from "react";

export function Login(): JSX.Element {
  const router = useRouter();
  const { route } = useRoute();
  const expired = useStoreValue(store, EXPIRED_KEY) === true;
  const returnTo = route.search.returnTo;
  const [email, setEmail] = useState("alice@example.com");
  const [password, setPassword] = useState("secret");
  const [error, setError] = useState<string | null>(null);
  const [signingIn, setSigningIn] = useState(false);

  const submit = async (event: SyntheticEvent): Promise<void> => {
    event.preventDefault();
    setError(null);
    setSigningIn(true);

    try {
      const session = await api.signIn(email, password);

      if (session) {
        await startSession(router, session);
      } else {
        setError("No user has this email. Try alice@example.com.");
      }
    } finally {
      setSigningIn(false);
    }
  };

  return (
    <div>
      <h1>Sign in</h1>
      {expired && (
        <p role="alert" className="toast error">
          Your session has expired. Sign in again.
        </p>
      )}
      {typeof returnTo === "string" && (
        <p>
          After sign-in: <code>{returnTo}</code>
        </p>
      )}
      <form aria-label="Sign in" onSubmit={(event) => void submit(event)}>
        <div className="form-group">
          <label htmlFor="email">Email</label>
          <input
            id="email"
            type="email"
            value={email}
            onChange={(event) => {
              setEmail(event.target.value);
            }}
            required
          />
        </div>
        <div className="form-group">
          <label htmlFor="password">Password</label>
          <input
            id="password"
            type="password"
            value={password}
            onChange={(event) => {
              setPassword(event.target.value);
            }}
            required
          />
        </div>
        {error && <p role="alert">{error}</p>}
        <button type="submit" className="primary" disabled={signingIn}>
          {signingIn ? "Signing in…" : "Sign in"}
        </button>
      </form>
      <p style={{ color: "#888", marginTop: "12px" }}>
        Any user of the mock API signs in — alice@, bob@ or carol@example.com —
        with any password.
      </p>
    </div>
  );
}
