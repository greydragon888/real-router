---
"@real-router/core": minor
---

Drop `nonAbsoluteChildren` from the matcher's node type (#3148)

**Breaking Change:** the `Matcher` type exported from `@real-router/core/validation` no longer declares `nonAbsoluteChildren` on its nodes: the input of `registerTree()` and the segments that `match()` and `getSegmentsByName()` return. The matcher never read the field, and nothing changes at runtime. Code typed against `Matcher` that reads the field off a segment, or sets it on a `registerTree()` input, stops compiling.

**Migration:** drop the property from a `registerTree()` input. To list a node's non-absolute children, read them from the route tree (`getPluginApi(router).getTree()`, typed by `RouteTree` from `@real-router/core/validation`), whose nodes keep the field.
