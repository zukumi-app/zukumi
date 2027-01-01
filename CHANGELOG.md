# Changelog

All notable changes to this project are recorded here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [0.3.0] - 2027-01-01

### Added

- The administration has a page for plugins. They come with Zukumi and are off until you switch them on, for everybody and guests too. The first ones are Markdown and Code
- With the Markdown plugin switched on, you can insert a “Document” with the plus. It shows headings, lists, tables, quotes, separating lines and code, also code within a sentence. Code between two lines of ` ``` ` stands in a box of its own, below the name of the language if you have written one, and then with its colours. The first button in its bar says how it is shown and opens a list with all ways. “Text” shows the signs as they are written instead, and “Markdown” goes back. You can switch while you write too, also on a phone, and go on where you were. A text field always stays plain text. An empty document shows the most important signs. Bold, italic, underlined, struck through and coloured words keep their look, and lists their boxes. A double click brings back the signs for writing, and a click beside it shows the result. Exports and printed sheets show what the board shows. Links and pictures stay as they are written
- With the Code plugin switched on, a “Document” can show code in letters of equal width, with colours for keywords, strings, numbers and comments. Insert it with the plus and choose “Code” in the list of its bar. Zukumi finds the language and names it, or you choose it beside: JavaScript and TypeScript, JSON, HTML, CSS, SQL, Python or Shell
- Up to 10 people can take care of a note, a card or a shape. Click several of them one after the other, or drag them onto it. A second click takes somebody off, and so does pulling their circle away. From four people on, the object shows two circles and the number of the others
- There are more ways to put somebody in charge. Select a note, a card or a shape and choose “Assign to …” in its bar, or drag a person who stands on the board onto it. They go back to their place, and the object is assigned to them. If you type a name as a label, Zukumi offers to assign the object to that person instead
- From the level “Advanced” on, you can choose any colour, and any text size from 8 to 400. The button for a colour keeps the colours you have mixed, until you take them off the list or reload the page. The plus among them opens an area to pick from, with a field for the code and, where the browser can, a pipette for the screen. Notes, texts, shapes and frames show the colour while you drag. The button for the text size has a field for the number, with the size the text really has. Mark some words while you write, and both count only for them. The words of notes, cards and topics of a mind map can have one size, too. The arrow in a circle, “Default”, takes your choice back. In a note, the largest is 72, and they still become smaller if they do not fit. Titles of frames and swimlanes have no size for single words. Everybody on the board sees what you have chosen, whatever their level is, and your own colours look the same in the light and the dark scheme
- “Text style” in the bar makes all words of the selected objects bold, italic, underlined, struck through or coloured in one go, without writing in them. It works for everything with text, also for several objects at once and for a whole table. A dashed edge shows what only counts for some of the words. Locked objects stay as they are
- Frames can have square or rounded corners, a solid, dashed, wavy, zigzag or torn edge or none at all, and an outline in a colour of your choice. You find the first two under “Corners and edge” in the bar of a selected frame, for all sides or, on the level “Expert”, for a single one, and the colour under “Outline” beside it. The button is there from the level “Advanced” on, the wavy, zigzag and torn edge on “Expert”. Existing frames look as before
- Connectors have two more switches under “Line”. “Go around objects” is for right-angled ones, and without it they take the direct way. “Jump over other lines” draws a small bow where a straight or right-angled connector crosses another one. A connector with more than 20 such crossings runs straight across all of them instead. Both are on, also for existing connectors, and you can change several connectors at once. You find the switches from the level “Advanced” on
- You can lead a connector through up to 10 places. Select it and drag one of the small points on it. A point you have set can be dragged anywhere, also along the line, and the small points beside it add further ones. A click chooses a point for the arrow keys. Drag it back onto the line, press Delete or double-click it to remove it. Straight connectors can do this too
- The text on a connector can stand across its line, too. Choose “Across the line” under “Direction” in its bar, from the level “Advanced” on. If you drag it to the other side of the line, it reads in the other direction
- Each text on a connector can have a look of its own. Click it and choose direction, size, colour or style in the bar. It stays when you change the line later, and “Same as the line” takes it back. A colour or size you choose for a whole text now also replaces that of single words, in every kind of text except the cells of a table
- On the level “Expert”, connectors, shapes and frames have more line styles: “Double” and “Dash-dot” for all three, and “Zigzag”, which frames have too, now also for connectors and shapes. Everybody sees them, whatever their level is
- Drag a note or a note pad by its left or right side to switch between square and wide. The other side stays where it is
- Cards have the same “Labels” button as notes. It suggests the labels of the board and people you can assign, and works for several cards and notes at once. The panel “Due date” of a card holds only the date
- A card offers “Today”, “Tomorrow”, “Next week” and “No date” for its due date. The calendar only shows sensible years, and a date you type is saved once it is complete, not digit by digit
- Each cell of a table can have its own text size. Choose it in the bar while you write in the cell, or for a whole row or column. If you change the size of the whole table, such cells keep theirs, and “Same text size in all cells” makes them follow the table again
- Rows and columns of a table can be made bold, italic, underlined, struck through or coloured in one go. Empty cells take on the look with the first character. A column leaves out its head
- Hold Shift while making room to switch the direction, from sideways to up and down or the other way round
- Whoever facilitates can click “Step 4 of 5” above the board to see all steps of the agenda and start any of them, also an earlier one
- “End agenda” is there at every step, not only at the last one. The board stays as it is, and the agenda begins at its first step next time. Zukumi asks first if a timer, a vote or Incognito is still running. Incognito goes on, and nothing is revealed
- Guests of the organisation can be added to a team, as guests. Other roles are no longer offered for them
- The administration can decide whether people may hide their pointer from others. As before, they may. If you switch it off, everybody’s pointer is shown on boards, also that of guests and of people who had hidden theirs. They are told once. Their choice is kept and applies again once you allow it
- Zukumi can send people an e-mail when they are invited to a board. The operator sets up the mail server, and `deploy/zukumi test-mail` tries it. Whoever switches off notifications about invitations gets no mail either
- If a reveal takes longer than a minute, the strip above the board says so and whom to tell
- From the level “Advanced” on, you can arrange the toolbar right where it is. Hold Alt, or Option on a Mac, and drag a tool to move it, pull it well away from the toolbar to take it off, or click it. Alt and a click under “Insert more” adds a tool. On a touch screen, rest a finger on a tool and then drag it. “Undo” brings back the toolbar you had, and the settings work as before
- Pictures left without a board, a template, a team or a person after a recovery are deleted by the daily clean-up

### Changed

- A locked table can still be filled in. Its place, its size and its rows and columns stay as they are, while you write in the cells and choose how their text looks
- The bars of all objects work the same way. There is one button for the colour and one with a number for the text size, also for notes and texts, and both open the same panels everywhere, right at their button, also while you write. An open panel moves along with the board. Minus and plus beside the number go to the next size without a panel, and with several sizes each goes to its own next one. From the level “Advanced” on, they are in the panel on touch screens and in narrow windows, and a small arrow among the colours unfolds a lighter and a darker tone of each. The usual size has a grey ground and the usual colour a dot. While nothing is marked, size, colour, bold, italic, underlined and struck through count for the whole text and for what you write next. With words marked, they count only for these. What only this kind of object has comes first, then colour, size and text. A panel with a single choice closes after it. While you write in a text or a shape, you can change its text size on every level
- Every level has the same tools now. “Simple” used to leave out the hand, frames, making room and the laser pointer. What differs are the options in the bars of objects: “Simple” shows the usual ones, “Advanced” adds for example your own colours and text sizes, opacity, the width and style of lines, alignment, underlined and struck through, and “Expert” shows all of them. What an object already has stays in view on every level
- Zukumi is light until you choose something else, whatever your device prefers. “Dark” and “Same as device” are still there, and what you have chosen stays. If you reset your settings before, “Same as device” counts as chosen
- The overview has one search, one list with the board opened last on top, a switch for favourites and one menu for the view. Boards are sorted by when you last opened them, no longer by name
- If you go back to the overview from a board, the list is where you left it, also far down
- To give somebody access to a board, there is now one field for a name or an e-mail address, with one choice of right and one button. So far, there were two forms
- The title of a frame or of swimlanes is a single line. Enter ends the writing, and lists are no longer offered there. Lines you paste are joined with spaces, and an older title of several lines is shown as one
- “Insert more” shows exactly what is not in the toolbar right now. A tool you take out of the toolbar is there at once, and the search finds the others too and says that they are in the toolbar. The last entry leads to the choice of the tools
- “Insert more” stays in sight in the toolbar, however narrow the window is. No other tool shows beyond it. A toolbar at the top or bottom leaves out the names of the tools when it has no room for them. On tablets with touch they stay, and also if you have chosen “Always” for them in the settings. On a phone there are no names, as before
- “Insert a list” is now called “Notes from a list”, because every line becomes a note
- Everything that opens at the toolbar closes with a click on the board or with Escape, wherever the focus is. A list with something in it stays open on a click, and after Escape the next one begins with what you have typed
- If you copy, cut or duplicate objects, the connectors between them come along, without being selected, also those within a selected frame. Connectors to anything else do not. People on the board can be copied too, but only within the same board
- If you delete an object, its connectors are deleted with it. One that is fixed to a point of the object stays with a loose end, as long as its other end is still at an object. Locked connectors stay as well. Undo brings everything back in one step
- Right-angled connectors run straight for a bit before each tip at an object, so that the tip is easier to see
- A text beside a connector stays close to its line, also one that was further away before. A level text beside a steep line stands at the height of its place on the line
- The bar of a connector stands beside the line instead of covering it, wherever there is room
- A panel at the side keeps its height when you open “Insert more”. Where there is no room for both, the panel makes way and comes back afterwards with everything you have typed
- With full access, a protected object no longer says that only others may change it. If it is locked, a button with a name unlocks it, and the Delete key says so
- The bar for the view has fewer buttons: the overview map and the list of frames are now in the menu behind the zoom level. M still opens the map
- On a touch screen, you can scroll the toolbar and the stickers from any place in them. Drag a tool or a sticker out across the direction in which they scroll
- After you have used a pen, a finger selects and moves objects again as soon as the pen has been away for half a second. While you draw or erase with a pen, fingers only move and zoom the board. Choose the tool again to use it with a finger
- The same person can stand on a board several times. Whoever you drag from the list of people comes onto the board once more. To move somebody who is there already, drag them on the board itself
- On new boards, objects can be assigned to people from the start, also if the board begins with a template. Boards you already have stay as they are, and a copy keeps the choice of its board. You can still switch “Assigning” off in the board settings
- Choosing or dragging another person onto a note, a card or a shape adds them, instead of replacing whoever was in charge
- The list of people stays open after a click, until you press Escape or click beside it
- “Assign to …” in the bar opens a small panel right at its button, which leaves the object in view and follows the board
- A person looks the same everywhere: a circle with their picture, or with their initials without one. The coloured ring says that they are here, and only the ring goes when they leave. The figures with a head and a coat are gone
- Notes, cards and shapes show the circle of the person in charge instead of the first name. Point at it, move the focus to the object or tap it to read the whole name
- Notes, cards and shapes you cut and paste on the same board keep the people who take care of them. Copies, other boards and other tabs still get them without anybody
- Who has written a note, and its labels, stand there in larger letters that can be read at 100%
- Everything in a template can be changed, moved and deleted at once, also its frames, headings and areas. Nothing is locked or protected any more. If something should stay in place, lock it yourself. Templates that are already on your boards stay as they are
- “Clear contents” takes away only what a group fills in: the texts of notes, cards and table cells, together with labels, reactions and assigned people. Free texts, texts in shapes and on connectors, and topics of a mind map stay, so that the next group finds the same headings and instructions
- In the templates “Story map” and “Now, next, later”, features and plans are notes, so that they can be cleared for the next group
- A note pad no longer limits how many notes each person takes, because the limit never counted notes made in another way. Limits set before have no effect any more. “A pad for each person here” stays
- When you start Incognito without names, Zukumi always says beforehand that pointers are visible again once it ends, and that they can show who is writing what. So far, it only said so if names are never stored
- If you write in the same hidden note in two tabs, the text that was saved first stays in the note, and the other one goes on in a new note beside it. So far, whoever wrote on in the slower tab kept the note
- Whoever draws with the laser pointer is seen by everybody while they draw, with their name, also by people who have hidden the pointers of others. Only during your own presentation do hidden pointers stay hidden altogether
- The laser pointer also works if you hide your own pointer from others. They see it only while you draw
- On boards in Arabic, tables and Kanban boards have their first column on the right. Existing ones turn around with the update, and also when you change the language of a board. Notes, stickers and drawings on top of them stay where they are, so they can end up over another column. Move them by hand
- The result sheet names 50 frames at most and says how many more are on the board
- Exports show people on the board and in charge of something only by their initials, without picture and name and without telling who was here
- The overview no longer asks the server who is on the boards when it shows them as a list, where nobody sees that
- An update on a server stops everything for a few minutes: it builds the new version first, then stops all servers, makes the backup and changes the database. If it ends early, it goes on with the version from before or says how things are. `sudo deploy/zukumi update` then does the rest, and `sudo deploy/zukumi back` returns to the version and the backup from before. If your server runs 0.2.0, follow [From 0.2.0](docs/operation.md#from-020) this one time, starting with a backup
- The guide for servers gives the second machine that fetches the backups an account of its own, which can only read them

### Fixed

- The tools for notes, texts and shapes show the colour you used last, and now they can always be made out. A colour that hardly stands out from the toolbar, such as white, gets a thin contour
- The bar of a selected connector no longer covers the text on it, whichever way the text stands
- Comments you have begun are kept more reliably, also when you switch to another thread or the connection is slow
- Closes gaps in how Zukumi protects what is hidden on a board, who does what during Incognito, what copies and exports contain, and who may change a team. We recommend this update to everybody
- The overview no longer shifts while it loads, so a click lands where you aimed
- In the window for an export, nothing moves any more while the preview arrives, so a click lands where you aimed
- If you change something in the window for an export after “Download” while the preview is still on its way, the file is saved only when you choose “Download” again
- If a frame is deleted and brought back while you choose what to export, the list of frames always matches what goes into the file
- The logo and the name beside it stand at the same place on every page
- If you type on in the search of the overview while it is still loading, your cursor stays in the field
- A hand that rests on the board no longer breaks off a pen stroke, fixes a connector to the wrong object or closes the text you are writing
- The board no longer moves on by itself when you begin a connector with a tap near the edge
- On an iPhone, the page is no longer enlarged when you start writing in the first note
- On a phone, the keyboard no longer covers the button for sending a comment
- On a phone, the number of other people on the board has a symbol of people beside it, and the menu of the board says the same number at “People on this board”
- A note dragged out of a frame onto another note lies on top of it, and one dragged into a frame no longer covers the pen strokes above it there
- After you delete an object with the Delete key, Tab leads to the next object on the board instead of the next control
- The text on a connector no longer disappears if you open it for writing and close it without a change. It was only hidden, until the next change or until you reloaded the page
- Writing in the same text on a connector together with others is more reliable
- Connectors begin at the edge of an object as you see it, also at empty or short topics of a mind map, at tables, at open stacks and while you write. At a person, they begin below the name instead of running through it
- If the server takes long to answer, the sign-in page says that it is loading. So far, it stayed almost empty
- An e-mail address also counts as verified if the sign-in service says so only at its address for user information
- Whoever becomes the owner of a board or team is told about boards nobody uses, and has 90 days before they go to the trash
- Signing out of your organisation’s account on the sign-in page now works like signing out in the menu, and asks first if something is not saved yet
- When the account changes in a browser, tabs that are still open follow more reliably
- With a row or column of a table chosen, cutting and copying take only that row or column and no longer the whole table
- Two tabs that write in the same hidden note without a connection no longer overwrite each other. Once you are back, both texts are there, the second one in a note beside the first
- Text written offline in a hidden note no longer replaces what you have saved in the same note on another device, no matter how much you have written. Both texts stay
- After the reveal of a round with names, a late change of a hidden note no longer replaces or deletes what you have saved on another device. Zukumi keeps your late text and offers it to you
- An earlier text of a hidden note no longer comes back in a note beside it when the connection breaks off while you write in two places
- With two servers, a hidden note you write in one tab appears in your other tab as well, without connecting again
- After a recovery, a formerly personal board is no longer deleted with the account of its former owner if it had been moved or handed over since the backup. If it cannot be moved again, the account stays locked and the report names both
- After a recovery, the report names every round that is held back
- After a recovery, every round that was running at the backup and has notes waits for a decision
- After a recovery, objects deleted for good since the backup are erased from earlier versions again, also if only those still had them
- The check of a backup also names pictures that were damaged on the server before they were saved. A recovery replaces damaged pictures on the server with those from the backup
- If the administration makes the time in the trash longer, boards already due for deletion stay until the new time is over
- Parts of picture files that an interruption has left behind are deleted after a day
- The alarm about overdue deletions also comes if accounts are not deleted in time or the daily clean-up does not run
- If somebody deletes a board in the trash for good, it stays that way when the administration makes the time in the trash longer at the same moment
- If old objects of one board cannot be deleted, the daily clean-up still deletes all of the others in the same night
- Accounts with more than 13,000 personal boards can be deleted
- Guests stay signed in for 30 whole days without a visit, also when the clocks change
- A board somebody has just opened no longer goes to the trash as unused
- Escape in the question whether to give somebody access closes only the question. So far, it also took away what you had changed in a comment
- With the toolbar at the left or right edge, its options open towards the board in languages from right to left as well
- If you open the shapes with the keyboard before they have loaded, the keyboard still leads there
- If you go back to the usual keys of a command, no other command keeps one of them
- If the browser cannot keep changes for later, the message about a new version no longer promises that they are kept. It says that they are lost with the update, and you can close it and copy them first
- In the demo, photos stand in the middle of the cards to sign in
- The message about a new version also says so if you have started instructions or the question of a vote and not saved them. So far, they were lost with the update
- If a server stopped while it replaced a part of Zukumi, `sudo deploy/zukumi` could wait without end at the next start. It now clears up what was left. If a part does not start within 30 minutes, it stops waiting and says where to look
- After you change a comment, Delete no longer removes the selected note behind it
- A text that has no room for more says so
- With several servers, automatic versions are made in time
- Entries of changes are kept for seven whole days also when the clocks change
- With very many unused boards, all owners are warned in the same night
- Your own data export still names your requests for access after the board was deleted
- If a restored version lacks pictures because they are hidden now, people who may see them are told
- The news that Incognito is over no longer gets lost. So far, names and pointers could stay hidden longer
- On touch screens, a tap on the point beside a shape adds the next one again, instead of taking the side of the shape
- If something is assigned to you during a round without names and only arrives after it, you are notified, without the name of whoever did it
- Open objects no longer take the room that the hidden notes of a round need on an almost full board
- If somebody restores a version while you type, what you go on typing is saved on the board instead of being kept with your unsaved texts
- Undo and changes made offline no longer move or convert an object that somebody else has locked in the same moment or meanwhile
- Undoing an old deletion leaves the object deleted if somebody else has brought it back and deleted it again since
- Undoing a new row or column keeps it if somebody else has written in it, even if you have written in the same cell. So far, their text was deleted with it
- If one person moves a column, a row or a lane while another changes its size, both changes stay
- Changing the size of something no longer applies if somebody else locks it before you let go
- A row or column that you delete and bring back without a connection shows its texts at once
- After you restore a version, deleting a row or column of a table and undoing that no longer brings back texts from after the version
- If you keep typing while a comment is being sent, only what you have added stays in the field. After a new comment, it becomes the beginning of a reply
- An earlier result sheet no longer counts as something collected, wherever it was put on the board
- If a new export is opened while an earlier one is still being prepared, an error of the earlier one is no longer shown
- The list of a board names empty cells of a table, the person a figure stands for and whom something is assigned to. It also says which items of a checklist are done, and on the board screen readers say how many
- Before a board moves, Zukumi also names everybody whose rights change, not only who gains or loses access. Whoever was only a guest of the team keeps at most the right to edit
- Handing over a team follows the same rules as changing a role in it, and only offers people who may take it over
- A link is only copied again if it still does exactly what you have chosen
- If somebody has been given access in the meantime, a late answer to their request no longer changes it
- If a change of access fails, the share dialog keeps saying why. So far, another message could take the place of the reason
- If a link still gives somebody access, the share dialog says so after a change, and so does the question before somebody leaves a team
- Blocked accounts are no longer offered when you share a board or add members to a team
- With several servers, guests who arrive at the same moment no longer exceed the limit of 100 on a board
- A link that nobody has used in time is deleted 30 days after it expired, and no longer counts as sharing a board
- Notifications about something hidden on a board come back, still unread, once it is shown again
- The list of earlier votes fills its pages evenly, also while something is hidden on the board
- In Arabic text, the left and right arrow keys move the cursor where they point
- After you delete a comment, the offer to undo stays, also if you delete something else afterwards
- If you press “+” twice in quick succession while voting, screen readers say last why you cannot give any more votes
- While you look at an earlier version, draw an area for an export or see the message that a board has closed, Tab no longer reaches buttons hidden behind it
- While you write in the list of a board, the shortcut for links asks for the address right there, and F6 leads on to the next area
- With a board open while the servers are being replaced, the page no longer asks for a file it cannot get at that moment
- If the browser loses the graphics card while a board is opening, the board opens all the same. If the card cannot be used at all, the board opens as a list instead of staying empty
- The export of your own data also names what you take care of only in an older version of a board, and where you were taken off. It says that contents hidden on a board are missing until they are shown, for everybody and whether there are any or not
- A new board opens where you have asked for it, also if the connection broke while you created one in another project just before
- Renaming a board in the overview no longer replaces a name that somebody else has given it meanwhile. A message says so, and the list shows their name
- Boards that stay chosen because they could not be moved or deleted are all part of the next attempt
- Administrators of the organisation are no longer offered to create boards in teams they do not belong to, or to move boards there. The server has always refused it
- If you give a guest full access, the message says that they can edit. In the settings of a project, full access is no longer offered for guests
- If you move a board to a project you have no access to yourself, Zukumi says that it has moved, no longer that it failed
- In the templates for swimlanes, flowcharts and organisation charts, arrows no longer lie on each other, and their labels leave the arrows in view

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

[0.3.0]: https://github.com/zukumi-app/zukumi/releases/tag/v0.3.0
[0.2.0]: https://github.com/zukumi-app/zukumi/releases/tag/v0.2.0
[0.1.3]: https://github.com/zukumi-app/zukumi/releases/tag/v0.1.3
[0.1.2]: https://github.com/zukumi-app/zukumi/releases/tag/v0.1.2
[0.1.1]: https://github.com/zukumi-app/zukumi/releases/tag/v0.1.1
[0.1.0]: https://github.com/zukumi-app/zukumi/releases/tag/v0.1.0
