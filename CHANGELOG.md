# Changelog

All notable changes to this project are recorded here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [0.2.0] - 2026-12-29

### Added

- Sign in with the account of your organisation, through a service for OpenID Connect. Its groups can decide who may sign in and who is an admin, and settings say how the service names groups, names and addresses. Every hour, Zukumi checks who may stay signed in
- People have the picture from their sign-in service instead of the figure, if there is one. Everybody can stay with the figure in their settings, and the operator can switch pictures off. The demo people have pictures of their own, to try it without such a service
- Accounts are deleted for good 24 hours after somebody asked for it. Until then the deletion can be cancelled
- For a link you choose how long it is valid, up to 365 days, and whether people can still view the board afterwards. You can change both later. If nobody uses a link, it lapses. Where the administration has allowed 90 days so far, that stays the limit until it raises it
- Menus and messages in nine more languages: Spanish, French, Italian, Portuguese, Russian, Arabic with pages that run from right to left, Hindi, Chinese and Japanese. AI agents have translated them, and no native speaker has read them yet. The built-in templates speak them too
- Installation on a server, with your own web server or with Caddy
- `sudo deploy/zukumi owner` makes somebody the first owner who has signed in already, for sign-in services that do not verify addresses. It only works while there is no owner
- Encrypted backups of the database, the pictures and the key for the settings. What has been deleted since stays deleted after a recovery, with the exceptions in [operation](docs/operation.md)
- An alarm when a server, a disk, a backup or the sign-in service has a problem
- A setting for the teams in the overview: beside the boards always, never, or by itself from 6 teams on
- Filter, sort and select a few boards too, with a button below them
- Before an account is deleted, Zukumi says that the person gets a new one if they may still sign in at the sign-in service
- Without a board yet, you simply write in the note on the overview. The first character creates the board, you go on writing in the same note, and the board is named after its first line until somebody renames it
- “Finish workshop” shows a sheet with the result: the notes with the most votes, the next steps, who takes care of them and until when. You can put it on the board as a frame, or copy it with its headings and lists
- 45 new templates in place of the seven former ones, in groups and with a search that also knows other names for them. Choose one to see all of it before you use it. Boards made from the former templates and your own templates stay as they are
- For each paragraph you choose whether it runs from left to right or from right to left. The choice shows where a text has Arabic or Hebrew letters
- Tables have a font size, and their texts stand at the top, in the middle or at the bottom, on the left, in the middle or on the right
- Drag a corner or a side of a table to change all of it
- Drag a corner of a text to make its letters larger or smaller. A side still changes only the width, and the height can be entered as a number too
- Click the grip of a row or column to choose it. Delete removes it, the arrow keys move it, and the bar shows what else is possible, also without dragging
- WebGPU as a beta: a second way to draw boards, for this device only. It is off at first and stands in the settings on the level Expert. If it fails, the board goes on with WebGL 2, and the setting says so. In our tests, one first start failed that way

### Changed

- Zukumi starts in English instead of the language of the browser, until you or your organisation choose another one. Whoever has used Zukumi before keeps the language of their device. Administrators: set the language of your organisation in the administration, it applies to everybody who has not chosen one
- Letters that our typeface does not have, such as Cyrillic, Chinese or Japanese ones, now appear in the font of your system instead of one with serifs. Lines of such texts can break elsewhere than before, on boards you already have too. Latin letters stay where they are
- With an input method, for example for Japanese, Enter only confirms the characters and no longer renames or sends something at the same time
- A board with a damaged object opens all the same and says how many objects are missing
- Exports, printed sheets and board files are made in the background, so the board keeps answering meanwhile
- Pictures are decoded in a container without a network
- With up to 5 teams, the overview has its full width again and shows them in a row above the boards. Without a team, “New team” stands beside the trash below the boards
- Unless you choose tiles or a list yourself, more than 50 boards show as a list and fewer as tiles
- What is on a board loads as soon as you open its page, and a large board on a slow line keeps loading as long as something arrives
- The settings show 3D notes from the level Advanced on and the mouse wheel on the level Expert. The menu beside the zoom still has both on every level
- The view glides to another place instead of jumping there, for example to a comment or a search result, unless you have chosen reduced motion. Objects never move with it
- If your session runs out and somebody else signs in at the same browser, they no longer take over your recent commands, last choices for export and the hints you have seen. Signing out still removes them
- The trail of the laser pointer runs out from its beginning to its end instead of vanishing all at once, unless you have chosen reduced motion
- What used to be 65% is now 100%, the size a new board opens with. Boards, saved views and links look as before, only the number beside them has changed
- Text in new shapes and beside new lines is larger, and titles of frames keep 16 pixels on the screen however far you zoom out
- Search, comments, the list of objects and every other panel open beside the bar for the view where it stands at the top, not below it, and use the whole height
- On a phone, only the zoom shows at the top right. Everything else for the view is in its menu
- On a phone, one button filters, sorts and selects the boards in the overview, and the list of a board opens from its menu instead of the toolbar
- Incognito ends by itself a few seconds after the reveal, and pointers and names are back as they were before. Nobody has to turn it off, and a message that goes by itself says so. Nobody sees who selects, moves or writes in a note without a name, and a note made during a round without names gets none if it reaches the server up to 24 hours late. After that it stays in your browser until you decide. Sorting the notes and starting a vote are in the menu “Workshop”
- After the update, reload every Zukumi tab that is still open. Until then, boards ask for it, and other pages may fail to load, such as the audit log
- English and German texts are clearer in many places. A “brief” is now called “Instructions”
- New tables, cards, Kanban boards, mind maps, link cards, frames, lanes, shapes and texts are larger and have larger letters, so that everything suits the notes. Existing objects keep their size and look, and what you add to an existing table, Kanban board or mind map looks like the rest of it
- There is a fourth size for texts, “Very large”
- A pad looks like a pad of sheets, with a glued edge and a folded corner that lifts when you point at it. Existing pads look the same way and stay as large as they were
- The lines of a table can be dragged without selecting it first, and its grips show as soon as the pointer is over it
- The lists of rows and columns with their numbers are gone from the bar of a table

