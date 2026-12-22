import { store } from "../../../../shared/store";

/** The requests sent, newest first. */
export const REQUESTS_KEY = "requests";

const REQUESTS_KEPT = 8;

export type RequestStatus = "pending" | "done" | "aborted" | "failed" | "401";

export interface ApiRequest {
  id: number;
  label: string;
  status: RequestStatus;
}

let lastRequestId = 0;

function requests(): ApiRequest[] {
  return (store.get(REQUESTS_KEY) as ApiRequest[] | undefined) ?? [];
}

export function startRequest(label: string): number {
  lastRequestId += 1;

  const request: ApiRequest = { id: lastRequestId, label, status: "pending" };

  // A new array each time: the page reads the list through
  // useSyncExternalStore, which compares snapshots by reference.
  store.set(REQUESTS_KEY, [request, ...requests()].slice(0, REQUESTS_KEPT));

  return request.id;
}

export function finishRequest(id: number, status: RequestStatus): void {
  store.set(
    REQUESTS_KEY,
    requests().map((request) =>
      request.id === id ? { ...request, status } : request,
    ),
  );
}
