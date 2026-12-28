# Known issues

As of 28 December 2026. What is planned is in the [roadmap](roadmap.md). Found something else? Please [open an issue](https://github.com/zukumi-app/zukumi/issues).

## Not tested yet

- Safari. The automatic tests run in Chromium and Firefox on macOS.
- Screen readers, tablets, phones and pens. Automatic tests only imitate them.
- Texts have not been read by native speakers.

## Worth knowing

| Issue                                                                                                                                                                                             | What helps                                              |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------- |
| Accounts can be locked but not deleted                                                                                                                                                            | comes with 0.2.0                                        |
| A single damaged object keeps a whole board from opening. We know of no way left to create one                                                                                                    | comes with 0.2.0                                        |
| Moving everything on a board with 10,000 objects stops the application for about 0.25 s on a fast laptop (Apple M1 Max), undoing it for about 0.4 s. Slower machines take longer. Nothing is lost | move fewer objects at once                              |
| In a plain field, such as a title or a search, undo does not take back what you have typed while it was still loading. Texts on the board are not affected                                        | delete it by hand                                       |
| On a personal board, a report about its only facilitator reaches only that person                                                                                                                 | the dialog says who gets the report before you send it  |
| When objects are hidden, others cannot see them, but the raw data allow a guess at how many there are                                                                                             | –                                                       |
| Running the browser tests on a Mac has twice crashed its window server, which closes all programs                                                                                                 | run them in Chromium and Firefox only, with few at once |

## Small things

- If you close the page before the header says “Saved” after you have inserted a board file, the rest is only saved once you open the board again in the same browser. Until then, others do not see it.
- After a reload, undo keeps only the newest steps if there were very many changes or the storage of the tab is full. All changes are still saved.
- Keep typing while a comment is being sent, and the part already sent stays in the field.
- If you restore a version of a board while somebody is typing, in rare cases what they go on typing ends up with their unsaved texts instead of on the board. Nothing is lost.
- After you restore a version, undo only takes it back as long as nothing on the board has changed since, not even by yourself. The version from before stays in the list.
- If people keep changing a large board, restoring a version can be refused again and again. Nothing is lost by that. Ask them to pause for a moment.
- Undo can still move an object that somebody else locks in the same moment.
- While many very large pictures are in view at once, they can take more memory on the graphics card than planned.
- If two people delete the same text at the same moment and both undo it, the text is there twice.
- If a board moves to somebody's personal area and back to the team, it forgets what members may do there. The dialog shows a suggestion you can change.
- A note dragged out of a frame onto another note can end up below it, and a note dragged into a frame can cover an older line there. Bring to the front what you want to see.
- Dragging several hundred cards at once over a kanban column that already holds hundreds slows the board down.
- We have measured the overview with 1,500 boards, nearly all of them empty. With more boards, or with a picture for each, it is not tested yet.
- With 100 open requests for access in a team of 500 people without an active owner or administrator, the notifications of the administration of the organisation take more than half a second to load.
- Making room next to a growing frame draws the whole board again with each movement.
- Arrow keys lead from one topic of a mind map to the next, but on the first topic they move the whole map. Tab and Space reach the others, in reading order with everything else on the board.
- Very long Arabic words are sometimes broken one or two letters early.
- The sticker panel stays open after you add one and covers part of the board. Escape closes it.
- For a moment after you sign out, the server still accepts changes from a board that was open.
- After signing out, the addresses of visited pages stay in the tab until you close it.
- Pictures that 0.1.0 has stored in the cache of the browser stay there until the browser removes them. On a shared computer, clear the cache once.
- If the server has lost the file of a picture that is on the board several times, a copy of it can go missing when the board is open in two tabs. Duplicate the picture again.
- If you restore a version with a picture that has been hidden since, the picture is missing without a message. Show what is hidden and restore the version once more to get it back.
- If you restore a version, then delete a row or column of a table in it and undo that, texts of its cells from after that version can come back.
- If you undo an old deletion and somebody else has brought the object back and deleted it again since, it comes back all the same. Delete it once more.
- With two servers, a hidden note you write in one tab may only appear in your other tab after that tab has connected again. Nothing is lost.
- If a server ends unexpectedly right after the first change following a pause, the automatic version from before that change can be missing. The change itself is saved.
- Each new search reads the names of all your teams and projects, so it takes longer if you have very many.
- Uploads on several boards at the same moment can exceed the storage limit of the organisation a little, copies of boards by up to 500 MB.
- If a board is deleted within 14 days after you asked for access, the request disappears from your own data export.
- If saving presenter notes fails and somebody else signs in in the same tab, the notes can end up with that person. Reload the page before you hand over the computer.
- If you cut an object from its menu and select another one before that is done, the other one is deleted instead. Undo brings it back.
- If you change several settings on a very slow connection and somebody else signs in in the same tab at once, a change can end up with their settings.
- What you change in the agenda while it is being saved is lost. Wait until it has closed.
- If the network changes while a board is loading again after a long break, it can show an older state until the next change. Nothing is lost.
- If the servers lose touch with each other during a vote, a second tab of the same person can show old votes, and voting there can lower the number given in the first. Vote in one tab only.
- If an account is blocked at the very moment somebody signs in with it, that session works again if the account is unblocked within twelve hours.
- If a text has grown beyond 10,000 characters because several people wrote at once, writing over a marked character only deletes it. Undo brings it back.
- If you move on from a note while the board is still loading and an input method has not finished a character, in very rare cases the text of that note is lost.
- If you reload a board twice in quick succession right after writing in it while it was loading, the text can be there twice.
- If you write in several notes with Tab while the board is still loading and then reload it, all of the text ends up in the first note.
- If you delete a frame or a note for good, your presenter notes and reactions for it stay in the database until the board is deleted. Nobody else sees them.
- Permissions do not compare the organisation of a person and a board. This matters only with several organisations, which Zukumi does not support.
- The visual tests of the sheet with all kinds of objects are unreliable on a busy machine, and no script runs them yet.
- Screenshots from a test browser without a graphics card can lack a strip of the board. The cause is a bug in Chromium.
