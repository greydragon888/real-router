import { createContext } from "react";

import type { HttpStatusSink } from "../utils/createHttpStatusSink";
import type { ReactNode } from "react";

export const HttpStatusContext = createContext<HttpStatusSink | null>(null);

export interface HttpStatusProviderProps {
  readonly sink: HttpStatusSink;
  readonly children: ReactNode;
}

export function HttpStatusProvider({
  sink,
  children,
}: HttpStatusProviderProps): ReactNode {
  return <HttpStatusContext value={sink}>{children}</HttpStatusContext>;
}
