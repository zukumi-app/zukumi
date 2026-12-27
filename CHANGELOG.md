# Changelog

All notable changes to this project are recorded here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [0.1.1] - 2026-12-27

Speed and fixes.

### Changed

- Moving, copying, pasting and undoing thousands of objects holds up the board for a much shorter time
- Favourites change at once and are saved in the background
- The first page no longer waits until a language or colour scheme chosen before signing in has been saved
- “New board” is there at once, even while the overview is still loading
- Signing in and out, changing the person, joining as a guest and leaving no longer wait while the browser clears its cache. In Chromium, this could take up to nine seconds

### Fixed

- Tools chosen quickly one after the other in a workshop are all kept
- An order of turns that could not be saved stays there for a second try
- “Undo” after deleting a comment works while another comment is being sent
- Undo still works after a reload when thousands of objects were moved several times
- Joining with a link, exporting and the search for commands work when the storage of the browser is full
- A request for access also reaches owners and administrators of the organisation who have only a smaller right on the board
- In Firefox on narrow pages, nothing is missing from the bar during Incognito

### Security

- The browser no longer stores pictures of boards. The open tab keeps them in memory and gives them up when you sign out, lose access or a picture is hidden from you. Opening a board again loads them again
- Signing out also removes the small pictures of the overview from the memory of the tab
- If you used 0.1.0 on a shared computer, clear the cache of the browser once. That version stored pictures there, and they stay until the browser removes them

## [0.1.0] - 2026-12-27

The first release.

### Added

- Boards with sticky notes, text, shapes, connectors, frames, drawings, stickers, images, tables, cards, Kanban boards, swimlanes and mind maps
- Simultaneous editing across two server instances, with a queue for changes made without a connection
- Guests by link, agenda, timer, hidden writing with a shared reveal ("Incognito"), voting, speaking order, random groups, stacks, templates and presentation
- Comments, mentions, reactions, notifications and reports of content
- Teams, projects, access rights, search across all boards, board versions, trash, administration and audit log
- Export as PDF, PNG, SVG, CSV and board file
- Keyboard control, list view, command palette, own shortcuts and a toolbar that docks to any side
- Bar for connectors with line style, ends and a button that swaps both ends
- Several texts on a connector, on the line or beside it, level or along the line
- Assign notes, cards and shapes by dragging a person, from the name on the object or from the bar, also several at once
- Board settings in one dialog, with assigning people to notes switched off on new boards
- Frames and single objects that can be hidden from others until they are shown to everybody
- Laser pointer whose trail everybody sees and nobody stores
- Insert a step into a connector, with room made around it
- Add the next connected object with Ctrl or ⌘ and an arrow key
- Plus buttons that add rows and columns to tables
- Text formatting with bold, italic, underline, strikethrough, colour, lists, checklists and links
- Interface in English and German, light and dark scheme
- Local stack with Docker Compose and fictional demo content

[0.1.1]: https://github.com/zukumi-app/zukumi/releases/tag/v0.1.1
[0.1.0]: https://github.com/zukumi-app/zukumi/releases/tag/v0.1.0
