// The closed-request harness of the Angular SSR examples' e2e (`ssr`,
// `ssr-mixed`, `ssr-streaming`): an example's built server behind
// closed-request-server.mjs, and requests whose client closes the connection.
import { spawn } from "node:child_process";
import { connect } from "node:net";
import path from "node:path";

/**
 * The example's built server — `serverModule`, relative to `exampleRoot` —
 * behind closed-request-server.mjs, in a process of its own, so that
 * everything it writes is captured.
 */
export interface ClosedRequestServer {
  readonly port: number;
  readonly alive: () => boolean;
  /** Everything the process wrote, less its `listening` line. */
  readonly output: () => string;
  /** Stops the process if it runs, and waits until its output is read. */
  readonly stop: () => Promise<void>;
}

/** What closed-request-server.mjs answers on `GET /__hold/stats`. */
export interface HoldStats {
  held: number;
  abortedAtHandoff: number;
  closedAtOnce: number;
  closedInsideAngular: number;
}

const LISTENING_LINE = /^listening (\d+)\n/m;

export async function startClosedRequestServer(
  exampleRoot: string,
  serverModule: string,
): Promise<ClosedRequestServer> {
  const child = spawn(
    process.execPath,
    [
      path.join(__dirname, "closed-request-server.mjs"),
      path.join(exampleRoot, serverModule),
    ],
    {
      cwd: exampleRoot,
      // Express prints the error `next(error)` passes it unless NODE_ENV is
      // "test".
      env: { ...process.env, NODE_ENV: "production" },
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  let stdout = "";
  let stderr = "";
  const closed = new Promise<void>((resolve) => {
    child.once("close", () => {
      resolve();
    });
  });
  const running = () => child.exitCode === null && child.signalCode === null;
  const stop = async () => {
    if (running()) {
      child.kill();
    }

    await closed;
  };

  child.stdout.setEncoding("utf8");
  child.stderr.setEncoding("utf8");
  child.stdout.on("data", (chunk: string) => {
    stdout += chunk;
  });
  child.stderr.on("data", (chunk: string) => {
    stderr += chunk;
  });

  try {
    const port = await new Promise<number>((resolve, reject) => {
      const timer = setTimeout(() => {
        reject(
          new Error(
            `the server did not listen within 10 s:\n${stdout}${stderr}`,
          ),
        );
      }, 10_000);

      child.stdout.on("data", () => {
        const listening = LISTENING_LINE.exec(stdout);

        if (listening) {
          clearTimeout(timer);
          resolve(Number(listening[1]));
        }
      });
      child.once("exit", (code, signal) => {
        clearTimeout(timer);
        reject(
          new Error(
            `the server exited (${code ?? signal}) before it listened:\n${stdout}${stderr}`,
          ),
        );
      });
    });

    return {
      port,
      alive: running,
      output: () => stdout.replace(LISTENING_LINE, "") + stderr,
      stop,
    };
  } catch (error) {
    await stop();

    throw error;
  }
}

/**
 * Sends `GET <urlPath>` on a connection of its own and closes the connection
 * once `closeWhen` settles — at once by default, and then the request carries
 * the header closed-request-server.mjs counts. With `hold`, it carries the
 * header that server holds instead.
 */
export function sendAndClose(
  port: number,
  urlPath: string,
  {
    hold = false,
    closeWhen,
  }: { hold?: boolean; closeWhen?: Promise<unknown> } = {},
): Promise<void> {
  const marker = hold
    ? "x-hold-until-closed: 1\r\n"
    : closeWhen === undefined
      ? "x-closed-at-once: 1\r\n"
      : "";

  return new Promise((resolve) => {
    const socket = connect(port, "127.0.0.1", () => {
      socket.write(
        `GET ${urlPath} HTTP/1.1\r\nHost: localhost\r\nAccept: text/html\r\n` +
          marker +
          "Connection: close\r\n\r\n",
        () => {
          const close = () => {
            socket.destroy();
          };

          if (closeWhen === undefined) {
            close();
          } else {
            closeWhen.then(close, close);
          }
        },
      );
    });

    socket.on("error", () => {});
    socket.on("close", () => {
      resolve();
    });
  });
}

/** `GET <urlPath>`, read to the end: the status code and the raw body. */
export function httpGet(
  port: number,
  urlPath: string,
): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    let response = "";
    const socket = connect(port, "127.0.0.1", () => {
      socket.write(
        `GET ${urlPath} HTTP/1.1\r\nHost: localhost\r\nAccept: text/html\r\nConnection: close\r\n\r\n`,
      );
    });

    socket.setEncoding("utf8");
    socket.on("data", (chunk: string) => {
      response += chunk;
    });
    socket.on("error", reject);
    socket.on("close", () => {
      resolve({
        status: Number(response.slice(9, 12)),
        body: response.slice(response.indexOf("\r\n\r\n") + 4),
      });
    });
  });
}

export async function holdStats(port: number): Promise<HoldStats> {
  return JSON.parse((await httpGet(port, "/__hold/stats")).body) as HoldStats;
}
