// The example's built server behind a layer that holds a request carrying an
// `x-hold-until-closed` header until its client has closed the connection, and
// only then hands it to the app: the app receives a request that is closed
// already. An asynchronous layer in front of the app (a session lookup, say)
// does the same to a client that goes away right after sending its request.
// Every other request goes straight to the app.
//
//   node shared/e2e/closed-request-server.mjs <path to the built server.mjs>
//
// It listens on a free port of 127.0.0.1 and prints `listening <port>` once.
// `GET /__hold/stats` answers:
// - `held`, how many requests it held, and `abortedAtHandoff`, how many of
//   them reached the app with `request.aborted` set — the sign
//   `@angular/ssr/node` reads to create the Web `Request` aborted;
// - `closedAtOnce`, how many requests carried `x-closed-at-once` — their
//   client closes the connection right after sending — and
//   `closedInsideAngular`, how many of those closed while Angular served them.
//   `@angular/ssr/node` listens to `aborted` on a request it takes open; the
//   layer's own listener, added first, runs first and still sees that one.
import http from "node:http";
import { pathToFileURL } from "node:url";

const [serverModule] = process.argv.slice(2);
const { app } = await import(pathToFileURL(serverModule).href);

let held = 0;
let abortedAtHandoff = 0;
let closedAtOnce = 0;
let closedInsideAngular = 0;

const server = http.createServer((request, response) => {
  if (request.url === "/__hold/stats") {
    response.setHeader("Content-Type", "application/json");
    response.end(
      JSON.stringify({
        held,
        abortedAtHandoff,
        closedAtOnce,
        closedInsideAngular,
      }),
    );

    return;
  }

  if (request.headers["x-hold-until-closed"] === undefined) {
    if (request.headers["x-closed-at-once"] !== undefined) {
      closedAtOnce += 1;
      request.once("aborted", () => {
        if (request.listenerCount("aborted") > 0) {
          closedInsideAngular += 1;
        }
      });
    }

    app(request, response);

    return;
  }

  held += 1;

  const handOff = () => {
    if (request.aborted) {
      abortedAtHandoff += 1;
    }

    app(request, response);
  };

  if (request.socket.destroyed) {
    handOff();
  } else {
    request.socket.once("close", handOff);
  }
});

server.listen(0, "127.0.0.1", () => {
  console.log(`listening ${server.address().port}`);
});
