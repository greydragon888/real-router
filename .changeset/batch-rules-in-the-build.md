---
"@real-router/core": patch
---

Ask the rules on a batch of routes in the build of the route table (#3517)

Internal refactor, no behaviour change. `createRouter`, and `add` and `replace` of `getRoutesApi`, each asked the rules on the routes they were given, such as "no name twice", around the build of the table. The build asks them now, so a rule written there holds at all three.
