# Рабочее дерево задачи

Общий рецепт `/bugfix`, `/enhance`, `/perf-optimize` и `/test-gap`. Ветка задачи живёт в своём worktree, а основной чекаут остаётся на `master` (правило CLAUDE.md). Инфраструктурная правка worktree не заводит: она идёт прямо в `master`. Исключение — `/test-gap`: его мутанты правят `src`, поэтому он работает в worktree, отцеплённом от `master`.

## Новый worktree

1. **Ветка** — `<N>-<slug>`, всё имя не длиннее 64 символов. ⚠ **Не `gh issue develop`:** он создаёт ветку в origin, то есть пушит. Теряется лишь строка в секции Development задачи, а её заменяет `Closes #<N>` в PR. База — **`origin/master`, а не локальный `master`**: локальный может держать незапушенные коммиты других задач, и они уедут в PR.
2. **Каталог** `<wt>` — `.claude/worktrees/<ветка>` основного чекаута (он — первая строка `git worktree list`), путь абсолютный.
3. `git fetch origin` → `git worktree add -b <ветка> <wt> origin/master` → **`EnterWorktree` с `path: <wt>`**: `name:` завёл бы ветку `worktree-…` вместо `<ветка>`.
4. **Сразу после входа — `pnpm install --frozen-lockfile` в worktree**, до любой пробы, валидации и первого коммита: хуки `.husky/*` git запускает в нём, а зависимости им даёт установка. Без неё Node, не найдя пакет в `node_modules` worktree, молча берёт его из основного чекаута, а `PATH` сессии может держать его `node_modules/.bin`: голые `vitest` и `tsx` запустят чужие версии — зови их через `pnpm exec`. Store общий, так что установка — в основном линковка.
5. **`pnpm install` не собирает `dist` и не ставит отдельные воркспейсы.** `cross-router-bench` меряет npm-релиз, а не этот чекаут: A/B неопубликованной правки на нём не поставить (#2720). Собранный `dist` читают angular-сьют adapter-bench и `benchmarks/plugin-seam`; core-сьют и остальные сьюты adapter-bench читают `src`. Собирать весь граф ради бенча — та же полная сборка, что гонит pre-push; не делай.

## Возобновление: worktree уже есть

- Не пересоздавай. Сначала `pwd` и `git branch --show-current`: сессия могла восстановиться уже внутри worktree, и тогда `EnterWorktree` не нужен (повтор падает «is the current working directory»). Затем `git log origin/master..HEAD` и `git status` — что уже сделано.
- **Worktree заведён через `EnterWorktree name:`** (ветка `worktree-…`): работы в нём нет — `ExitWorktree` (`remove`) и новый worktree; работа есть — `git branch -m worktree-<…> <ветка>` и продолжай в нём.
- **Сессия стоит в чужом worktree** (другой задачи): сначала `ExitWorktree` (`keep`). В основной чекаут он возвращает, только если сессия вошла через `EnterWorktree`, а иначе ничего не делает.
- **Ветка есть, а worktree нет:** `git fetch origin` → `git worktree add <wt> <ветка>` без `-b`; ветку, которая есть только в origin, git заведёт сам. Отказ `'<ветка>' is already used by worktree at '<путь>'` называет дерево, где она стоит. Другой worktree — это возобновление выше. Основной чекаут — он стоит не на `master` вопреки правилу: сам его не переключай, покажи `git worktree list` и спроси владельца.

## Запись в основной чекаут

Папки исследований и классов и журналы кандидатов лежат в `.claude/` основного чекаута (gitignored). Из-под `EnterWorktree` запись туда отклоняется, а копия, которую предлагает отказ, пропадёт вместе с worktree. Текст держи в scratchpad и переноси сам: `ExitWorktree` (`keep`), запись, `EnterWorktree` с `path` обратно. Этот выход владелец просит заранее — не переспрашивай.

## Конец жизни

Worktree и ветку держи до мержа PR, потом — `git worktree remove <wt>`: worktree, в который вошли через `EnterWorktree path:`, харнесс сам не удаляет. Параллельная работа — отдельные сессии: одна сессия работает в одном worktree за раз.
