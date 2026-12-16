---
"@real-router/core": minor
---

`RouterError#setAdditionalFields` refuses `fields` that are not a plain object (#3275)

**Breaking Change:** the call throws `TypeError: [RouterError.setAdditionalFields] fields must be a plain object, got <shape>` before it writes anything — the check `extendRouter` and the dependency bags of `createRouter`, `cloneRouter` and `getDependenciesApi(router).setAll` already make. Two shapes the parameter's type admits are refused, and their own fields were written before: a class instance held under an object literal type (`const details: { reason: string } = new Details()`), and a plain object made in another realm, such as a `node:vm` context or an iframe.

- A string or an array wrote its indices as fields (`"0"`, `"1"`, …), on a pre-allocated error for every later caller too; a number wrote nothing; `null` and `undefined` threw the engine's `TypeError` without the prefix. The parameter's type rules each of them out.

**Migration:** spread such a value into a plain object first; the call writes the same fields as before.

```diff
- error.setAdditionalFields(details);
+ error.setAdditionalFields({ ...details });
```
