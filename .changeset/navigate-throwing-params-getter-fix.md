---
"@real-router/core": patch
---

`navigate()` with a `params` getter that throws no longer leaks an unhandled rejection (#3106)

A `navigate()` left without `await` whose `params` bag has a getter that throws raised an unhandled rejection, and the router's logger wrote nothing. It now raises none, and the logger writes `Unexpected navigation error` once, whether the caller handles the rejection or not, as it already did for a `search` or `opts` getter that throws. A caller that awaits the call still gets the getter's own error.
