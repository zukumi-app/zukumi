# Rules for agents

[CONTRIBUTING.md](CONTRIBUTING.md) applies to agents as well. This page adds what an agent has to know before it changes something.

## Stack

TypeScript (strict, ES modules) in a pnpm monorepo. NestJS with Fastify, PostgreSQL with Kysely, Valkey, Nuxt 4 with `ssr: false` and Nuxt UI, an own WebGL 2 engine, ProseMirror with one Yjs document per text field, Vitest, Playwright. Why, is in [Architecture](docs/architecture.md).

## Layout

| Path               | Owns                                                                        |
| ------------------ | --------------------------------------------------------------------------- |
| `packages/design`  | tokens generated from `docs/DESIGN.md`                                      |
| `packages/model`   | object schemas, operations, permissions, protocol types; no I/O, no DOM     |
| `packages/engine`  | camera, scene, layout, rendering, tools, export; no Vue, no HTTP            |
| `packages/plugins` | readers of texts, each in a folder of its own; no browser, no other package |
| `apps/server`      | HTTP, WebSocket, persistence, permissions                                   |
| `apps/web`         | pages, panels, connection, offline queue, translations                      |
| `tests/e2e`        | Playwright against the Compose stack                                        |

## Priorities

If two goals collide, the upper one wins.

1. The board answers at once.
2. Nothing gets lost.
3. Nobody has to learn it.
4. Hidden means hidden.
5. It feels good.

## Rules

- Code, comments, logs, commit messages and documentation are English.
- Comments are short and explain what the code cannot. No history, no names of files or variables.
- The board has no animations, with two exceptions: the view glides to where a command leads, and the trail of the laser pointer runs out. Neither moves an object, and reduced motion turns both off. The server sends codes, never sentences.
- `apps/web/i18n/locales` has one file for each language, with all texts by area. Add every text to all of them. Only the texts of a plugin lie in its own folder. Keep texts with a promise as they are in `apps/web/i18n/key-texts.md`.
- Do not add a package without asking. Do not weaken a test to make it pass.
- Never touch data, containers or volumes that do not belong to this project.
- Report what you have run and its result. Say so if you have not run a test.
