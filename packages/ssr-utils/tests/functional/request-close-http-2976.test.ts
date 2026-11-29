import { once } from "node:events";
import { createServer, request as httpRequest } from "node:http";

import { errorCodes } from "@real-router/core";
import { getPluginApi } from "@real-router/core/api";
import { afterEach, describe, it, expect } from "vitest";

import { createRequestScope } from "@real-router/ssr-utils";

import { createTestRouter } from "../helpers";

import type { State } from "@real-router/core";
import type { IncomingMessage, Server, ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";

/**
 * On a real `http` server a Node request is closed when its client goes away:
 * `req.signal` aborts then, and not when the body has been read — which is when
 * the request's own `"close"` event comes (#2976).
 */

interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
}

function deferred<T = void>(): Deferred<T> {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((settle) => {
    resolve = settle;
  });

  return { promise, resolve };
}

function outcomeOf(promise: Promise<State>): Promise<string> {
  return promise.then(
    (state) => `resolved ${state.name}`,
    (error: unknown) =>
      `rejected ${String((error as { code?: unknown }).code)}`,
  );
}

async function readBody(message: IncomingMessage): Promise<number> {
  let length = 0;

  for await (const chunk of message) {
    length += (chunk as Buffer).length;
  }

  return length;
}

const BODY = "x".repeat(4096);

describe("a Node request on a real http server (#2976)", () => {
  let server: Server | undefined;

  async function listen(
    handler: (request: IncomingMessage, response: ServerResponse) => void,
  ): Promise<number> {
    server = createServer(handler);
    server.listen(0, "127.0.0.1");
    await once(server, "listening");

    return (server.address() as AddressInfo).port;
  }

  afterEach(async () => {
    if (server) {
      server.closeAllConnections();
      server.close();
      await once(server, "close");
      server = undefined;
    }
  });

  it("the client stays: after the body is read and the request's own close event, start() resolves and the router is not stopped", async () => {
    const base = createTestRouter();
    const port = await listen((request, response) => {
      void (async () => {
        const closed = once(request, "close");
        const scope = createRequestScope(request, base);
        const length = await readBody(request);

        await closed;

        const outcome = await outcomeOf(scope.router.start("/home"));
        const active = scope.router.isActive();

        await scope.dispose();
        response.end(JSON.stringify({ length, outcome, active }));
      })();
    });

    const answer = deferred<string>();
    const client = httpRequest(
      { port, host: "127.0.0.1", method: "POST", path: "/" },
      (reply) => {
        let text = "";

        reply.setEncoding("utf8");
        reply.on("data", (chunk: string) => {
          text += chunk;
        });
        reply.on("end", () => {
          answer.resolve(text);
        });
      },
    );

    client.end(BODY);

    expect(JSON.parse(await answer.promise)).toStrictEqual({
      length: BODY.length,
      outcome: "resolved home",
      active: true,
    });
  });

  it("the client goes away during start(), after the commit: CANCELLED", async () => {
    const base = createTestRouter();
    const committed = deferred();
    const result = deferred<string>();

    const port = await listen((request) => {
      void (async () => {
        const scope = createRequestScope(request, base);
        const aborted = once(request.signal, "abort");
        const gate = deferred();

        await readBody(request);

        // The client leaves after the commit, so only the scope's `abort`
        // listener stops the router before start() settles.
        getPluginApi(scope.router).addInterceptor(
          "start",
          async (next, path) => {
            const state = await next(path);

            committed.resolve();
            await gate.promise;

            return state;
          },
        );

        const started = outcomeOf(scope.router.start("/home"));

        await aborted;
        gate.resolve();
        result.resolve(await started);
        await scope.dispose();
      })();
    });

    const client = httpRequest({
      port,
      host: "127.0.0.1",
      method: "POST",
      path: "/",
    });

    client.on("error", () => {});
    client.end(BODY);

    await committed.promise;
    client.destroy();

    await expect(result.promise).resolves.toBe(
      `rejected ${errorCodes.TRANSITION_CANCELLED}`,
    );
  });
});
