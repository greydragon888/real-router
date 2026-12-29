---
"@real-router/angular": patch
---

`injectRouteExit` runs only for a component that has been rendered (#3447)

A page that calls `injectRouteExit` and sends the visitor on from its constructor, as in "not signed in, go to login", ran its own exit handler before Angular had created its view. A handler that reads `viewChild.required()` threw `NG0951` there, the router refused the redirect, and the visitor stayed on the page.

- The handler of a component or a directive now runs for a leave that begins once Angular has rendered it. A page that is left earlier runs nothing, so its handler no longer refuses or delays the redirect. That covers a redirect from the constructor of the page, from `ngOnInit`, `ngAfterViewInit` or an `effect()` as the page opens, and from those of a component inside it. A redirect from `afterNextRender()` or later runs the handler, as before.
- A layout that opens together with its page, at the URL the app opens at or in a section that a link opens, does not hear such a redirect either.
- A page that an error in its constructor, or in the constructor of a component inside it, keeps off the screen no longer holds the visitor.
- Three kinds of component on the page run their handler from the next task on at the latest, and no longer at once: one that an error, or a `detach()` above it, keeps Angular from rendering; one that the app renders with a `detectChanges()` of its own; and one that calls `injectRouteExit` when it is already on the page.
- On the server the handler of a component or a directive does not run. A call anywhere else, in a root service for example, works as before.
- A test renders a component before it leaves the page: `fixture.detectChanges()`.
