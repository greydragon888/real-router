Заведи новый пакет в `packages/*` по чеклисту репозитория: скаффолд, обязательные доки, тесты, changeset, интеграция в монорепо и вики. Ни один пункт не пропускается молча — недоделанное называется в отчёте.

Входные данные:
$ARGUMENTS

Формат аргументов: имя пакета (`@real-router/foo` или `foo`) и одна фраза о назначении.

## Чеклист

Выполни КАЖДЫЙ пункт.

### Scaffold

- `package.json` — version **`0.0.1`** (changesets will bump to `0.1.0` on first release), `"type": "commonjs"`, dual ESM/CJS exports (`@real-router/internal-source` → `types` → `import` → `require`), `"bundle"` script (not `"build"` — turbo `build` task is an orchestrator with no own command)
- `@real-router/core` goes into `peerDependencies` as `workspace:>=<current core version>`, never into `dependencies`: with it there, a consumer whose core is a minor ahead installs a second copy of core — under npm even beside the peer entry (syncpack bans it)
- Each `@real-router/*` in `peerDependencies` goes into `devDependencies` too, as `workspace:^` — turbo builds its graph from that entry, not from the peer (`scripts/tests/peer-edges.test.mjs` fails a peer with no entry of the same name in `dependencies` or `devDependencies`; syncpack bans `@real-router/*` from `optionalDependencies`)
- `tsconfig.json` — extends `../../tsconfig.json`, include `src` and `tests`
- `tsconfig.node.json` — extends `../../tsconfig.node.json`, include `*.mts` and root configs
- `tsdown.config.mts` — use `createBrowserConfig()` or `createIsomorphicConfig()` from `../../tsdown.base.js` (the file on disk is `tsdown.base.ts` — the `.js` specifier is NodeNext resolution, not a typo)
- `vitest.config.mts` — extend `../../vitest.config.unit.mjs`, set `environment: "node"`
- `eslint.config.mjs` — re-export `../../eslint.config.mjs`

### Documentation (mandatory for every package)

- `CLAUDE.md` — Exports table, module structure diagram, gotchas section
- `README.md` — a landing into the package's wiki page: what the package is, install, one short Quick Start, links into the wiki (`.claude/rules/docs.md`, "Package-level docs")
- `ARCHITECTURE.md` — Source Structure diagram, key design decisions, data flow

### Tests

- Functional tests (`tests/functional/`) — 100% coverage required
- **Property-based tests** — evaluate whether the package has invariants that benefit from generative testing (pure functions, encode/decode symmetry, idempotent operations, ordering guarantees). If yes:
  - Create `vitest.config.properties.mts`, `tests/property/` directory
  - Create `INVARIANTS.md` — document each invariant with name, description, and why it must hold
  - Add `"test:properties"` script to `package.json`
- **Stress tests** — evaluate whether the package has concurrency, memory, or performance-sensitive paths (adapters with rapid re-renders, plugins handling thousands of transitions, reactive subscriptions). If yes:
  - Create `vitest.config.stress.mts`, `tests/stress/` directory
  - Add `"test:stress"` script to `package.json`

### Changesets

- Write the changesets through the Skill tool (`/changeset`): one file per affected public package, the bump from the table in `.changeset/README.md`
- If the new package required core changes — separate changeset for core

### Monorepo integration

- Run `pnpm install` to register workspace package
- Its commitlint scope: the directory name in `SCOPES` of `commitlint.config.mjs` — `scope-enum` rejects any other scope, and `pnpm commit` (`cz.config.js`) offers the same list
- `.size-limit.js` measures an npm-public package's bundle, or `SIZE_LIMIT_EXCEPTIONS` of `scripts/check-coverage-scope.mjs` says why not — check 4 of `pnpm lint:coverage-scope` fails a public package with neither
- A consumer of a `shared/` dir names that dir in the inputs of its tasks in its own `turbo.json` — check 5 of `pnpm lint:coverage-scope` names each task that misses it
- `classify` of `scripts/build-matrix.mjs` puts it in a shard bucket by its dependencies and symlinks, and `scripts/tests/build-matrix.test.mjs` asserts the number of packages in each bucket: raise the count of its bucket and the total, and leave its named lists of buckets alone: other cells build fixtures of a fixed size from them
- A framework adapter joins `UI_PACKAGES` of `scripts/tests/env-read-census.test.mjs`. A package whose work is an environment API — the URL and its history, DOM events, the host console — or server rendering and hydration joins `ENV_PACKAGES` there, by a design decision about that work. Any other package is isomorphic: the census fails it on an environment read outside the places it names, and on a symlink under its `src/`
- Update `CLAUDE.md` — package count (line 5), See Also link
- Update `ARCHITECTURE.md` — Package Map tree, Public packages list, Mermaid diagram node + deps
- The full graph passes with 0 failures — the pre-push hook runs it; read the task COUNT off that run, never off a number written here

### Wiki (separate repo: `real-router.wiki/`)

- Create dedicated page for the new package (API, examples, configuration) — the package's API reference; its README links here
- Update `_Sidebar.md` — add link to the new page
- Update existing pages affected by the new package (e.g., `Route.md` if new route config fields, `plugin-architecture.md` if new plugin pattern)
- What a page holds, the commit, the checkers and the release: `.claude/prompts/wiki.md`

## Гейты

- `pnpm install` обязателен до первой валидации — иначе фильтр по новому пакету молча не совпадёт.
- Число задач в графе `pnpm build` смотри прогоном (`turbo run build --dry=json`), а не по памяти: оно меняется с каждым пакетом.
- Первый publish в npm — человеческий: trusted publisher цепляется только к пакету, который уже есть в реестре ([npm/cli#8544](https://github.com/npm/cli/issues/8544)), а второй фактор аккаунта — ключ WebAuthn без TOTP, поэтому ни агент, ни CI этот шаг не сделают (без браузера npm падает с `EOTP`). Скажи владельцу выполнить и остановись:

  ```bash
  npm login --auth-type=web          # браузер → «Use security key»
  pnpm publish --filter <pkg>
  npm trust github <pkg> --file changesets.yml \
    --repo greydragon888/real-router --allow-publish
  ```

  `--allow-publish` обязателен: конфигурация trusted publisher, созданная после 2026-05-20, должна назвать хотя бы одно действие. npm-токен в обход OIDC не предлагай никогда. Пропущенный шаг ловит предрелизная проверка `.changeset/unpublished-packages.mjs` — она печатает эту же процедуру.
