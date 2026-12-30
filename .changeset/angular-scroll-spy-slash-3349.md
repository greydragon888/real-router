---
"@real-router/angular": patch
---

The `scrollSpy` of `provideRealRouter` takes `/guide/` and `/guide` for one page (#3349)

`trailingSlash: "preserve"`, the default, keeps the slash of the address that is opened, and the router prints none when the app navigates. So the first change of the query looked like a move to another page. The spy forgot the section that the user was on, and the hash could name another one: when the user came back to a tab whose list the new query had sorted, for one.