### Fixed

- A shape added with Ctrl or ⌘ and an arrow, or with a click on a connection point, no longer disappears again. Since 0.1.0 this has happened with some sizes of ellipses, diamonds, triangles, stars and a few other shapes
- Another picture put in the place of one is no longer refused with some sizes. This has happened since 0.1.0
- A plus of a table, a Kanban board, lanes or a mind map keeps clear of other objects, and so do the points where connectors begin. A click there chooses the object instead
- With Shift held, a click on something that lies below a plus of a table, a Kanban board or a mind map chooses it too, instead of adding a row, column, card or topic
- Moving the pointer over a large table with a lot of text no longer makes the board stutter
- With a row or column of a table chosen that somebody else has just deleted, the Delete key no longer deletes the whole table. The same goes for a text on a connector. Held down, the key deletes only once
- A text that grows with what you write keeps its lines when you choose another size for its letters
- Two fingers on a trackpad zoom the board over the bars too and no longer enlarge the whole page. Where a page is already enlarged, they make it smaller again everywhere
- Presenter notes keep what you wrote last, also if saving takes long
- The first note of an empty board always opens for writing unless you have turned to something else, and what you type goes into the open text also if the browser has lost the focus
- On the way from the overview to its board, the first note stays in sight until the board can show its text
- Copying, importing, deleting and bringing back thousands of objects at once keeps connectors at their objects and notes in their frames
- Pausing a vote with an end no longer closes it if it has been open for more than a day
- Votes for a note that has left the frame of the vote can be taken back
- A connector with right angles between two shapes on one level no longer stays invisible in rare cases. Those that are on your boards already show again
- A connector with right angles keeps its way when you move it together with everything around it. Before, it sometimes took another way of the same length
- Somebody you put in charge of a note right after you have opened the board is put in charge, even if the board is still loading its later parts
- The list of people with access also names accounts that only came through a link, and administrators of the organisation who are in the team. It no longer says that only you have access while somebody else has it through a link
- Text written offline in a hidden note goes on in a new note beside it if you have written more in the same note on another device meanwhile. In two cases text can still get lost, see [known issues](docs/known-issues.md)
- Before you revoke a link, Zukumi tells apart who loses access and who keeps a smaller right, and the list shows the new rights at once
- When Zukumi says how many days ago something was, it counts by the calendar. Two nights are no longer “yesterday”

### Security

These gaps are in 0.1.3 and earlier versions too:

- When the contents of a frame are hidden, the results of closed votes about it, their questions in the history and their results in copies of the board are hidden from others too
- A frame can no longer be hidden on its own while a vote about it runs, just as its contents could not be before
- An earlier version or an export somebody has open is loaded again when something that was on the board at that moment is hidden
- An earlier version somebody has open closes when they lose access to the board
- A note written offline during a round without names no longer gets the name of its writer without a question if it arrives after the reveal. What reaches the server within 24 hours stays without a name, and after that you decide in your browser. The same goes if a round with names has begun meanwhile
- What was hidden and is shown again no longer appears a moment early to somebody who opens an earlier version, a copy of it or the deleted objects just then
- An SVG or a PDF of a part of the board leaves out texts, links and parts of pictures outside of it, and an SVG no longer contains what you have cropped from a picture. A little at the edge can still be in the file, such as the corners of a turned picture, see [known issues](docs/known-issues.md). Files from earlier versions can contain more than they show. If you have passed one on, export it again

## [0.1.3] - 2026-12-28

Nothing you write gets lost or doubled while a board loads, and large boards do less work.

### Changed

- On a board without assigning, a figure dragged onto a note simply stands there, and no message comes up any more
- Buttons for votes and for new rows and columns say at the button why they have no effect, instead of in a message

### Fixed

- Deleting a board for good refuses if somebody has brought it back and thrown it away again since you opened the trash
- Deleting objects for good refuses if they belong together with hidden ones that somebody has shown since you opened the list
- A deleted picture no longer comes back empty while its only copy is hidden. It is listed again once the copy is shown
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

[0.2.0]: https://github.com/zukumi-app/zukumi/releases/tag/v0.2.0
[0.1.3]: https://github.com/zukumi-app/zukumi/releases/tag/v0.1.3
[0.1.2]: https://github.com/zukumi-app/zukumi/releases/tag/v0.1.2
[0.1.1]: https://github.com/zukumi-app/zukumi/releases/tag/v0.1.1
[0.1.0]: https://github.com/zukumi-app/zukumi/releases/tag/v0.1.0
