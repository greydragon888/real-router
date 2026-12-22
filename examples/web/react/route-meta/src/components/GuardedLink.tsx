import { Link, useRouter } from "@real-router/react";

import { lockNote } from "../permissions";

import type { Params } from "@real-router/core";
import type { JSX, ReactNode } from "react";

/**
 * A link that says what the user lacks to open it. It stays a link: the
 * guard, not the note, keeps the user out.
 */
export function GuardedLink({
  routeName,
  routeParams,
  children,
}: Readonly<{
  routeName: string;
  routeParams?: Params;
  children: ReactNode;
}>): JSX.Element {
  const note = lockNote(useRouter(), routeName, routeParams);

  return (
    <Link routeName={routeName} routeParams={routeParams}>
      {children}
      {note !== undefined && <small> — {note}</small>}
    </Link>
  );
}
