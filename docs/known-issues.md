# Known issues

As of 27 December 2026. What is planned is in the [roadmap](roadmap.md). Found something else? Please [open an issue](https://github.com/zukumi-app/zukumi/issues).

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
| On a personal board, a report about its only facilitator reaches only that person                                                                                                                 | the dialog says who gets the report before you send it  |
| When objects are hidden, others cannot see them, but the raw data allow a guess at how many there are                                                                                             | –                                                       |
| Running the browser tests on a Mac has twice crashed its window server, which closes all programs                                                                                                 | run them in Chromium and Firefox only, with few at once |

## Small things

- After you insert a board file, wait until its objects appear and the header says “Saved” again. If you leave the board before that, they are lost without a message. We are working on it for 0.1.1.
- If the storage of a browser tab is full, for example after moving thousands of objects several times, undo no longer works after a reload. All changes are still saved.
- Keep typing while a comment is being sent, and the part already sent stays in the field.
- If two people delete the same text at the same moment and both undo it, the text is there twice.
- If a board moves to somebody's personal area and back to the team, it forgets what members may do there. The dialog shows a suggestion you can change.
- Dragging several hundred cards at once over a kanban column that already holds hundreds slows the board down.
- The overview is made for up to 200 boards. With 1,105 boards, it did not react for about six seconds while it loaded.
- With 100 open requests for access in a team of 500 people without an active owner or administrator, the notifications of the administration of the organisation take more than half a second to load.
- Making room next to a growing frame draws the whole board again with each movement.
- Arrow keys lead from one topic of a mind map to the next, but on the first topic they move the whole map. Tab and Space reach the others, in reading order with everything else on the board.
- Very long Arabic words are sometimes broken one or two letters early.
- With a text at the very bottom left, beside the toolbar, the formatting bar appears at the top of the board instead of next to the text. It still works.
- The sticker panel stays open after you add one and covers part of the board. Escape closes it.
- For a moment after you sign out, the server still accepts changes from a board that was open.
- With a window 1024 px wide and German, the bar of the facilitator takes three lines instead of two during an Incognito round with a timer. Everything stays within reach.
- After signing out, the addresses of visited pages stay in the tab until you close it.
- If the server has lost the file of a picture that is on the board several times, a copy of it can go missing when the board is open in two tabs or closed just as the copies come back. Duplicate the picture again.
- If you look at or restore a version with a picture that has been hidden since, others see an empty picture until it is shown again. In a template saved from that board, it stays empty.
- Uploads on several boards at the same moment can exceed the storage limit of the organisation a little, copies of boards by up to 500 MB.
- If a board is deleted within 14 days after you asked for access, the request disappears from your own data export.
- Permissions do not compare the organisation of a person and a board. This matters only with several organisations, which Zukumi does not support.
- The visual tests of the sheet with all kinds of objects are unreliable on a busy machine, and no script runs them yet.
- Screenshots from a test browser without a graphics card can lack a strip of the board. The cause is a bug in Chromium.
