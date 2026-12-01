import { catalog } from "../src/catalog";
import { parsePeriod } from "../src/router/keys";

import type { Express, Request, Response } from "express";

async function sendJson(
  request: Request,
  response: Response,
  data: Promise<unknown>,
): Promise<void> {
  try {
    response.json(await data);
  } catch (error) {
    // The browser went away and the query was aborted: nobody to answer.
    if (request.signal.aborted) {
      return;
    }

    throw error;
  }
}

/**
 * The JSON API the browser loads from — the client entry's `api`. It reads
 * the same catalog the server entry reads in process.
 */
export function mountApi(app: Express): void {
  app.get("/api/products", (request, response) =>
    sendJson(request, response, catalog.products(request.signal)),
  );
  app.get("/api/products/:id", (request, response) =>
    sendJson(
      request,
      response,
      catalog.product(request.params.id, request.signal),
    ),
  );
  app.get("/api/report", (request, response) =>
    sendJson(
      request,
      response,
      catalog.report(parsePeriod(request.query.period), request.signal),
    ),
  );
}
