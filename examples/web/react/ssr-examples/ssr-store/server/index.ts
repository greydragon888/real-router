import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import express, { static as serveStatic } from "express";

import { mountApi } from "./api";

import type { RenderResult } from "../src/entry-server";
import type { RequestLike } from "@real-router/ssr-utils";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");

async function startServer(): Promise<void> {
  const app = express();

  app.disable("x-powered-by");

  mountApi(app);

  // /__bench/outcomes — instrumentation for the e2e tests: how the server
  // ended each page request. `closed` counts the requests `render()` left
  // unanswered because the client went away, `failed` the ones it threw on,
  // `pending` the ones it has not ended yet.
  const outcomes = { closed: 0, failed: 0, pending: 0 };

  app.get("/__bench/outcomes", (_request, response) => {
    response.json(outcomes);
  });

  app.use(serveStatic(path.resolve(root, "dist/client"), { index: false }));

  const template = readFileSync(
    path.resolve(root, "dist/client/index.html"),
    "utf8",
  );

  const { render } = (await import(
    path.resolve(root, "dist/server/entry-server.js")
  )) as {
    render: (
      url: string,
      request: RequestLike,
    ) => Promise<RenderResult | undefined>;
  };

  app.get("/{*path}", async (request, response) => {
    outcomes.pending += 1;

    try {
      const result = await render(request.originalUrl, request);

      // A closed request: the client went away, and there is nothing to send.
      if (result === undefined) {
        outcomes.closed += 1;

        return;
      }

      const page = template
        .replace("<!--ssr-outlet-->", () => result.html)
        .replace("<!--ssr-state-->", () => result.state);

      response
        .status(result.statusCode)
        .set("Content-Type", "text/html")
        .send(page);
    } catch (error) {
      outcomes.failed += 1;
      console.error(error);
      response.status(500).send("Internal Server Error");
    } finally {
      outcomes.pending -= 1;
    }
  });

  const port = Number(process.env.PORT) || 3000;

  app.listen(port, () => {
    console.log(`Production server: http://localhost:${port}`);
  });
}

void startServer();
