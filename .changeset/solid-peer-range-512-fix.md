---
"@real-router/solid": patch
---

The peer range of `solid-js` ends before Solid 2 (#512)

`>=1.7.0` admitted Solid 2, which has neither `solid-js/store` nor `solid-js/web`: the install passed without a warning, and the build of the application failed. The range is now `>=1.7.0 <2.0.0`.
