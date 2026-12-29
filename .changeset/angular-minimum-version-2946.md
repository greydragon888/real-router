---
"@real-router/angular": minor
---

The adapter needs Angular 22.1.3 or later (#2946)

**Breaking Change:** the peer dependencies are `@angular/core` and `@angular/common` `>=22.1.3`, where they were `>=22.0.0`. `<route-view>` now removes a page as the router leaves it. Before 22.1.3 an effect that removes its own page fails inside Angular (`view[EFFECTS] is not iterable`), and a page that navigates from an effect does just that.

**Migration:** `ng update @angular/cli@^22 @angular/core@^22`. An application that stays on an earlier release keeps `@real-router/angular` 0.28.
