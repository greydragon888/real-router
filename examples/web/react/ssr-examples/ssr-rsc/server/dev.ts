import path from "node:path";
import { fileURLToPath } from "node:url";

import express from "express";
import {
  createServer as createViteServer,
  createServerModuleRunner,
} from "vite";

import { expressToFetchRequest, streamResponseToExpress } from "./_helpers";
import { getCachePolicy } from "../src/router/cache-policies";

function effectivePathForCache(originalUrl: string): string {
  const u = new URL(originalUrl, "http://localhost");

  if (u.pathname === "/__rsc") {
    return u.searchParams.get("route") ?? "/";
  }

  return originalUrl;
}

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");

async function startDevServer(): Promise<void> {
  const app = express();

  app.disable("x-powered-by");

  const vite = await createViteServer({
    root,
    server: { middlewareMode: true },
    appType: "custom",
  });

  app.use(vite.middlewares);

  const rscRunner = createServerModuleRunner(vite.environments.rsc);

  app.all(/.*/, async (request_, expressResponse, next) => {
    try {
      const rscModule =
        await rscRunner.import<typeof import("../src/entry.rsc")>(
          "/src/entry.rsc.tsx",
        );

      // The Node request's own `signal` aborts when the client goes away,
      // and only then — see server/index.ts.
      const request = expressToFetchRequest(request_, request_.signal);
      const response = await rscModule.default.fetch(request);

      // A closed request: the client went away, and there is nothing to send.
      // Cancelling the body ends the HTML or Flight render that writes it.
      if (request_.signal.aborted) {
        await response.body?.cancel();

        return;
      }

      const cacheControl = getCachePolicy(
        effectivePathForCache(request_.originalUrl),
      );

      if (cacheControl && !response.headers.has("Cache-Control")) {
        response.headers.set("Cache-Control", cacheControl);
      }

      await streamResponseToExpress(response, expressResponse, request_.signal);
    } catch (error) {
      // A closed request logs no error: the client went away.
      if (request_.signal.aborted) {
        return;
      }

      vite.ssrFixStacktrace(error as Error);
      next(error);
    }
  });

  const port = Number(process.env.PORT) || 3000;

  app.listen(port, () => {
    console.log(`[dev] http://localhost:${port}`);
  });
}

void startDevServer();
