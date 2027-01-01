---
"@real-router/core": patch
---

Store nothing of a `setAll` that a check refuses (#3279)

Core asks the checks at `setDependencies:count` about each new key of the bag. It asked just before it stored the key, so a refusal left the keys before that one in the record. Now it asks about all of them first:

```ts
getPluginApi(router).addCheck("setDependencies:count", (count) => {
  if (count >= 1) {
    throw new RangeError("one dependency at most");
  }
});

const dependencies = getDependenciesApi(router);

dependencies.setAll({ a: 1, b: 2 }); // throws the RangeError
dependencies.getAll(); // was { a: 1 }, now {}
```

The first argument is the same number as before: the keys of the record once every key before this one is stored. A check that counts `getAll()` instead finds the record as it was before the call, at each key, and lets the later ones pass. Read the argument.
