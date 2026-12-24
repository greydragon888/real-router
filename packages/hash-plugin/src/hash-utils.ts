// packages/hash-plugin/src/hash-utils.ts

import { isPageOriginUrl, safelyEncodePath, safeParseUrl } from "./browser-env";

function escapeRegExp(str: string): string {
  return str.replaceAll(/[$()*+.?[\\\]^{|}-]/g, String.raw`\$&`);
}

export function createHashPrefixRegex(hashPrefix: string): RegExp | null {
  if (!hashPrefix) {
    return null;
  }

  return new RegExp(`^#${escapeRegExp(hashPrefix)}`);
}

/**
 * Extract path from URL hash, stripping hash prefix.
 *
 * @param hash - URL hash (e.g., "#/path" or "#!/path")
 * @param prefixRegex - Pre-compiled regex for prefix stripping (null if no prefix)
 * @returns Extracted path (e.g., "/path")
 */
export function extractHashPath(
  hash: string,
  prefixRegex: RegExp | null,
): string {
  if (hash === "" || hash === "#") {
    return "/";
  }

  const path = prefixRegex ? hash.replace(prefixRegex, "") : hash.slice(1);

  return path || "/";
}

export function hashUrlToPath(url: string, prefixRegex: RegExp | null): string {
  const parsedUrl = safeParseUrl(url);
  const hashPath = extractHashPath(parsedUrl.hash, prefixRegex);

  return hashPath.includes("?") ? hashPath : hashPath + parsedUrl.search;
}

/**
 * `hashUrlToPath`, and `undefined` for a URL of another origin and for one whose
 * fragment is not the configured prefix and a path — no fragment, or an anchor
 * of the page (`#section`). An empty fragment (`#`) is the root path, as it is
 * for `matchUrl`. The path before `#` is not compared, as `matchUrl` compares
 * none: a link to another hash router of the origin reads as this one's.
 */
export function ownHashUrlToPath(
  url: string,
  prefixRegex: RegExp | null,
): string | undefined {
  if (!url.startsWith("#") && !isPageOriginUrl(url)) {
    return undefined;
  }

  const { hash } = safeParseUrl(url);

  return hash !== "" && extractHashPath(hash, prefixRegex).startsWith("/")
    ? hashUrlToPath(url, prefixRegex)
    : undefined;
}

/**
 * Build the router-side location string from a hash + query pair.
 *
 * Encodes the hash path via `safelyEncodePath` after stripping the
 * configured prefix, then appends the outer `search` only when the hash
 * path itself does not already carry a `?` — otherwise the outer search
 * would be duplicated (see `url.test.ts` — "well-formed path (no double '?')").
 *
 * The `getLocation` callback of the browser the factory builds with
 * `createSafeBrowser`.
 */
export function buildHashLocation(
  hash: string,
  search: string,
  prefixRegex: RegExp | null,
): string {
  const hashPath = safelyEncodePath(extractHashPath(hash, prefixRegex));

  return hashPath.includes("?") ? hashPath : hashPath + search;
}
