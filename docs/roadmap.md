# Roadmap

What is still to come before version 1.0.0. There is no fixed order and there are no dates. What is already there is in the [changelog](../CHANGELOG.md).

- people on the board as round pictures instead of figures
- several people responsible for one note
- less to see and shorter ways, after tests with people
- e-mails
- a guide for users
- rarely used functions that a team can turn off
- first steps towards plugins
- fast on older devices too
- accessibility tested by people
- requirements of EU law checked one by one
- a load test
- a security review by a human expert with a penetration test
- a pilot with real people, after the security review

Version 1.0.0 comes out when all of these points are done and safe. Themes and an overview for whoever runs Zukumi are being discussed.

## What Zukumi will not do

- evaluate presence, effort or participation of single people
- translate what people write
- video calls, native apps

## State of the tests

These numbers are from the complete run for 0.2.0 on 29 December 2026. In it, all 13,762 unit tests and all 344 tests for leaks passed, as did 4,617 of 4,621 server tests, 3,367 of 3,372 browser tests and 1,769 of 1,850 drawing tests.

For one of the server tests that failed, the cause is a small mistake in Zukumi: the news that Incognito is over can fail to arrive, and then names and pointers stay hidden longer. 0.1.3 has it too, and the next version corrects it. It is probably also why a test for leaks gave up waiting for the same news in a later run. That test had passed in the complete run, and it passed again when it was repeated.

Three other server tests asked for a template that no longer exists. In the browser, the tests for leaving a board, for versions and for votes did not wait long enough for the page or the view. For one more in Firefox, about the space bar after a click in a bar, the cause was probably the load on the machine. It passed three times when it was repeated. So did a last one in Firefox. It had clicked beside “Share”, because the overview moved down while it loaded.

Of the 81 drawing tests that failed, 72 in Chromium and 9 in Firefox, 63 showed a real mistake: in Chromium on a Mac, characters from a font of the system stood in a slightly different place while you were writing than afterwards. It is corrected in 0.2.0. The other 18 were a mistake in the test, which measured with the wrong font.

Nine comparison pictures of the interface, which the table does not count, differed in the run because its look had changed on purpose. The new reference pictures have been checked and are in place.

After that run, a few sentences in templates, tests, reference pictures and documentation were changed. The tests this concerns were run again, not all of them. In the browser, all 45 passed in Chromium and 44 of 45 in Firefox.

The one that failed there, about voting, shows a small mistake in Zukumi. If you press “+” twice in quick succession, a screen reader may not say why you cannot give any more votes, because the message about the first vote replaces the reason. The votes are counted correctly, and the next version corrects the message.

Last of all, we changed how text is drawn, to correct the mistake with the characters. On screens without scaling, this changes nothing. After it, all 13,766 unit tests and all 1,868 drawing tests passed in a new run, and so did the checks of format, rules, types, code style and package size. The tests for the server, for leaks, in the browser, of pictures and of speed were not run again after this change.

Three things were tested on their own after the run:

- **Replacing the servers while people work.** All tests passed in Chromium. In Firefox, two tests failed because of a message in the console of the browser. An open tab tried to load the part that clears away old data while the servers were being replaced. Every step went through and nothing gets lost. 0.1.3 does the same, and the next version waits for the connection first.
- **A server that fails, and the update from 0.1.3.** All tests passed in Chromium and Firefox.
- **Speed.** Moving everything on a large board took 200 to 223 ms in Firefox until the first reaction, and we allow 200 ms. 0.1.3 was not faster. For the search over all boards, the test measured the first reaction wrongly: “Searching” appears at once, after 2 to 5 ms in a test that really types. Leaving a board in Chromium first took 445 ms until the first reaction, on a busy machine. We repeated it with a test that waits until the machine is quiet. It then took 266 ms at most, and we allow 400 ms for a single time.

| Tests                         | Number |
| ----------------------------- | ------ |
| units                         | 13,762 |
| server with a real PostgreSQL | 4,621  |
| leaks of hidden notes         | 344    |
| browser, Chromium and Firefox | 3,372  |
| drawing                       | 1,850  |

In the complete run, unit tests and browser tests reached the share of lines we ask for in every part. After the change to how text is drawn, we checked this again for the unit tests only. On 29 December 2026, `pnpm audit` knew no vulnerability in the packages used.
