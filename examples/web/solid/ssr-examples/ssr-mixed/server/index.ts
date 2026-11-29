import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import express, { static as serveStatic } from "express";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");

interface RenderModule {
  render: (
    url: string,
    ctx: { req: import("node:http").IncomingMessage },
  ) => Promise<
    | {
        html: string;
        hydrationScript: string;
        serializedData: string;
        statusCode: number;
      }
    | undefined
  >;
}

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
  )) as RenderModule;

  app.get("/{*path}", async (request, response) => {
    const url = request.originalUrl;
    const result = await module_.render(url, { req: request });

    // A closed request: the client went away, and there is nothing to send.
    if (result === undefined) {
      return;
    }

    const page = template
      .replace("<!--ssr-hydration-script-->", () => result.hydrationScript)
      .replace("<!--ssr-outlet-->", () => result.html)
      .replace("<!--ssr-state-->", () => result.serializedData);

    response
      .status(result.statusCode)
      .set("Content-Type", "text/html")
      .send(page);
  });

  const port = Number(process.env.PORT) || 3000;

  app.listen(port, () => {
    console.log(`Production server: http://localhost:${port}`);
  });
}

void startServer();
