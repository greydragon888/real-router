---
"@real-router/sources": minor
---

Add `createLiveRouteNodeSource()` and `createLiveRouteSource()`, for an adapter that creates components while the router announces a navigation (#2946)

Router listeners run in the order they subscribed, so a component that an earlier listener creates reads its route before the source has heard of the navigation. `getSnapshot()` of a live source gives such a read the snapshot that the source is about to tell, and its listeners are told in their turn. `createRouteNodeSource()` and `createRouteSource()` answer with what they told last, as before.

`createLiveRouteNodeSource(router, nodeName)` is cached per router and node, and `createLiveRouteSource(router)` makes a source per call, as their counterparts do.
