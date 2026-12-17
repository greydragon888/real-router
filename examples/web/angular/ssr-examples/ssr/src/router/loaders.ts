import {
  LoaderNotFound,
  LoaderRedirect,
  withTimeout,
} from "@real-router/ssr-data-plugin/errors";

import { database } from "../database";

import type { Post, User } from "../database";
import type { DataLoaderFactoryMap } from "@real-router/ssr-data-plugin";

export interface UsersListData {
  users: readonly User[];
  sort: "asc" | "desc";
}

export interface UserProfileData {
  user: User;
}

export interface UserPostsData {
  user: User;
  posts: readonly Post[];
}

export interface SlowData {
  message: string;
}

const PROFILE_TIMEOUT_MS = 1500;

/**
 * The `slow` loader's deadline, which the client-disconnect test of
 * e2e/ssr.spec.ts reads.
 */
export const SLOW_LOADER_TIMEOUT_MS = 250;
const SLOW_FETCH_URL = "http://localhost:4211/__bench/slow-fetch";

export const loaders: DataLoaderFactoryMap = {
  users:
    () =>
    ({ search }) => {
      const sort: "asc" | "desc" = search.sort === "desc" ? "desc" : "asc";

      return Promise.resolve<UsersListData>({
        users: database.users.list(sort),
        sort,
      });
    },

  "users.profile":
    () =>
    ({ params }) =>
      withTimeout("users.profile", PROFILE_TIMEOUT_MS, () => {
        const id = params.id as string;
        const user = database.users.findById(id);

        if (!user) {
          throw new LoaderNotFound(`user:${id}`);
        }

        return Promise.resolve<UserProfileData>({ user });
      }),

  "users.profile.posts":
    () =>
    ({ params }) => {
      const id = params.id as string;
      const user = database.users.findById(id);

      if (!user) {
        throw new LoaderNotFound(`user:${id}`);
      }

      return Promise.resolve<UserPostsData>({
        user,
        posts: database.posts.listByAuthor(id),
      });
    },

  legacyUser:
    () =>
    ({ params }) => {
      const id = params.id as string;

      throw new LoaderRedirect(`/users/${id}`, 301);
    },

  // The `slow` loader makes a real HTTP fetch to /__bench/slow-fetch on
  // the preview server (port 4211), which is instrumented to count the
  // fetches aborted before it answers (server.ts). The composed AbortSignal
  // from withTimeout (#598) fires on the deadline, or earlier when
  // `upstreamSignal` aborts. On the server that is the request's own
  // `signal`, which startServerRouter gives the router as `abortSignal`, so
  // the client going away cancels the fetch as well. `fetch(..., { signal })`
  // propagates the abort to the network layer — the e2e tests assert that
  // the bench counter ticks up when the deadline elapses, and that a
  // client's leave aborts the fetch before the deadline.
  slow: (_router, getDep) => () => {
    const upstreamSignal = (
      getDep as unknown as (key: string) => AbortSignal | undefined
    )("abortSignal");

    return withTimeout(
      "slow",
      SLOW_LOADER_TIMEOUT_MS,
      async ({ signal }) => {
        const response = await fetch(SLOW_FETCH_URL, { signal });

        return (await response.json()) as SlowData;
      },
      { upstreamSignal },
    );
  },

  boom: () => () => Promise.reject(new Error("Loader exploded for /boom")),

  // Per-route SSR mode (#597): `ssr: false` aliases to `"client-only"`.
  // No loader runs for it on the server; the mode marker travels in the
  // router state that startServerRouter writes to TransferState.
  widget: { ssr: false },
};
