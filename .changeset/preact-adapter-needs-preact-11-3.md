---
"@real-router/preact": minor
---

The adapter needs Preact 11.3.0 or later (#3476)

**Breaking Change:** the peer dependency is `preact` `>=11.3.0`, where it was `>=10.28.0 || ^11.0.0-0`. An earlier Preact can draw a page wrong after the user has left it:

- on 10.28.0 to 10.28.2 a page that waits for its data again stays on the screen beside the next one;
- on 10.28 and 10.29 a server-rendered `lazy()` page, left before its code has come, shows `[object Object]` when it is opened again;
- on 11.0 to 11.2 the cleanup of the page can undo what the next one has set, the title of the document for one.

**Migration:** follow the [upgrade guide of Preact](https://preactjs.com/guide/v11/upgrade-guide). With server rendering, take `preact-render-to-string` 6.8.2 or later too: an older one returns an empty string, without an error. What else an application notices is in [Moving to Preact 11.3](https://github.com/greydragon888/real-router/wiki/Preact-Integration#moving-to-preact-113). An application that stays on Preact 10 keeps `@real-router/preact` 0.27.
