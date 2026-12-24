/**
 * Core hot-path benchmarks — `rewritePathOnMatch: false` matcher form.
 *
 * The matched state keeps the URL it was read from as its path. Both arms read
 * a route with a codec, so a call of `encodeParams` or a printed URL that this
 * form adds to a match shows in them. Their twins under the default form are
 * `matchPath/codec` and `start/codec` in `default.bench.ts`. Isolated in its
 * own file/process to keep its matcher shape from polluting the default-form
 * inline caches (§9.2).
 */
import { createRouter } from "../../src";
import { getPluginApi } from "../../src/api";
import {
  batched,
  batchedAsync,
  CODEC_URL,
  codecRoutes,
  isMain,
  keep,
  makeBench,
  settleHeap,
} from "./fixtures";

export async function run(): Promise<void> {
  const bench = makeBench("source-path");

  {
    const router = createRouter(codecRoutes(), { rewritePathOnMatch: false });

    await router.start("/");
    const api = getPluginApi(router);

    bench.add(
      "matchPath/source-path-codec",
      batched(200, () => {
        keep(api.matchPath(CODEC_URL));
      }),
    );
  }

  {
    const router = createRouter(codecRoutes(), { rewritePathOnMatch: false });

    bench.add(
      "start/source-path-codec",
      batchedAsync(70, async () => {
        keep(await router.start(CODEC_URL));
        router.stop();
      }),
    );
  }

  await settleHeap();
  await bench.run();
  console.table(bench.table());
}

if (isMain(__filename)) {
  run().catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  });
}
