# @real-router/rx

[![Mutation Score](https://img.shields.io/endpoint?style=flat-square&url=https%3A%2F%2Fbadge-api.stryker-mutator.io%2Fgithub.com%2Fgreydragon888%2Freal-router%2Fmaster%3Fmodule%3Drx)](https://dashboard.stryker-mutator.io/reports/github.com/greydragon888/real-router/master?module=rx)
[![npm](https://img.shields.io/npm/v/@real-router/rx.svg?style=flat-square)](https://www.npmjs.com/package/@real-router/rx)
[![npm downloads](https://img.shields.io/npm/dm/@real-router/rx.svg?style=flat-square)](https://www.npmjs.com/package/@real-router/rx)
[![bundle size](https://deno.bundlejs.com/?q=@real-router/rx&treeshake=[*]&badge=detailed)](https://bundlejs.com/?q=@real-router/rx&treeshake=[*])
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg?style=flat-square)](../../LICENSE)

> Reactive Observable API for [Real-Router](https://github.com/greydragon888/real-router). State streams, event streams, built-in operators, TC39 Observable and RxJS interop. Zero-cost opt-in — only bundled when imported.

## Installation

```bash
npm install @real-router/rx
```

**Peer dependency:** `@real-router/core`

## Quick Start

```typescript
import { state$, map, filter, distinctUntilChanged } from "@real-router/rx";

state$(router)
  .pipe(
    map(({ route }) => route.params.categoryId),
    filter((id) => id !== undefined),
    distinctUntilChanged(),
  )
  .subscribe((categoryId) => {
    loadCategory(categoryId);
  });
```

## Documentation

The API reference lives on the wiki: [rx](https://github.com/greydragon888/real-router/wiki/rx-package).

| Topic | Wiki section |
| ----- | ------------ |
| `state$`, `events$`, `observable`, `RxObservable` | [API Reference](https://github.com/greydragon888/real-router/wiki/rx-package#api-reference) |
| `map`, `filter`, `debounceTime`, `distinctUntilChanged`, `takeUntil` | [Operators](https://github.com/greydragon888/real-router/wiki/rx-package#operators) |
| Chaining operators with `.pipe()` | [Pipe Composition](https://github.com/greydragon888/real-router/wiki/rx-package#pipe-composition) |
| `for await` over a stream | [Async Iteration](https://github.com/greydragon888/real-router/wiki/rx-package#async-iteration) |
| `error` keeps the stream open, unlike TC39 and RxJS | [`observable(router)`](https://github.com/greydragon888/real-router/wiki/rx-package#observablerouter) |
| Event filtering and RxJS `from()` | [Usage Examples](https://github.com/greydragon888/real-router/wiki/rx-package#usage-examples) |
| Moving off `Symbol.observable` | [Migration Guide](https://github.com/greydragon888/real-router/wiki/rx-package#migration-guide) |

## Related Packages

| Package | Description |
|---------|-------------|
| [@real-router/core](https://www.npmjs.com/package/@real-router/core) | Core router (required peer dependency) |
| [@real-router/sources](https://www.npmjs.com/package/@real-router/sources) | `useSyncExternalStore`-based alternative |
| [@real-router/react](https://www.npmjs.com/package/@real-router/react) | React integration |

## Contributing

See [contributing guidelines](../../CONTRIBUTING.md) for development setup and PR process.

## License

[MIT](../../LICENSE) © [Oleg Ivanov](https://github.com/greydragon888)
