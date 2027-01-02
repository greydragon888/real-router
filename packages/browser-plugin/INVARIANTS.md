# Invariants

> Property-based invariants verified via [fast-check](https://fast-check.dev/). See `tests/property/` for implementations.

## URL Roundtrip

| #   | Invariant                                           | Description                                                                                                                                                                                                                                                           |
| --- | --------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | `matchUrl(buildUrl(name))` preserves route name     | Parsing a URL that was built from a route name returns a state whose `name` matches the original input. Confirms that `buildUrl` and `matchUrl` are inverse operations for static routes.                                                                             |
| 2   | `matchUrl(buildUrl(name, params))` preserves params | After a full URL roundtrip with a parameterized route, the decoded `params.id` equals the original value. Verifies that URL encoding and decoding are symmetric for path parameters.                                                                                  |
| 3   | `buildUrl` is deterministic                         | Calling `buildUrl` twice with the same route name and params produces identical URLs. Ensures the function has no hidden state or randomness.                                                                                                                         |
| 4   | URL roundtrip preserves URL-unsafe characters       | Arbitrary strings (Unicode, slashes, percent-literals, query-like chars) survive the `buildPath → safeParseUrl → extractPath → matchPath` pipeline. Uses `fc.pre` to skip unsupported inputs — verifies that IF the route matches, the param value is preserved exactly. |
| 5   | The param survives `safelyEncodePath` too           | `matchPath(safelyEncodePath(buildPath(p))).id === p.id`. ⚠ Invariant 4 above names a pipeline that OMITS `safelyEncodePath`, and stayed true while that function corrupted every reserved escape (#1920) — the reload path runs it and the invariant did not. This one puts it in the chain.                                                                                                                                                                                                                                          |

## Base Path

| #   | Invariant                                        | Description                                                                                                                                                                                                                    |
| --- | ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1   | Built URL always starts with the configured base | For any normalized base path, `buildUrl` produces a URL that begins with that base followed by `/`. Confirms the base is always prepended and the path separator is never omitted.                                             |
| 2   | Roundtrip works for any normalized base          | `matchUrl(buildUrl(name))` returns the correct route name regardless of which normalized base path the router was configured with. Ensures base path stripping in `matchUrl` is the exact inverse of prepending in `buildUrl`. |
| 3   | Roundtrip preserves params for non-empty base    | With a non-empty base path, `params.id` survives a full `buildUrl` → `matchUrl` roundtrip unchanged. Confirms that base path stripping does not corrupt the path segment that carries the parameter.                           |

## Trailing Slash Normalization

| #   | Invariant                                                       | Description                                                                                                                                                                                               |
| --- | --------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Trailing slash in base has no effect on output                  | A base configured with a trailing slash (e.g., `/app/`) produces the same URL as the same base without one (e.g., `/app`). Verifies that `normalizeBase` is applied consistently before URL construction. |
| 2   | URLs built with a trailing-slash base contain no double slashes | When the base has a trailing slash, the resulting URL never contains `//`. Prevents malformed URLs that would break server routing or URL matching.                                                       |

## Query String Resilience

| #   | Invariant                                                 | Description                                                                                                                                                                                       |
| --- | --------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Arbitrary query strings do not break route resolution     | Appending random query parameters to a valid URL does not prevent `matchUrl` from identifying the correct route. Confirms the URL API separates pathname from search through the full pipeline.   |
| 2   | Query strings do not break parameterized route resolution | Appending random query parameters to a parameterized route URL preserves both route name and `params.id`. Verifies that search string extraction does not interfere with path parameter decoding. |

## Path Extraction

| #   | Invariant                                                         | Description                                                                                                                                                            |
| --- | ----------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | `extractPath` always returns a path starting with `/`             | For any pathname built from `base + path`, `extractPath` returns a result beginning with `/`. Guarantees the path matcher always receives valid input.                 |
| 2   | `extractPath(base, base)` returns `/`                             | When the pathname equals the base exactly (empty stripped path), the result is `/`. Covers the `index` route edge case.                                                |
| 3   | `extractPath` returns pathname unchanged when base does not match | When the pathname does not start with the configured base, `extractPath` returns it as-is. Ensures misconfigured or external URLs are not corrupted by base stripping. |

## URL Resolution — Negative Case

| #   | Invariant                                          | Description                                                                                                                                                          |
| --- | -------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | `matchUrl` returns undefined for non-matching URLs | URLs that do not correspond to any route in the tree produce `undefined`. Validates the negative path of the full URL resolution pipeline (parse → extract → match). |

## Refused Traversal (#2740)

| #   | Invariant | Description |
| --- | --------- | ----------- |
| 1   | A refused traversal returns to the entry it started from | After any journey of router navigations, a Back, Forward or `go(±n)` to an entry of another route that `canDeactivate` or `canActivate` refuses leaves the browser on the entry it started from, with the router's state unchanged, and the entry it reached keeps its URL: the same traversal after `stop()` lands on it. |
| 2   | A navigation committed while the return travels stands | After a refusal, a navigation the router commits while the plugin's `history.go()` travels stands on the router and the URL, and it is written where the return lands: a replace in place of the entry the traversal started from, a push after it (#2879) |

## A Page at Its Own Address (#3320)

| #   | Invariant | Description |
| --- | --------- | ----------- |
| 1   | An event within the document that keeps the URL keeps the page shown, though the URL opens another | The router shows the page of an address, a 404 in that page's place, the 404 of an address whose route came after it, or the parent of an index route. At a URL without a fragment, after any sequence of `history.pushState()` and `replaceState()` of the URL in view, before the page came or after it, of Backs and Forwards among those entries and of links to `#`, whatever state a script wrote on an entry, the page and the URL are the same, and an entry the user steps onto records the page. |

## Same-Origin URL

| #   | Invariant | Description |
| --- | --------- | ----------- |
| 1   | `buildUrl` never names another host | For any path and normalized base, the URL resolves on the page's origin. A path that begins with two of `/` and `\` — tab and newline between them do not count, the URL parser drops them — gets the `/.` prefix. |
| 2   | A router path that begins with `//` keeps its pathname | `new URL(buildUrl(path, ""), page).pathname === path`: the parser removes the dot segment, so the prefix changes the host the URL resolves to and nothing else. |

## Test Files

| File                                         | Invariants | Category                                                                                              |
| -------------------------------------------- | ---------- | ----------------------------------------------------------------------------------------------------- |
| `tests/property/browserPlugin.properties.ts` | 15         | URL roundtrip, base path, trailing slash, query string resilience, path extraction, negative matching |
| `tests/property/refused-traversal.properties.ts` | 2 | refused traversal |
| `tests/property/page-at-its-address.properties.ts` | 1 | a page at its own address |
| `tests/property/browser-env/browserEnv.properties.ts` | 2 of its properties | same-origin URL |
