import { REQUESTS_KEY } from "../data";
import { EVENTS_KEY } from "../streams";
import { useStoreValue } from "../useStoreValue";

import type { DataRequest } from "../data";
import type { LoggedEvent } from "../streams";
import type { JSX } from "react";

/** The router's events as `events$` delivers them, and the requests sent. */
export function ActivityPanel(): JSX.Element {
  const events = (useStoreValue(EVENTS_KEY) as LoggedEvent[] | undefined) ?? [];
  const requests =
    (useStoreValue(REQUESTS_KEY) as DataRequest[] | undefined) ?? [];

  return (
    <div
      style={{
        display: "grid",
        gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))",
        gap: "16px",
        marginTop: "24px",
      }}
    >
      <div className="card">
        <h3>Router events</h3>
        <ol
          aria-label="Router events"
          style={{ paddingLeft: "20px", marginTop: "8px" }}
        >
          {events.map((event) => (
            <li key={event.id} data-type={event.type}>
              <code>{event.type}</code> {event.detail}
            </li>
          ))}
        </ol>
      </div>
      <div className="card">
        <h3>Requests</h3>
        {requests.length === 0 ? (
          <p style={{ marginTop: "8px", color: "#888" }}>None yet.</p>
        ) : (
          <ul
            aria-label="Requests"
            style={{ paddingLeft: "20px", marginTop: "8px" }}
          >
            {requests.map((request) => (
              <li key={request.id} data-status={request.status}>
                <code>{request.key}</code> — {request.status}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
