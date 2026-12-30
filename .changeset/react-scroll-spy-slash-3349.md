---
"@real-router/react": patch
---

`scrollSpy` takes `/guide/` and `/guide` for one page (#3349)

`trailingSlash: "preserve"`, the default, keeps the slash of the address that is opened, and the router prints none when the app navigates. So a new query, or the way back from a dialog with a route of its own, looked like a move to another page. The spy forgot the section that the user was on, and the hash could name another one.
