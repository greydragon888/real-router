import { describe, expect, it } from "vitest";

import { serializeState } from "@real-router/ssr-utils";

/**
 * XSS-escape correctness at scale for `serializeState` (the SSR/SSG boot path).
 *
 * Its global escapes of `<`, `>` and `&` (`src/serializeState.ts`) are the
 * barrier against `</script>` breakout in the server-rendered HTML. The payload
 * carries many of each in two slots; the output must hold no raw one, and as
 * many escape sequences as `JSON.stringify` of the same state holds raw ones.
 */
describe("S27. serializeState XSS-escape correctness at scale", () => {
  // Each token contributes 2× `<` (`</script>`, `<img …>`), 2× `>` and 1× `&`.
  const TOKEN = "</script><img src=x onerror=alert(1)>&amp;";
  const N = 50_000;

  it(`escapes every one of >${N} dangerous chars — zero raw <, >, & survive`, () => {
    const attack = TOKEN.repeat(N);
    // Dangerous chars sit in a string param AND a top-level field, so the escape
    // must cover the whole serialized payload, not just one slot.
    const state = {
      name: "home",
      path: "/x",
      params: { q: attack },
      evil: attack,
    };

    // Independent oracle: count raw dangerous chars on the UN-escaped
    // serialization (exactly what serializeState's JSON.stringify produces and
    // then escapes over), so the expected escape counts are derived, not mirrored.
    const raw = JSON.stringify(state);
    const expectedLt = (raw.match(/</g) ?? []).length;
    const expectedGt = (raw.match(/>/g) ?? []).length;
    const expectedAmp = (raw.match(/&/g) ?? []).length;

    // The payload genuinely exercises all three escapes far past N (so a
    // single-occurrence `replace` regression leaves a huge raw residue).
    expect(expectedLt).toBeGreaterThan(N);
    expect(expectedGt).toBeGreaterThan(N);
    expect(expectedAmp).toBeGreaterThan(N);

    const result = serializeState(state);

    // (1) Not one raw dangerous char survives.
    expect(result).not.toContain("<");
    expect(result).not.toContain(">");
    expect(result).not.toContain("&");

    // (2) The literal breakout token must be gone from the embeddable output.
    expect(result).not.toContain("</script>");

    // (3) Exact counts: every raw char became its escape — none dropped/doubled.
    expect(result.match(/\\u003c/g) ?? []).toHaveLength(expectedLt);
    expect(result.match(/\\u003e/g) ?? []).toHaveLength(expectedGt);
    expect(result.match(/\\u0026/g) ?? []).toHaveLength(expectedAmp);
  });
});
