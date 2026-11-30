---
"@real-router/ssr-utils": minor
---

`getStaticPaths` treats every `search` value the query format prints as no key as absence, not only an empty array (#3037)

- An entry such as `{ search: { tags: null } }` under `nullFormat: "hidden"` builds the page without `tags`, as `{ search: { tags: [] } }` does since #3035. So do an array of only nulls under `nullFormat: "hidden"` and `[null]` under `arrayFormat: "comma"`. The check asks core's `printsNoQueryKey` under the router's own `queryParams`, the rule the URL is printed by. The 0.6.0 notes list `null` under `nullFormat: "hidden"` as still refused; it is accepted now.
- The value asked about is the entry's own, before the route's `encodeParams`: a value that prints, but that the encoder leaves out of the URL and that neither `decodeParams` nor `defaultSearch` gives back, is still refused. The refusal names that cause and no longer lists a value that prints as no key among its causes.
- In `params` nothing changes: `{ params: { tags: [] } }` is still refused.

**Breaking Change:** an entry holding such a value in `search` builds the page instead of throwing, under a key the route declares nowhere with `queryParamsMode: "default"` or `"strict"` too. The README and the wiki said `null` under `nullFormat: "hidden"` throws.

**Migration:** none, unless a build relied on that throw. A value that prints still throws under a key the URL does not carry.
