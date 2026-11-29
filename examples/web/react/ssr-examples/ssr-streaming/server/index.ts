import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import express, { static as serveStatic } from "express";

import { getCachePolicy } from "../src/router/cache-policies";

import type { RenderResult } from "../src/entry-server";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");

async function startServer(): Promise<void> {
  const app = express();

  app.disable("x-powered-by");

  app.use(serveStatic(path.resolve(root, "dist/client"), { index: false }));

  const template = readFileSync(
    path.resolve(root, "dist/client/index.html"),
    "utf8",
  );

  const module_ = (await import(
    path.resolve(root, "dist/server/entry-server.js")
  )) as {
    render: (
      url: string,
      ctx: { req: import("node:http").IncomingMessage },
    ) => Promise<RenderResult | undefined>;
  };

  app.get("/{*path}", async (request, response, next) => {
    const url = request.originalUrl;

    // AbortSignal lives inside RenderResult — the request's own `signal`,
    // which createRequestScope (in entry-server) also hands to the router.
    // Used to bail out of the stream-pump loop early; otherwise we'd
    // keep pulling chunks from the ReadableStream and discarding them.
    // Note: ETag/If-None-Match is intentionally NOT wired here.
    // Computing a strong ETag requires hashing the full body; in a
    // streaming pipeline the body never exists in memory as a single
    // buffer, so honouring conditional GETs would mean buffering the
    // whole stream first — which defeats the streaming purpose.
    let cleanup: (() => Promise<void>) | undefined;

    try {
      const result = await module_.render(url, { req: request });

      // A closed request: the client went away, and there is nothing to send.
      if (result === undefined) {
        return;
      }

      cleanup = result.cleanup;

      // Typed loader errors (LoaderNotFound) short-circuit before the
      // stream is constructed — emit plain-text and skip pumping.
      if (result.rawBody !== undefined) {
        response
          .status(result.statusCode)
          .set(
            "Content-Type",
            result.contentType ?? "text/plain; charset=utf-8",
          )
          .send(result.rawBody);

        return;
      }

      if (!result.stream) {
        throw new Error("render() returned no stream and no rawBody");
      }

      const ssrScript = `<script>window.__SSR_STATE__=${result.ssrJson}</script>`;
      const templateWithState = template
        .replace("<!--ssr-state-->", () => ssrScript)
        .replace("<!--defer-bootstrap-->", () => result.deferBootstrap);
      const [headPart, footerPart] = templateWithState.split(
        "<!--ssr-outlet-->",
        2,
      );

      const cacheControl = getCachePolicy(url);

      response.status(result.statusCode);
      response.set("Content-Type", "text/html; charset=utf-8");
      response.set("Transfer-Encoding", "chunked");
      if (cacheControl) {
        response.set("Cache-Control", cacheControl);
      }

      response.write(headPart);

      const reader = result.stream.getReader();

      try {
        for (;;) {
          if (result.signal.aborted) {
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

      console.error(error);
      next(error);
    } finally {
      // ALWAYS dispose the router. The previous design only called
      // cleanup on the success path — a thrown error in render() or
      // mid-stream would leak the per-request router until GC.
      await cleanup?.();
    }
  });

  const port = Number(process.env.PORT) || 3000;

  app.listen(port, () => {
    console.log(`[prod] http://localhost:${port}`);
  });
}

void startServer();
