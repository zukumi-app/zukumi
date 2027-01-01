# Architecture

Zukumi is a pnpm monorepo in TypeScript: a server, a web app and four packages. One image holds the server and the built web app.

```mermaid
flowchart TD
    web[apps/web<br/>Nuxt, Vue] --> engine[packages/engine<br/>drawing, tools]
    web --> design[packages/design<br/>tokens]
    web --> model[packages/model<br/>objects, rules]
    web --> plugins[packages/plugins<br/>readers of texts]
    engine --> model
    engine --> design
    model --> design
    server[apps/server<br/>NestJS] --> model
```

The arrows are the only dependencies `pnpm check` allows. Packages use each other only through their public interface.

| Part               | Does                                                                   | Never                         |
| ------------------ | ---------------------------------------------------------------------- | ----------------------------- |
| `packages/model`   | schemas of all objects, operations, permissions, protocol types        | input and output, DOM         |
| `packages/engine`  | camera, layout, drawing, tools, export, object tree for screen readers | Vue, HTTP                     |
| `packages/design`  | tokens, generated from [DESIGN.md](DESIGN.md)                          | values of its own             |
| `packages/plugins` | readers that say what the signs in a text mean                         | browser, other packages       |
| `apps/web`         | pages, panels, connection, offline queue, translations                 | work for every picture        |
| `apps/server`      | HTTP, WebSocket, permissions, storage, retention                       | visible texts, it sends codes |

A new kind of object is a module in each package plus its registration.

## How a change travels

1. The browser applies the change at once and puts it into a queue in IndexedDB.
2. The server locks the board, checks the permission, applies the change and stores it with the next number.
3. The browser gets that number and removes the change from its queue.
4. Valkey tells the other instances that there is something new. They read it from PostgreSQL and send it on.

**PostgreSQL decides the order, not an instance.** Any instance can serve any board, so none is special and none has to be found again after a failure. If Valkey is down, the instances ask the database every 400 ms.

Changes made without a connection wait in the browser. Each one names the state it was made on. If somebody has changed the same property since, the newer value stays and the person is told.

**Text** is the exception. Every text field is a small [Yjs](https://yjs.dev) document, so several people can write in it at the same time. The browser binds it to ProseMirror, which brings spell checking, dictation and input methods.

## Drawing

The engine draws the board with WebGL 2, or with WebGPU for people who have switched on this beta. If WebGPU fails, WebGL 2 takes over. The engine turns objects into one list of shapes, and screen, PNG, SVG and PDF all come from that list. Text is measured and broken into lines by the engine as well, so it looks the same everywhere.

A document is a text on a sheet. If its signs have a meaning, such as in Markdown or a program, they stay in the text. A plugin says where its headings, lists, tables, quotes and code are, or what each word of a program is, and the engine draws the text accordingly. Every word keeps its place in the text, so a search frames it and a double click goes on writing there. While somebody writes, and wherever no plugin has an answer, people see the signs.

Screen readers cannot see a canvas. Next to it, the engine keeps a tree of elements with the kind, text and state of each object. A selected document also has its headings, lists, tables, quotes and code there.

## Long work

Exports, printed sheets, board files and large clipboards are made in a worker, so the board goes on answering. Each job has a worker of its own that ends with it. If the browser cannot start one, the page does the same work itself. Only a plugin never runs on the page, because the worker is what keeps it away from the board and the network.

The content policy lets a worker load nothing. The page hands over all it needs, such as fonts and pictures, and every worker is a single file. Long lists go over in parts.

## Hidden writing

While a round is running, the server keeps hidden texts in a table of their own. Others only get a sheet without text. At the reveal, one transaction moves all texts to the board, and every browser shows them at the same moment. In anonymous rounds the server never stores who wrote a note.

A leak test reads everything the server sends during a round and fails if a hidden text is in it.

## Deleting

The server's database role cannot change the structure of the database or the history of a board. Only the `keeper`, a separate process, deletes for good. It runs once a day.

## Why it is built this way

| Decision                                      | Reason                                                   | Price                                                              |
| --------------------------------------------- | -------------------------------------------------------- | ------------------------------------------------------------------ |
| An engine of its own                          | full control over text, speed and hidden notes           | much more code than a ready-made canvas                            |
| The server decides                            | permissions and hidden notes cannot be left to a browser | every change needs a round trip before it is final                 |
| PostgreSQL orders, Valkey only notifies       | losing Valkey loses nothing                              | one lock per board limits how fast a single board can take changes |
| Two instances even locally                    | the difficult case is always the tested one              | more memory on your machine                                        |
| The web app is built without server rendering | one process, one origin                                  | the first page needs JavaScript                                    |
