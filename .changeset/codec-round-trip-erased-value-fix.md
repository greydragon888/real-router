---
"@real-router/validation-plugin": minor
---

The codec round-trip warning blames the query format, not the codec, for a value the format prints as no key (#3037)

A `search` value the query format prints as no key — an empty array in every `arrayFormat`, `null` under `nullFormat: "hidden"` — leaves no key in the URL a link builds, whichever codec the route has, so a reload gives it back only when the route's `decodeParams` or `defaultSearch` does. The warning blamed the codec for it (`its codec drops "tags" from state.search`, or `changes` when the decoder fills the missing key with another value) with a remedy for the codec. It now names the format and the remedies, each of which silences it:

> Route "list": the query format prints no key for the value of "tags", so a reload of the URL a link builds does not give back its value in state.search. Have decodeParams or defaultSearch give that value back when the URL has no "tags" key, or have encodeParams print it as text that decodeParams turns back.

The plugin asks core's `printsNoQueryKey` under the router's own `queryParams`, the rule the URL is printed by.

- A path slot is printed by the path, not by the query format: an empty array in `state.params` is still reported as its codec's.
- A value with no comparison key, such as a `Set`, keeps its own warning.
- A list holding `null` beside a value comes back without the `null` under `nullFormat: "hidden"` or `arrayFormat: "comma"`, and that is still reported as the codec's.

**Breaking Change:** such a key gets the format's warning instead of `its codec drops` or `its codec changes`. The wiki said it is reported as dropped whichever codec the route has.

**Migration:** a log filter or a test that matches the old warning for such a key matches the new text instead.
