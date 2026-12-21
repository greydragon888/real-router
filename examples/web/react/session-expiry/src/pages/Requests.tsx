import { store } from "../../../../../shared/store";
import { REQUESTS_KEY } from "../requests";
import { useStoreValue } from "../useStoreValue";

import type { ApiRequest } from "../requests";
import type { JSX } from "react";

/** The last requests and how each ended; the log outlives the session. */
export function Requests(): JSX.Element {
  const requests =
    (useStoreValue(store, REQUESTS_KEY) as ApiRequest[] | undefined) ?? [];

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
