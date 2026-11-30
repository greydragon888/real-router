---
"@real-router/ssr-utils": minor
---

`getStaticPaths` treats an empty array in `search` as absence, and a refusal names more of its causes (#3035)

- An entry such as `{ search: { tags: [] } }` builds the page without `tags`, as `{ search: { tags: undefined } }` does. Core's query build prints no key for an empty array in any `arrayFormat`, so the lost-key check refused such an entry and blamed the wrong channel or a missing declaration. A route whose `encodeParams` leaves an empty list out builds its page the same way. The `@real-router/core` 0.171.1 notes list an empty tag list as still refused; it is accepted now.
- In `params` an empty array is a value like any other: `{ params: { tags: [] } }` is still refused.
- Any other value whose key does not come back from matching the URL is still refused: `null` under `nullFormat: "hidden"`, say, or a value the route's `encodeParams` leaves out that neither its `decodeParams` nor its `defaultSearch` gives back. The message names that cause; leave the key out of that page's entry. A key supplied in both bags is judged by its `search` value.
- A key the route's `decodeParams` drops, or one the URL loses to another route — a static `/about` takes the URL `/:slug` builds for `about` — is refused as before, and the message now names that cause beside the channel and the declaration.

**Breaking Change:** a key the route declares nowhere, holding an empty array in `search` under `queryParamsMode: "default"` or `"strict"`, builds the page instead of throwing. The README and the wiki said such a key throws.

**Migration:** none, unless a build relied on that throw. A non-empty value under such a key still throws.
