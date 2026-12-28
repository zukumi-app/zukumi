# Changelog

All notable changes to this project are recorded here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [0.1.3] - 2026-12-28

Nothing you write gets lost or doubled while a board loads, and large boards do less work.

### Changed

- On a board without assigning, a figure dragged onto a note simply stands there, and no message comes up any more
- Buttons for votes and for new rows and columns say at the button why they have no effect, instead of in a message

### Fixed

- Text written into several notes while a board loads stays in its notes if you reload meanwhile, and no longer shows twice after a second reload
- A character still being composed while the board loads is no longer lost if you leave the text
- Text pasted while a board loads stays as it was, and signs in it no longer begin a list
- Undo takes back everything if you have written and deleted in the same text at different times
- Writing over a marked character works in texts that have grown beyond their limit
- Joining lines of a very old text no longer takes away what somebody else writes there at the same moment
- An address pasted right beside a link becomes a link of its own instead of changing the first one
- Adding lines to a check list keeps the ticks
- Free text that two people write at the same time no longer breaks into new lines when you leave it
- Presenter notes, settings, reactions and changes to a board that are still waiting are no longer saved for somebody else who signs in in the same tab
- Notifications and personal settings close when you sign out in another tab, and a late answer no longer brings back their number
- The page stays where it is after you put boards in the trash, move, restore or delete them, and the keyboard goes on with the next board
- Cutting an object from its menu no longer deletes another one you select meanwhile
- What you change in the agenda or in the settings of the organisation while they are being saved stays
- An account you change while further accounts load keeps showing the change
- Comments that arrive while a board loads its comments show at once
- With two invitation links opened in one tab, you join the board that is shown
- Frames moved between two others land there, whatever their ids
- Cards and topics of mind maps show in small pictures of a board
- The end of a vote follows the clock of the server, also if the clock of your device is wrong
- “Save team” says that it waits for the logo, and “Cancel” then saves nothing
- With 400 % zoom, lists beside the board are high enough to use them with the mouse
- Dragging tools, small pictures and the list of frames do less work
- Moving the pointer, names at objects and the open map do less work on large boards
- Changes that have waited for more than seven days in a tab left open are no longer sent without asking you
- A board that is loading again no longer falls back to an older state if the network changes meanwhile
- Blocking an account at the very moment somebody signs in with it also ends that session
- Two people who answer the same request for access at the same moment no longer overrule each other. The first answer counts
- The export of your own data contains the latest changes, and a note just deleted appears only once
- The daily clean-up no longer forgets your visit to a board you open again at that moment
- A database connection that is cut without a word no longer blocks boards. It is given up after 20 seconds
- One slow board no longer keeps changes and sign-outs on other boards waiting while the servers have lost touch with each other
- A board that never finishes connecting tries another server after half a minute
- A server that is told to end takes no new requests from that moment on
- The local stack starts with only one working server or without Valkey, and starts its database, Valkey and entry again if they end unexpectedly
- Voting in a second tab that shows old votes no longer lowers the number given in the first
- A slow storage for pictures no longer keeps others on the board waiting while pictures of a template arrive
- Sending a picture to a board somebody deletes for good at that moment no longer causes an error of the server
- A board with more objects than a file may hold says so instead of saving a file that cannot be read again
- Two teams created at the same moment no longer exceed the limit of teams
- Hidden notes of a round count towards the limit of objects on the board
- Looking for a free place for a hidden or late note takes little time on every board
- Deleting an object for good also deletes the reactions to it and the notes for presenting it. If the period for deleted objects ends, they stay as long as a version of the board contains the object. What was left of objects deleted earlier goes in the daily clean-up

## [0.1.2] - 2026-12-28

A new overview, quick or interrupted work is no longer lost, and stricter code underneath.

### Added

- Overview for many teams and boards: a list of teams and projects beside the boards, a filter by name, a choice of what to show and in which order, tiles or a list, and more boards on request
- Pick up to 50 boards and move them or put them in the trash together, with a preview of who gains or loses access
- Drag a board onto a team or project
- 84 signs for teams in six groups, initials for new teams, and a logo of your own
- The mascot in nine poses on the pages around the board, next to the greeting according to the time of day
- “Group” and “Ungroup” in the bar and at the top of the menu of an object
- Settings for accessibility: larger text, stronger contrast, larger buttons and fields. The choice is encrypted in the database
- Licences of the fonts, icons and packages in Zukumi, linked from the help

### Changed

- The overview loads up to 100 boards at a time instead of all of them, and pictures only for tiles close by
- People are assigned from the menu of an object, from the name on it or by dragging a person. The bar no longer offers it
- Exports, templates, copies and moved boards are finished in the background, and a notice says how it ended
- A version copied to a new board no longer takes you there by itself. The notice offers to open the copy
- Resolved and deleted comments, notifications you have read, and roles and rights in teams change at once
- Signing in, joining, signing out, switching person, inviting somebody and starting a board from a template say what is going on
- The search says from the first character on that it is searching
- Built-in templates are there even if your own cannot be loaded
- A template on its way to the board is marked in the list
- Buttons on dark bars, messages while something loads and messages about errors look the same everywhere
- The buttons at the top of a board name their shortcut
- Packages are on current versions
- Very strict rules for TypeScript and ESLint apply to all of the code, without exceptions for older parts
- Your settings let you choose tiles or a list for the boards of the overview and of your teams, also for a few boards. Tiles are what you start with
- The bar for the view follows the size of the toolbar, and both are equally high
- The symbols at the top of a board stand closer together
- The names of the tools are chosen on the level “Expert”, to make room for the choice of tiles or a list

