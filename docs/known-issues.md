# Known issues

As of 29 December 2026. What is planned is in the [roadmap](roadmap.md). Found something else? Please [open an issue](https://github.com/zukumi-app/zukumi/issues).

## A board can get lost after a recovery

**Before you give people access, check the report as described in [Backups](operation.md#backups).** After you bring back a backup, a board can be deleted that was moved to a new team or project since, or handed over to a new account. This happens if the account it belonged to at the backup was deleted since. We are working on a correction.

## Text can get lost

**Write hidden notes on one device and in one tab only.** If you write in the same hidden note in two places and one of them is offline, the one that comes back can replace the text of the other without a message. The replaced text is lost. The same way, a note you have deleted in one place can come back.

This happens during the round if you have made more changes in the place that was offline. In a round with names it can also happen after the reveal, and there a late deletion removes the note too.

## Not tested yet

- Safari. The automatic tests run in Chromium and Firefox on macOS.
- Screen readers, tablets, phones and pens. Automatic tests only imitate them.
- No native speaker has read the texts yet, in any of the eleven languages. AI agents wrote and translated them. Beside the choice of the language, Zukumi says so too. If something sounds wrong, please [open an issue](https://github.com/zukumi-app/zukumi/issues).
- WebGPU, which is a beta, on other computers than a Mac with Apple chip and in other browsers than Chromium. Whether it is faster has not been measured.

## Worth knowing

| Issue                                                                                                                                                                                                                                 | What helps                                              |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------- |
| Moving everything on a board with 10,000 objects stops the application for about 0.25 s on a fast laptop (Apple M1 Max), in Firefox at times for 0.45 s, and undoing it for up to 0.3 s. Slower machines take longer. Nothing is lost | move fewer objects at once                              |
| In a plain field, such as a title or a search, undo does not take back what you have typed while it was still loading. Texts on the board are not affected                                                                            | delete it by hand                                       |
| On a personal board, a report about its only facilitator reaches only that person                                                                                                                                                     | the dialog says who gets the report before you send it  |
| When objects are hidden, others cannot see them, but the raw data allow a guess at how many there are                                                                                                                                 | –                                                       |
| Running the browser tests on a Mac has twice crashed its window server, which closes all programs                                                                                                                                     | run them in Chromium and Firefox only, with few at once |

## Small things

- Example boards are only there in English and German.
- When you go on from the note on the overview to its board on a slow line, the note can still disappear for a moment. What you type is kept.
- Names are in the same order for everybody. Chinese ones do not follow their pronunciation.
- If you close the page before the header says “Saved” after you have inserted a board file, the rest is only saved once you open the board again in the same browser. Until then, others do not see it.
- After a reload, undo keeps only the newest steps if there were very many changes or the storage of the tab is full. All changes are still saved.
- Keep typing while a comment is being sent, and the part already sent stays in the field.
- If you restore a version of a board while somebody is typing, in rare cases what they go on typing ends up with their unsaved texts instead of on the board. Nothing is lost.
- After you restore a version, undo only takes it back as long as nothing on the board has changed since, not even by yourself. The version from before stays in the list.
- If people keep changing a large board, restoring a version can be refused again and again. Nothing is lost by that. Ask them to pause for a moment.
- Undo can still move an object that somebody else locks in the same moment.
- While many very large pictures are in view at once, they can take more memory on the graphics card than planned.
- If two people join the same lines of a text at the same moment, the text behind them can be there twice. This only concerns the few texts whose lines are stored separately. Delete one of them.
- If two people delete the same text at the same moment and both undo it, the text is there twice.
- If a board moves to somebody's personal area and back to the team, it forgets what members may do there. The dialog shows a suggestion you can change.
- If you move a board to a project you have no access to yourself, a message says that it failed. The board has moved all the same. Reload the overview.
- You cannot give a single member of a team less access to a board than the team has as long as the member is not listed in “Share”. Give the person full access first, then lower it. If the whole team has full access, lower that first.
- The settings of a project list only members of the team. Somebody who was shut out of the project and has left the team since is missing there. Add the person to the team again to change that.
- Guests of the organisation cannot be added to a team. Invite them to single boards instead.
- If you give a guest full access, the message confirms it, but guests can edit at most.
- Administrators of the organisation see “New board” in teams they do not belong to, but creating one there is refused. Join the team first.
- If the connection breaks while you create a board and you then create one in another project of the same team, the first board can open instead. Check the place before you write.
- If somebody else renames a board while you have its name open in the overview, your name replaces theirs without a message.
- If some of several chosen boards could not be moved or deleted, choose them again before the next attempt. Otherwise some can be left out.
- A note dragged out of a frame onto another note can end up below it, and a note dragged into a frame can cover an older line there. Bring to the front what you want to see.
- If you move all objects right after opening a very large board, the first movement can take a little more than 0.2 s. We measured between 0.18 and 0.28 s.
- After many small moves together with everything around it, a connector with right angles can take another way of the same length once you reload the board. Nothing is lost. Attach its ends or bend it by hand if it matters.
- Dragging several hundred cards at once over a kanban column that already holds hundreds slows the board down.
- We have measured the overview with 1,500 boards, nearly all of them empty. With more boards, or with a picture for each, it is not tested yet.
- With 100 open requests for access in a team of 500 people without an active owner or administrator, the notifications of the administration of the organisation take more than half a second to load.
- Making room next to a growing frame draws the whole board again with each movement.
- Arrow keys lead from one topic of a mind map to the next, but on the first topic they move the whole map. Tab and Space reach the others, in reading order with everything else on the board.
- While you look at an earlier version, choose an area for an export or see the message that a board has closed, Tab still reaches buttons hidden behind it. Go back with Shift+Tab.
- You cannot go through the objects of an earlier version with the keyboard. If you may copy the board, make a new board from the version and open that.
- After you delete an object on the board with the Delete key, Tab leads to the next control instead of the next object. Click the board or open it as a list to go on.
- While you write in the list, F6 and the shortcut for links do nothing there. They take effect the next time you write on the board itself.
- If two people delete the last two rows or columns of a table at the same moment, an empty table stays that the bar cannot fill again. Undo the deletion, or delete the table and add a new one.
- The list leaves out empty cells of a table, so you cannot always tell which column a value belongs to. Look at the table on the board.
- The list and screen readers do not say which items of a checklist are done.
- The list does not name the person a figure stands for, nor the person something is assigned to. Both are named on the board.
- Very long Arabic words are sometimes broken one or two letters early.
- If you export only a part of a board as an SVG or a PDF, the file leaves out texts, links and parts of pictures outside of it. What it still contains although you do not see it: the rest of a shape or a drawing by hand at the edge, a little more of a turned picture, and the whole of a line that mixes directions of writing. A CSV of an area contains the whole text of every object that reaches into it.
- A paused vote closes by itself 15 days after it began.
- If you press “+” twice in quick succession, a screen reader may not say why you cannot give any more votes. The votes are counted correctly.
- The sticker panel stays open after you add one and covers part of the board. Escape closes it.
- For a moment after you sign out, the server still accepts changes from a board that was open.
- After signing out, the addresses of visited pages stay in the tab until you close it.
- Some sign-in services, such as Keycloak, leave out the list of groups for people without any. Whoever loses the last group there stays signed in until the session ends, 12 hours at most. It works within the hour if everybody is in [one more group](operation.md#recipes-for-sign-in-services). To act at once, lock the account in Zukumi.
- Pictures that 0.1.0 has stored in the cache of the browser stay there until the browser removes them. On a shared computer, clear the cache once.
- If the server has lost the file of a picture that is on the board several times, a copy of it can go missing when the board is open in two tabs. Duplicate the picture again.
- If you restore a version with a picture that has been hidden since, the picture is missing without a message. Show what is hidden and restore the version once more to get it back.
- If you open a board in the very moment the nightly clean-up moves it to the trash because nobody has used it for long, it can end up there all the same. Take it back from the trash.
- If you restore a version, then delete a row or column of a table in it and undo that, texts of its cells from after that version can come back.
- If you undo an old deletion and somebody else has brought the object back and deleted it again since, it comes back all the same. Delete it once more.
- With two servers, a hidden note you write in one tab may only appear in your other tab after that tab has connected again. Nothing is lost.
- If you write in the same hidden note in two places and the connection of one breaks off at that moment, an earlier text of yours can appear once more in a note beside it, and the reveal shows it to everybody. Delete it before the reveal.
- Changes from a round without names can arrive late, and for up to 24 hours after the reveal they are saved without a name. This applies to every object they concern, not only to notes: Zukumi then does not say who has created or last changed it, and whoever is made responsible for something this way gets no notification. Contents and permissions are not affected.
- If a server ends unexpectedly right after the first change following a pause, the automatic version from before that change can be missing. The change itself is saved.
- With two servers, an automatic version can be left out when the ten minutes since the last one end just as somebody works on. The next one follows with the next change after it. The board itself is saved.
- If you run your own PostgreSQL in a time zone with daylight saving time, a change that a browser sends again after almost seven days offline can be applied twice in the week the clocks go forward. Set the time zone of the database to UTC.
- If more than 1,000 boards become unused in the same month, the warnings to their owners spread over several nights. Nothing moves to the trash without a warning.
- The first results of a search over all boards take about 0.4 s, longer than the 0.2 s we aim for.
- Each new search reads the names of all your teams and projects, so it takes longer if you have very many.
- Uploads on several boards at the same moment can exceed the storage limit of the organisation a little, copies of boards by up to 500 MB.
- If a board is deleted within 14 days after you asked for access, the request disappears from your own data export.
- Your own data export does not name what was assigned to you only in earlier versions of a board.
- Permissions do not compare the organisation of a person and a board. This matters only with several organisations, which Zukumi does not support.
- The visual tests of the sheet with all kinds of objects are unreliable on a busy machine, and no script runs them yet.
- WebGPU can fail to start. In our tests this happened once, at the very first start, and the cause is not proven. The board goes on with WebGL 2, and the setting says so. Reload the page to try again.
- After you sign out, WebGPU is off again on this device.
- Screenshots from a test browser without a graphics card can lack a strip of the board. The cause is a bug in Chromium.
