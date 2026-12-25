import { isBrowserEnvironment } from "./detect.js";
import { decodeHashFragment } from "./url-context.js";
import { safeParseUrl } from "./url-parsing.js";

export function extractPath(pathname: string, base: string): string {
  if (!pathname) {
    return "/";
  }

  if (base && (pathname === base || pathname.startsWith(`${base}/`))) {
    const stripped = pathname.slice(base.length);

    return stripped.startsWith("/") ? stripped : `/${stripped}`;
  }

  return pathname.startsWith("/") ? pathname : `/${pathname}`;
}

// A URL that starts with two of `/` and `\` names a host — `//evil.com` leaves
// the origin. The URL parser drops tab and newline anywhere, and reads `\` as
// `/` in http(s).
const HOST_PREFIX = /^\/[\t\n\r]*[/\\]/;

export function buildUrl(path: string, base: string): string {
  if (!path) {
    return base;
  }

  if (!base) {
    const url = path.startsWith("/") ? path : `/${path}`;

    // The parser removes the "." segment, so the pathname is still `path`
    // and the host stays the page's — the form the URL Standard serializes
    // such a path in.
    return HOST_PREFIX.test(url) ? `/.${url}` : url;
  }

  // Path "/" with a non-empty base would otherwise produce `"${base}/"` —
  // a trailing-slash URL (e.g. `/app/`). The canonical form of the base
  // (normalizeBase strips trailing slash) is `/app`, and the router's
  // `extractPath("/app", "/app")` round-trips to `"/"` regardless. Collapse
  // the index case to the canonical base to keep URLs symmetric.
  if (path === "/") {
    return base;
  }

  return path.startsWith("/") ? `${base}${path}` : `${base}/${path}`;
}

export function urlToPath(url: string, base: string): string {
  const parsedUrl = safeParseUrl(url);

  return extractPath(parsedUrl.pathname, base) + parsedUrl.search;
}

// The scheme and the authority an absolute URL starts with.
const ORIGIN = /^([a-z][\d+.a-z-]*:\/\/)([^#/?]*)/i;
// The login of an authority. A `\` ends the host in http(s), so what holds one
// is no login: `https://evil.com\@host/` leads to evil.com.
const LOGIN = /^[^@\\]*@/;

const originOf = (url: string): string | undefined => {
  const match = ORIGIN.exec(url);

  return match === null ? undefined : match[1] + match[2].replace(LOGIN, "");
};

/**
 * Whether `url` is on the page's origin: a path, or an absolute URL as the
 * browser writes it (`anchor.href`). The scheme and the host are compared as
 * text, so an application a desktop shell serves from `app://` or `file://` has
 * an origin too. A login is left out: on a page opened as `https://user:pass@host/`
 * the links carry it and `location.href` does not. Without a page, no absolute
 * URL is on its origin.
 */
export function isPageOriginUrl(url: string): boolean {
  const origin = originOf(url);

  if (origin === undefined) {
    return url.startsWith("/") && !HOST_PREFIX.test(url);
  }

  return (
    isBrowserEnvironment() && origin === originOf(globalThis.location.href)
  );
}

/**
 * `urlToPath` for a URL `buildUrl` can print, and `undefined` for any other:
 * one of another origin, one of no origin (`mailto:`), one outside `base`.
 */
export function ownUrlToPath(url: string, base: string): string | undefined {
  if (!isPageOriginUrl(url)) {
    return undefined;
  }

  const { pathname, search } = safeParseUrl(url);

  return !base || pathname === base || pathname.startsWith(`${base}/`)
    ? extractPath(pathname, base) + search
    : undefined;
}

/**
 * Like `urlToPath` but also returns the decoded URL fragment (#532).
 *
 * Used by URL plugins to extract `event.destination.url`'s hash without
 * dropping it the way `urlToPath` does. The hash is returned in decoded form
 * with no leading "#" — same form as stored in `state.context.url.hash`.
 */
export function urlToPathAndHash(
  url: string,
  base: string,
): { path: string; hash: string } {
  const parsed = safeParseUrl(url);
  const path = extractPath(parsed.pathname, base) + parsed.search;
  const hash = parsed.hash ? decodeHashFragment(parsed.hash.slice(1)) : "";

  return { path, hash };
}

/**
 * Parses an absolute URL and returns its path + search, stripped of `base`.
 * Alias of {@link urlToPath} kept for call-site readability — history-query
 * paths (Navigation API entries, etc.) are absolute URLs by contract.
 */
export function extractPathFromAbsoluteUrl(url: string, base: string): string {
  return urlToPath(url, base);
}
