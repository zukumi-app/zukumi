# Contributing

Please [open an issue](https://github.com/zukumi-app/zukumi/issues) before a larger change or a new package. What you contribute is licensed under [Apache-2.0](LICENSE), like the project. We follow the [Code of Conduct](CODE_OF_CONDUCT.md).

## Set up

You need Node.js as given in `.nvmrc`, pnpm as given in `package.json`, and Docker for the server and browser tests. [AGENTS.md](AGENTS.md) shows the layout and the rules in full.

| Command                                                 | When                                                  |
| ------------------------------------------------------- | ----------------------------------------------------- |
| `pnpm install`                                          | once, and after every update                          |
| `pnpm typecheck`, `pnpm lint`, `pnpm vitest run <file>` | while you work                                        |
| `pnpm check`                                            | before every pull request                             |
| `pnpm test:server`                                      | after changes to `apps/server` or `packages/model`    |
| `pnpm test:leak`                                        | after changes to what the server sends to others      |
| `pnpm test:e2e`                                         | after changes to what people see or do                |
| `pnpm test:pace`                                        | before a release, on a machine that does nothing else |
| `pnpm generate`                                         | after changes to the values in `docs/DESIGN.md`       |

## Before your first commit

Run `pnpm hooks` once. Git then refuses commits and pushes with secrets, private addresses, unexpected files or metadata in pictures.

- You may commit with any address, but it stays public. The hooks therefore ask for your noreply address from GitHub. They also refuse commits of others that contain a private address.
- If you sign commits, use SSH with the key that is set as `user.signingKey` in this repository. The hooks refuse other signatures. If you sign all your commits with another key, turn that off here: `git config --local commit.gpgsign false`.
- If a finding is wrong, add it to `scripts/publish-exceptions.json` with a reason.
- Put words that must not become public, such as your real name, into `.private-words`, one per line. Write first and last name on lines of their own. Git ignores that file. Without it, the hooks refuse everything. If you have nothing to protect, write only `none` into it.

## Try it out

To try guests, open <http://127.0.0.1:7440/join#demo-en> in a private window. The link exists only with `ZUKUMI_ENV=local`.

To run the built server without Docker, set `DATABASE_URL`, `VALKEY_URL`, `PUBLIC_ORIGIN`, `MEDIA_DIRECTORY` and `SETTINGS_KEY_FILE`, see [Settings](docs/operation.md#settings). Then run `pnpm build`, `ZUKUMI_ENV=local pnpm --filter @zukumi/server migrate` and `pnpm start:local`. The database role has to be allowed to create tables and roles.

## Code

- Take the simplest solution that fully solves the problem.
- Packages use each other only through their public interface.
- No `any`, no `@ts-ignore`, no unused code, no swallowed errors.
- `skipLibCheck` stays on. Without it, the compiler found 7 errors for the server, 11 for the model, 131 for the scripts and tests at the top and about 200 for the web app in December 2026. All of them were in other packages or in generated files, none in our code.
- Validate every input from outside with the schemas in `packages/model`. The server decides about permissions, order and time.
- Never log names, e-mail addresses, account ids, board names, contents, tokens or request bodies.
- Every function works by dragging, by clicking and with the keyboard. Nothing on the board is animated.
- No visible or announced text stands in the code. English is the source, every key exists in all languages.

## Tests

- New behaviour comes with a test. A bug first gets the test that shows it.
- Names follow `with <condition> should <result>`, with an id in front if there is one, such as `OBJ-04 AK2`. It stands for a requirement in the notes of the maintainers. `tests/requirements.json` lists the ids that need a test.
- One act per test, no real waiting, no `.skip`. Never weaken a test to make it pass.
- Tests and demo content contain only fictional people and contents.

## Pull requests

- One pull request, one purpose. Say what changes for people and how you tested it.
- Commit messages follow [Conventional Commits](https://www.conventionalcommits.org/en/v1.0.0/) in English.
- Packages are pinned exactly and at least seven days old. `pnpm check:rules` refuses licences that are not on its list.
- Update `docs/` together with the code, and keep it short.
