---
"@real-router/angular": patch
---

Of two `realLink`s that open in this tab, one inside the other, only the inner one opens its route (#3328)

- A click on the inner link opened both routes, the outer one last, so the page ended there.
- A click event is taken once, by one link. A test that sends the same event object again opens nothing the second time: make an object for each click.
