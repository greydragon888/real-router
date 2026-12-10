import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { injectDeferredScripts } from "../../src/server";

const decoder = new TextDecoder();
const noop = (): void => undefined;

function makeHtmlStream(chunks: string[]): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();

  return new ReadableStream<Uint8Array>({
    async start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(encoder.encode(chunk));
        await Promise.resolve();
      }

      controller.close();
    },
  });
}

async function drain(stream: ReadableStream<Uint8Array>): Promise<string> {
  const reader = stream.getReader();
  const out: string[] = [];

  for (;;) {
    const { done, value } = await reader.read();

    if (done) {
      break;
    }

    out.push(decoder.decode(value));
  }

  return out.join("");
}

/**
 * An upstream that sends one chunk and stays open, as a render stream does
 * while it waits on a suspended boundary: only a cancel ends it.
 */
function makeOpenHtmlStream(
  chunk: string,
  onCancel: () => void,
): ReadableStream<Uint8Array> {
  return new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new TextEncoder().encode(chunk));
    },
    cancel() {
      onCancel();
    },
  });
}

/** The settle scripts in `output`, each as `key:value` or `key:error`, sorted. */
function settledKeys(output: string): string[] {
  return [...output.matchAll(/__rrDefer(Error)?__\("(\w+)"/g)]
    .map(
      ([call, , key]) =>
        `${key}:${call.startsWith("__rrDeferError__") ? "error" : "value"}`,
    )
    .toSorted((a, b) => a.localeCompare(b));
}

/** What a drained stream over `buildMixedDeferred(seed, false)` settles. */
const MIXED_SETTLED = ["eagerReject:error", "fast:value", "slowOk:value"];

/**
 * Settle a long-poll-style deferred map: fast resolve, slow resolve, eager
 * reject. The mix exercises the `Promise.allSettled` close-condition under
 * realistic skew (fast script lands before slow, error script lands at
 * its own pace).
 *
 * `includeNeverSettles=true` adds a pending-forever promise — only the
 * cancellation path can survive this (drained streams would deadlock on
 * `Promise.allSettled`).
 */
function buildMixedDeferred(
  seed: number,
  includeNeverSettles: boolean,
): Record<string, Promise<unknown>> {
  const fast = Promise.resolve({ k: "fast", seed });
  const slowOk = new Promise<unknown>((resolve) => {
    setTimeout(() => {
      resolve({ k: "slow", seed });
    }, 5);
  });
  const eagerReject = Promise.reject(new Error(`boom-${seed}`));

  // Attach a sibling .catch so Node's tracker stays quiet — the stream's
  // settle handler still observes the rejection and emits the error script.
  eagerReject.catch(() => undefined);

  const map: Record<string, Promise<unknown>> = {
    fast,
    slowOk,
    eagerReject,
  };

  if (includeNeverSettles) {
    // Pending forever — only the cancel() path can complete; included to
    // prove that consumer cancellation tears down without waiting on this
    // promise.
    map.neverSettles = new Promise<unknown>(() => {});
  }

  return map;
}

describe("injectDeferredScripts stress", () => {
  beforeAll(() => {
    vi.spyOn(console, "warn").mockImplementation(noop);
    vi.spyOn(console, "error").mockImplementation(noop);
  });

  afterAll(() => {
    vi.restoreAllMocks();
  });

  it("500 concurrent streams with mixed resolution + mid-stream cancel: each drained stream carries every settle script, each cancel reaches its upstream", async () => {
    // Half the streams are drained to completion; the other half are
    // cancelled after their first chunk while their upstream is still open.
    // A drained stream carries its HTML and one settle script per deferred
    // key — a value or an error — and a cancel reaches the upstream.
    const seenUnhandled: unknown[] = [];
    const trackUnhandled = (reason: unknown): void => {
      seenUnhandled.push(reason);
    };
    let upstreamCancels = 0;
    const countCancel = (): void => {
      upstreamCancels += 1;
    };

    process.on("unhandledRejection", trackUnhandled);

    try {
      const results = await Promise.all(
        Array.from({ length: 500 }, async (_, i) => {
          if (i % 2 === 0) {
            const output = await drain(
              injectDeferredScripts(
                makeHtmlStream([
                  `<html><body data-i="${i}">`,
                  `chunk-${i}`,
                  `</body></html>`,
                ]),
                buildMixedDeferred(i, false),
                { bootstrap: false },
              ),
            );

            return {
              tagged: output.includes(`data-i="${i}"`),
              settled: settledKeys(output),
            };
          }

          // Only a cancelled stream carries a never-settles promise: a
          // drained one closes once its whole deferred map has settled.
          const reader = injectDeferredScripts(
            makeOpenHtmlStream(`<html><body data-i="${i}">`, countCancel),
            buildMixedDeferred(i, true),
            { bootstrap: false },
          ).getReader();

          await reader.read();
          await reader.cancel("test-abort");

          return "cancelled";
        }),
      );

      expect(results).toStrictEqual(
        Array.from({ length: 500 }, (_, i) =>
          i % 2 === 0 ? { tagged: true, settled: MIXED_SETTLED } : "cancelled",
        ),
      );
      expect(upstreamCancels).toBe(250);

      // Settle pending microtasks so any unhandledRejection has a chance
      // to fire before the assertion.
      await new Promise((r) => setTimeout(r, 20));

      // The never-settles promise is pending, not rejected, and the eager
      // reject carries its own `.catch`: nothing reaches the tracker.
      expect(seenUnhandled).toStrictEqual([]);
    } finally {
      process.off("unhandledRejection", trackUnhandled);
    }
  });

  it("500 concurrent streams with random upstream HTML errors: each error fails its own stream only, no unhandled rejections", async () => {
    // Functional `server.test.ts` covers the single-stream
    // upstream-HTML-throws path. Here a third of the upstreams error
    // mid-stream, a third are cancelled by the consumer and a third drain,
    // all interleaved: an upstream error fails its own wrapped stream with
    // that error, and a drained neighbour still carries its HTML and every
    // settle script.
    const seenUnhandled: unknown[] = [];
    const trackUnhandled = (reason: unknown): void => {
      seenUnhandled.push(reason);
    };

    process.on("unhandledRejection", trackUnhandled);

    try {
      const outcomes = await Promise.all(
        Array.from({ length: 500 }, async (_, i) => {
          // Roughly 1/3 throw upstream, 1/3 are consumer-cancelled
          // mid-stream, 1/3 drain normally — picks a balanced mix.
          const mode = i % 3;
          const html = new ReadableStream<Uint8Array>({
            async start(controller) {
              const encoder = new TextEncoder();

              controller.enqueue(encoder.encode(`<html data-i="${i}">`));
              await Promise.resolve();

              if (mode === 0) {
                // Upstream throws — exercises the `controller.error`
                // branch in server.ts forward loop.
                controller.error(new Error(`upstream-boom-${i}`));

                return;
              }

              controller.enqueue(encoder.encode(`body-${i}`));
              await Promise.resolve();
              controller.enqueue(encoder.encode(`</html>`));
              controller.close();
            },
          });
          const stream = injectDeferredScripts(
            html,
            buildMixedDeferred(i, false),
            { bootstrap: false },
          );

          if (mode === 1) {
            const reader = stream.getReader();

            await reader.read();
            await reader.cancel("consumer-abort");

            return "cancelled";
          }

          try {
            const output = await drain(stream);

            return {
              tagged: output.includes(`data-i="${i}"`),
              settled: settledKeys(output),
            };
          } catch (error) {
            return `error:${(error as Error).message}`;
          }
        }),
      );

      expect(outcomes).toStrictEqual(
        Array.from(
          { length: 500 },
          (_, i) =>
            [
              `error:upstream-boom-${i}`,
              "cancelled",
              { tagged: true, settled: MIXED_SETTLED },
            ][i % 3],
        ),
      );

      // Settle pending microtasks so any unhandledRejection has time to
      // fire before assertion.
      await new Promise((r) => setTimeout(r, 30));

      // The eager-reject promise in `buildMixedDeferred` carries its own
      // `.catch`, so nothing reaches the tracker.
      expect(seenUnhandled).toStrictEqual([]);
    } finally {
      process.off("unhandledRejection", trackUnhandled);
    }
  });

  it("2000 concurrent injectDeferredScripts streams complete without crash", async () => {
    // High-fanout smoke — 2000 parallel streams, each tiny, each with one
    // immediately-resolved deferred. Verifies the helper survives mass
    // concurrent construction + teardown without exhausting per-stream
    // resources (open readers, registered controllers).
    const outputs = await Promise.all(
      Array.from({ length: 2000 }, async (_, i) => {
        const html = makeHtmlStream([`<i>${i}</i>`]);
        const stream = injectDeferredScripts(
          html,
          { only: Promise.resolve(i) },
          { bootstrap: false },
        );

        return drain(stream);
      }),
    );

    expect(outputs).toHaveLength(2000);

    for (let i = 0; i < 2000; i++) {
      expect(outputs[i]).toContain(`<i>${i}</i>`);
      // Settle script for the one deferred key landed.
      expect(outputs[i]).toContain('__rrDefer__("only",');
    }
  });
});
