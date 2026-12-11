# @real-router/route-utils

[![npm](https://img.shields.io/npm/v/@real-router/route-utils.svg?style=flat-square)](https://www.npmjs.com/package/@real-router/route-utils)
[![npm downloads](https://img.shields.io/npm/dm/@real-router/route-utils.svg?style=flat-square)](https://www.npmjs.com/package/@real-router/route-utils)
[![bundle size](https://deno.bundlejs.com/?q=@real-router/route-utils&treeshake=[*]&badge=detailed)](https://bundlejs.com/?q=@real-router/route-utils&treeshake=[*])
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg?style=flat-square)](../../LICENSE)

> Cached read-only query API for [Real-Router](https://github.com/greydragon888/real-router) route tree structure. Pre-computed ancestor chains, sibling lookups, and dot-bounded segment testers.

## Installation

```bash
npm install @real-router/route-utils
```

**Peer dependency:** `@real-router/core`

## Quick Start

```typescript
import { createRouter } from "@real-router/core";
import { getPluginApi } from "@real-router/core/api";
import { getRouteUtils, startsWithSegment } from "@real-router/route-utils";

const router = createRouter([
  { name: "home", path: "/" },
  { name: "users", path: "/users", children: [
    { name: "profile", path: "/:id", children: [
      { name: "edit", path: "/edit" },
    ]},
    { name: "settings", path: "/settings" },
  ]},
  { name: "admin", path: "/admin" },
]);

const utils = getRouteUtils(getPluginApi(router).getTree());

utils.getChain("users.profile");                  // ["users", "users.profile"]
utils.getSiblings("users");                        // ["home", "admin"]
utils.isDescendantOf("users.profile", "users");    // true

startsWithSegment("users.profile", "users");       // true
```

## Documentation

The API reference lives on the wiki: [route-utils](https://github.com/greydragon888/real-router/wiki/route-utils).

| Topic | Wiki section |
| ----- | ------------ |
| `getChain`, `getSiblings`, `isDescendantOf` | [`RouteUtils`](https://github.com/greydragon888/real-router/wiki/route-utils#routeutils) |
| The cached factory | [`getRouteUtils(root)`](https://github.com/greydragon888/real-router/wiki/route-utils#getrouteutilsroot) |
| Segment testers: direct, curried and `State` forms | [`startsWithSegment`](https://github.com/greydragon888/real-router/wiki/route-utils#startswithsegmentroute-segment), [`endsWithSegment`](https://github.com/greydragon888/real-router/wiki/route-utils#endswithsegmentroute-segment), [`includesSegment`](https://github.com/greydragon888/real-router/wiki/route-utils#includessegmentroute-segment), [`areRoutesRelated`](https://github.com/greydragon888/real-router/wiki/route-utils#areroutesrelatedroute1-route2) |
| Allowed characters, length limit, `null` and empty segments | [Segment Validation](https://github.com/greydragon888/real-router/wiki/route-utils#segment-validation) |
| Breadcrumbs, menu active state, curried testers | [Usage Examples](https://github.com/greydragon888/real-router/wiki/route-utils#usage-examples) |

## Related Packages

| Package | Description |
|---------|-------------|
| [@real-router/core](https://www.npmjs.com/package/@real-router/core) | Core router |
| [@real-router/react](https://www.npmjs.com/package/@real-router/react) | React integration (`useRouteUtils` hook) |

## Contributing

See [contributing guidelines](../../CONTRIBUTING.md) for development setup and PR process.

## License

[MIT](../../LICENSE) © [Oleg Ivanov](https://github.com/greydragon888)
