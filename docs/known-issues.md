# Known issues

As of 1 January 2027. What is planned is in the [roadmap](roadmap.md). Found something else? Please [open an issue](https://github.com/zukumi-app/zukumi/issues).

## Not tested yet

- Safari. The automatic tests run in Chromium and Firefox on macOS.
- Screen readers, tablets, phones and pens. Automatic tests only imitate them.
- No native speaker has read the texts yet, in any of the eleven languages. AI agents wrote and translated them. Beside the choice of the language, Zukumi says so too. If something sounds wrong, please [open an issue](https://github.com/zukumi-app/zukumi/issues).
- WebGPU, which is a beta, on other computers than a Mac with Apple chip and in other browsers than Chromium. On a Mac with an M1 Max it drew boards with 10,000 objects faster than WebGL 2. With 5,000 objects, moving around was faster, but changing objects was slower, and clearly so with a slowed-down processor.

## Worth knowing

| Issue                                                                                                                                                                                                                                                                                                                         | What helps                                              |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------- |
| Moving everything on a board with 5,000 objects takes up to 0.25 s until the board reacts on a fast laptop (Apple M1 Max), in Firefox up to 0.55 s. Undoing it takes up to 0.2 s, in Firefox 0.3 s. In Firefox, both are slower in this version than in 0.2.0. Larger boards and slower machines take longer. Nothing is lost | move fewer objects at once                              |
| In a plain field, such as a title or a search, undo does not take back what you have typed while it was still loading. Texts on the board are not affected                                                                                                                                                                    | delete it by hand                                       |
| On a personal board, a report about its only facilitator reaches only that person                                                                                                                                                                                                                                             | the dialog says who gets the report before you send it  |
| When objects are hidden, others cannot see them, but the raw data allow a guess at how many there are                                                                                                                                                                                                                         | –                                                       |
| Running the browser tests on a Mac has twice crashed its window server, which closes all programs                                                                                                                                                                                                                             | run them in Chromium and Firefox only, with few at once |

## Small things

- Example boards are only there in English and German.
- The overview lists boards you have not opened yet after all others. If you can see more than 100 boards, a copy you have just made or a board somebody has just shared with you is therefore further back in the list until you open it once. The search finds it at once.
- Names are in the same order for everybody. Chinese ones do not follow their pronunciation.
- If you close the page before the header says “Saved” after you have inserted a board file, the rest is only saved once you open the board again in the same browser. Until then, others do not see it.
- After a reload, undo keeps only the newest steps if there were very many changes or the storage of the tab is full. All changes are still saved.
- After you restore a version, undo only takes it back as long as nothing on the board has changed since, not even by yourself. The version from before stays in the list.
- If people keep changing a large board, restoring a version can be refused again and again. Nothing is lost by that. Ask them to pause for a moment.
- While many very large pictures are in view at once, they can take more memory on the graphics card than planned.
- A document in Markdown with very large tables, for example of 10 columns and more than 100 rows, shows its signs instead.
- If two people join the same lines of a text at the same moment, the text behind them can be there twice. This only concerns the few texts whose lines are stored separately. Delete one of them.
- If two people delete the same text at the same moment and both undo it, the text is there twice.
- If a board moves to somebody's personal area and back to the team, it forgets what members may do there. The dialog shows a suggestion you can change.
- You cannot give a single member of a team less access to a board than the team has as long as the member is not listed in “Share”. Give the person full access first, then lower it. If the whole team has full access, lower that first.
- The settings of a project list only members of the team. Somebody who was shut out of the project and has left the team since is missing there. Add the person to the team again to change that.
- After many small moves together with everything around it, a connector with right angles can take another way of the same length once you reload the board. Nothing is lost. Attach its ends or lead it through a point if it matters.
- Dragging several hundred cards at once over a kanban column that already holds hundreds slows the board down.
- We have measured the overview with 1,500 boards, nearly all of them empty. With more boards, or with a picture for each, it is not tested yet.
- With 100 open requests for access in a team of 500 people without an active owner or administrator, the notifications of the administration of the organisation take more than half a second to load.
- Making room next to a growing frame draws the whole board again with each movement.
- Arrow keys lead from one topic of a mind map to the next, but on the first topic they move the whole map. Tab and Space reach the others, in reading order with everything else on the board.
- You cannot go through the objects of an earlier version with the keyboard. If you may copy the board, make a new board from the version and open that.
- If two people delete the last two rows or columns of a table at the same moment, an empty table stays that the bar cannot fill again. Undo the deletion, or delete the table and add a new one.
- Very long Arabic words are sometimes broken one or two letters early.
- On a board in Arabic, tables and Kanban boards begin on the right, but swimlanes that stand side by side still begin on the left. What lies in them keeps its place.
- Tables and Kanban boards turn around when the language of a board changes to or from Arabic, and those on boards in Arabic did so with 0.3.0. Notes, stickers and drawings on top of them stay where they are, so they can end up over another column. Move them by hand.
- A table pasted from Excel or LibreOffice keeps the order of its data: the first column that arrives becomes the first column. On a board in Arabic, that one stands on the right, whichever way the sheet ran.
- If you export only a part of a board as an SVG or a PDF, the file leaves out texts, links and parts of pictures outside of it. What it still contains although you do not see it: the rest of a shape or a drawing by hand at the edge, a little more of a turned picture, and the whole of a line that mixes directions of writing. A CSV of an area contains the whole text of every object that reaches into it.
- A paused vote closes by itself 15 days after it began.
- The sticker panel stays open after you add one and covers part of the board. A click on the board or Escape closes it.
- For a moment after you sign out, the server still accepts changes from a board that was open.
- After signing out, the addresses of visited pages stay in the tab until you close it.
- After a session has run out, unsaved changes stay in this browser. To save them, sign in again and open the board. If Zukumi no longer saves them by itself, for example after 7 days, it asks you there what to do. To remove them, sign in again, sign out and choose “Discard and sign out”. If somebody else signs in, those older than 30 days are removed.
- Some sign-in services, such as Keycloak, leave out the list of groups for people without any. Whoever loses the last group there stays signed in until the session ends, 12 hours at most. It works within the hour if everybody is in [one more group](operation.md#recipes-for-sign-in-services). To act at once, lock the account in Zukumi.
- Pictures that 0.1.0 has stored in the cache of the browser stay there until the browser removes them. On a shared computer, clear the cache once.
- If the server has lost the file of a picture that is on the board several times, a copy of it can go missing when the board is open in two tabs. Duplicate the picture again.
- With two servers, “Done” in a round may only show in your other tab after that tab has connected again or got a new note.
- Changes from a round without names can arrive late, and for up to 24 hours after the reveal they are saved without a name. This applies to every object they concern, not only to notes: Zukumi then does not say who has created or last changed it. Something added this way stays without a name, also when somebody changes it later. This is on purpose, because a name on a shape could tell who wrote the note beside it. Contents and permissions are not affected.
- If a server ends unexpectedly right after the first change following a pause, the automatic version from before that change can be missing. The change itself is saved.
- The first results of a search over all boards take up to 0.45 s, longer than the 0.2 s we aim for.
- Each new search reads the names of all your teams and projects, so it takes longer if you have very many.
- Uploads on several boards at the same moment can exceed the storage limit of the organisation a little, copies of boards by up to 500 MB.
- If you save who leads the workshops of a board while one of these people is blocked, they are no longer among them. Choose them again once they are unblocked.
- Permissions do not compare the organisation of a person and a board. This matters only with several organisations, which Zukumi does not support.
- The visual tests of the sheet with all kinds of objects are unreliable on a busy machine, and no script runs them yet.
- WebGPU can fail to start. In our tests this happened once, at the very first start, and the cause is not proven. The board goes on with WebGL 2, and the setting says so. Reload the page to try again.
- After you sign out, WebGPU is off again on this device.
- Screenshots from a test browser without a graphics card can lack a strip of the board. The cause is a bug in Chromium.