### Fixed

- Markers can be seen clearly on a dark board, on notes as well, and look the same in exported pictures, vector files and PDFs
- A marker line that is moved no longer turns into a black box
- 3D notes no longer turn flat while they show all of their text
- A note laid into a frame that was drawn around others stays there. Before, it looked right but was back in its old place after a reload
- Notes laid under lines of the pen or marker stay below them, and lines moved together with a note stay on it
- Rights and roles changed quickly one after the other are all saved, and say so for as long as it takes
- A copy of personal data that arrives after somebody else has signed in is no longer saved
- Two boards restored from the trash one right after the other both come back
- Undo takes back an object of somebody else that you have brought back from the trash, and returns a converted note or card to the stack or Kanban board you had put it in
- After restoring a version, changing the height of a row no longer brings back texts from later on
- A hidden note deleted right after it was written no longer appears when the round is revealed
- One damaged board or an interrupted update no longer keeps the server from starting
- A favourite, a new name or a board in the trash no longer comes back to its former state if the list was still loading
- While your own data is being prepared, changes to an account are no longer dropped
- A refused change of access takes back only itself, not what was changed in the meantime
- Leaving a board before a template is saved no longer hides whether that worked
- Messages about boards and templates do not stay for the next person after signing out, and “Try again” never acts in their name
- Changes of access to a board say that they are being saved, also after the dialog has closed
- One link that is being revoked or copied no longer blocks all the others
- “Saved” only appears once everything from a board file, the clipboard or a copy is on the board
- A version or template with a picture that has been hidden since leaves the picture out instead of showing an empty one
- A vote that could not be sent is taken back instead of staying on the board, and your votes are loaded again once the connection is back
- Every click on “+1” and “+5” counts, however fast they follow each other
- Several late notes added quickly after an Incognito round all reach the board
- Text written while an Incognito round begins is kept even if the page closes at that moment
- A brief, the question of a vote and an agenda that are not saved yet are kept when their menu or panel closes
- An agenda that somebody else has changed in the meantime can be saved without writing it again
- When an answer takes too long, the message no longer says that there is no connection
- Moving something into a frame and adding an object in the list say so if the code for it cannot be loaded
- With a text at the very bottom left, the formatting bar stands next to the text
- In German and 1024 px wide, the bar of the facilitator takes two lines during an Incognito round with a timer
- Short messages stand in places that screen readers know from the start
- An old change or a kept text on its way to the board can no longer be discarded by a second click, which lost it
- A kept text put back on the board, an old change taken over and the first characters after a reload stay in the browser until the new change is stored
- A hidden note written further in one tab is no longer lost when another tab hears that an earlier version is saved
- Notes stacked without a connection still lie on their stack when the change is taken over later
- Changes of a closed tab are taken over at the next attempt if the storage failed at first
- A board you have left no longer connects again by itself, and a late answer about an earlier connection no longer ends the present one
- The name of a board you are writing stays when somebody else renames the board
- A picture missing in an export without a connection is there once it has loaded
- Signing out no longer waits for a storage that does not answer. It says that unsaved work may be left
- Somebody signing out in another tab no longer empties the pictures of whoever is signed in here
- A board asks for its contents at once instead of waiting for the storage of the browser
- Many changes with letters beyond English no longer keep a board from connecting again
- Writing in the same hidden note in two tabs loses neither text. The slower one goes on in a new note beside it
- A note an Incognito round has overtaken stays in the browser until it is stored as a hidden one
- Deleting a hidden note too late no longer deletes what somebody else has just written in it, and it also works in the moment of the reveal
- A corrected link or a checked item in a hidden note counts as a change if it comes after the reveal
- A late note offered in two tabs is added only once
- Erasing parts of many long lines keeps all pieces, and a line moved by somebody else in the meantime does not appear twice
- A card turned into a note can be copied, and a board with one can be read from a file again
- Of a large table put in without a connection, only the parts taken over later reach the board
- Taking over an old text can be undone
- Undo and redo leave alone what others have done since: texts in a new row or column, objects put into a new frame or attached to it, words somebody has put back, and whatever somebody has locked
- Redoing a deletion no longer detaches connectors from an object that stays
- Undo connects a stack again after its notes were laid out or it was joined with another one
- Undo also takes back a restored version. If the board has changed since, nothing is restored, so nobody loses new work
- A change somebody saves while a version is being restored is no longer overruled. The version has to be restored once more
- Leaving a board while it still opens no longer keeps parts of it in memory
- Pictures out of view give their memory back, also after the zoom of the browser or the language has changed
- The pointers of others disappear after ten seconds, even if several stopped moving at different times
- Texts and pictures no longer stay blurred now and then after zooming

### Security

- Somebody who can open a board can no longer make a server stop responding by sending one message in very many pieces. The cause was a vulnerability in the library for live connections, which is updated to ws 8.23.4 ([GHSA-25qv-j4h4-x525](https://github.com/websockets/ws/security/advisories/GHSA-25qv-j4h4-x525)). In addition, Zukumi accepts fewer pieces. 0.1.0 and 0.1.1 are affected, but can only be reached from the same machine unless somebody has changed that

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

[0.1.3]: https://github.com/zukumi-app/zukumi/releases/tag/v0.1.3
[0.1.2]: https://github.com/zukumi-app/zukumi/releases/tag/v0.1.2
[0.1.1]: https://github.com/zukumi-app/zukumi/releases/tag/v0.1.1
[0.1.0]: https://github.com/zukumi-app/zukumi/releases/tag/v0.1.0
