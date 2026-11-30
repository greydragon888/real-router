import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import express from "express";
import { createServer as createViteServer } from "vite";

import { getCachePolicy } from "../src/router/cache-policies";

import type { RenderResult } from "../src/entry-server";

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

  app.get("/{*path}", async (request, response, next) => {
    const url = request.originalUrl;
    let cleanup: (() => Promise<void>) | undefined;

    try {
      let template = readFileSync(path.resolve(root, "index.html"), "utf8");

      template = await vite.transformIndexHtml(url, template);

      const module_ = (await vite.ssrLoadModule("/src/entry-server.tsx")) as {
        render: (
          url: string,
          ctx: { req: import("node:http").IncomingMessage },
        ) => Promise<RenderResult | undefined>;
      };

      const result = await module_.render(url, { req: request });

      // A closed request: the client went away, and there is nothing to send.
      if (result === undefined) {
        return;
      }

      cleanup = result.cleanup;

      const {
        ssrJson,
        statusCode,
        stream,
        rawBody,
        contentType,
        signal,
        deferBootstrap,
      } = result;

      // Typed loader errors short-circuit to plain-text before stream
      // construction — same path as production server.
      if (rawBody !== undefined) {
        response
          .status(statusCode)
          .set("Content-Type", contentType ?? "text/plain; charset=utf-8")
          .send(rawBody);

        return;
      }

      if (!stream) {
        throw new Error("render() returned no stream and no rawBody");
      }

      const ssrScript = `<script>window.__SSR_STATE__=${ssrJson}</script>`;
      const templateWithState = template
        .replace("<!--ssr-state-->", () => ssrScript)
        .replace("<!--defer-bootstrap-->", () => deferBootstrap);
      const [headPart, footerPart] = templateWithState.split(
        "<!--ssr-outlet-->",
        2,
      );

      const cacheControl = getCachePolicy(url);

      response.status(statusCode);
      response.set("Content-Type", "text/html; charset=utf-8");
      response.set("Transfer-Encoding", "chunked");
      if (cacheControl) {
        response.set("Cache-Control", cacheControl);
      }

      response.write(headPart);

      const reader = stream.getReader();

      try {
        for (;;) {
          if (signal.aborted) {
            break;
          }

          const { done, value } = await reader.read();

          if (done) {
            break;
          }

          if (response.writableEnded) {
            break;
          }

          response.write(Buffer.from(value));
        }
      } finally {
        await reader.cancel().catch(() => undefined);
        reader.releaseLock();
      }

      if (!response.writableEnded) {
        response.write(footerPart);
        response.end();
      }
    } catch (error) {
      // A closed request logs no error: the client went away.
      if (request.signal.aborted) {
        return;
      }

      vite.ssrFixStacktrace(error as Error);
      console.error(error);
      next(error);
    } finally {
      // Dispose the router once `render()` has resolved: on success, on a
      // typed loader error, and on an error or a disconnect mid-stream.
      await cleanup?.();
    }
  });

  const port = 3000;

  app.listen(port, () => {
    console.log(`[dev] http://localhost:${port}`);
  });
}

void startDevServer();
