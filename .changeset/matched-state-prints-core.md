---
"@real-router/core": minor
---

A URL whose state its route cannot print is refused (#3017)

`matchPath()` prints the state it makes of a URL, through the route's `encodeParams`, and throws when the print fails. Such a URL used to open: the page showed a state that `buildPath()` and `navigate()` refuse. Now `start()` rejects with the error, on the server too, `matchUrl()` of the URL plugins throws it, and a navigation the browser starts to such a URL is refused. In `@real-router/ssr-utils`, `completeHydration()` rejects, and so does `getStaticPaths()` for an entry whose URL is one of these, which fails the build.

**Breaking Change:** these URLs opened, or gave a 404, and are refused now, whatever `rewritePathOnMatch` is:

- The route has `encodeParams` and no `decodeParams`, and the encoder does not take the URL's strings: `params.day.toISOString()`. Its links work, a reload fails. Add `decodeParams`.
- A route without `decodeParams` forwards to one whose encoder does not take strings, `/old/:day` to `/day/:day`, even when the target has a decoder: a URL runs the decoder of the route it matched, not the target's. Give the forwarding route the same `decodeParams`.
- `decodeParams` or `encodeParams` leaves out a path param, a parent's included: `({ params, search }) => ({ params: { id: Number(params.id) }, search })` on a child of `/shop/:shopId`. Spread the rest: `{ ...params, id: Number(params.id) }`.
- `decodeParams` returns a value `encodeParams` throws on, such as the Invalid Date it makes of `/day/garbage`. Throw `noMatch()` for a value that is not the route's.
- `encodeParams` reads an optional query key without checking that it is there, or returns a promise.
- `forwardTo` leads to a route with a path param that neither the URL nor a default supplies.
- The query holds a value its format does not print, such as a list of dates, whether `decodeParams`, a `forwardState` interceptor or `defaultSearch` put it there.
- A `forwardState` interceptor names a route that does not exist.

Under `rewritePathOnMatch: false` a match did not call `encodeParams`. It does now, once, and the option decides only which path the state carries.

A Back to an entry that `@real-router/browser-plugin` or `@real-router/hash-plugin` wrote is unchanged: it restores the state the entry holds and runs no codec. `@real-router/navigation-plugin` reads the URL of every entry, so there a Back to a page of this list is refused, even when a link opened it.

`replace()` of the routes API throws the same error when the current URL is one of these under the new routes. The new routes are in place by then, and the router keeps the state it had.
