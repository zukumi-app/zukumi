<h1>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/design/logo/logo-dark.svg" />
    <img alt="Zukumi" src="docs/design/logo/logo-light.svg" width="259" height="64" />
  </picture>
</h1>

A collaborative whiteboard for the browser, made for workshops and everyday teamwork. Several people write on the same board at once, in English or German.

![A Zukumi board for a repair day: sticky notes, a flow chart, a Kanban board, a mind map, a table and a floor plan, with the pointers of three other people](docs/images/board.png)

## Start

You need Git and Docker with Docker Compose.

```sh
git clone https://github.com/zukumi-app/zukumi.git
cd zukumi
docker compose up --build --wait
```

Open <http://127.0.0.1:7440> and pick a demo person. The address works only on your own machine, `ZUKUMI_PORT` changes the port. `docker compose down` stops Zukumi and keeps your boards. `docker compose down --volumes` deletes them.

## What works

- Notes, text, shapes, connectors, frames, pen, images, tables, Kanban boards and mind maps
- Live pointers, comments, reactions and following a person
- Writing without a connection: changes wait in the browser and are sent later
- Workshops with agenda, timer, voting, templates, presentation and guests who join by link
- Hidden writing: others see your note only when all notes are revealed together
- Teams, projects, access rights, versions, search and an audit log
- Export as PDF, PNG, SVG, CSV and board file
- Keyboard control and a list view of the board

Fonts, icons and scripts come from your own server.

## What is missing

**Do not run Zukumi on a network or with real data yet.**

- There is no real sign-in, you pick a fictional person.
- Accounts can be locked but not deleted.
- No independent expert has tested the security.
- Nobody has tried it by hand in Safari, with a screen reader or on a tablet.

The [known issues](docs/known-issues.md) list the rest, the [roadmap](docs/roadmap.md) says what comes next.

## Made with AI

AI agents write, test and review the code, the documentation, the pictures and the translations of Zukumi. A person decides what is built and released. No human has reviewed the code yet, see [what has been checked](docs/privacy-and-security.md#what-has-been-checked).

## Read more

[Architecture](docs/architecture.md) · [Operation](docs/operation.md) · [Privacy and security](docs/privacy-and-security.md) · [Design](docs/DESIGN.md)

## Contribute

[CONTRIBUTING.md](CONTRIBUTING.md) explains setup, tests and rules. Please report vulnerabilities [privately](SECURITY.md), never as an issue.

## Licence

[Apache-2.0](LICENSE). Fonts and packages of others are listed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). Zukumi is not connected to Miro, whose name is a trademark of its owner.

## The name

Zu is Japanese for drawing, kumi for group. We made Zukumi out of the two.
