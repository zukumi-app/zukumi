# Roadmap

What is still to come before version 1.0.0. There is no fixed order and there are no dates. What is already there is in the [changelog](../CHANGELOG.md).

- less to see and shorter ways, after tests with people
- more e-mails than the invitation to a board, such as reminders
- a guide for users
- rarely used functions that a team can turn off
- more plugins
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

These numbers are from the complete run for 0.3.0 on 1 January 2027. Those for units, the server and leaks are from a later run, on the state we release.

| Tests                         | Passed | Total  |
| ----------------------------- | ------ | ------ |
| units                         | 15,781 | 15,781 |
| server with a real PostgreSQL | 5,077  | 5,077  |
| leaks of hidden notes         | 408    | 408    |
| browser, Chromium and Firefox | 3,949  | 3,963  |
| drawing, Chromium and Firefox | 1,984  | 1,984  |

What failed in the complete run has been corrected, and these tests passed when they were run again. The test of speed is apart from that and did not pass, see below.

- **Browser.** The 14 failures were 8 tests, 6 of them in both browsers. Two showed mistakes in Zukumi: the keyboard could not get into the bar of an object while its parts were loading, and the window for an export moved when the preview arrived. The other tests had not followed a change we had made on purpose, or did not wait for the connection.
- **Server.** In the complete run, one of 5,076 tests failed. Right after opening a board, the news that somebody had renamed it or changed its settings could be missing. Nothing was lost.
- **Leaks.** In the complete run, one test failed by chance: the part of an id it looked for also stood in the middle of another one. Nothing hidden had got out, and the test now looks more closely.

After the complete run, we corrected a few more mistakes. The browser tests this concerns passed in Chromium and Firefox, but we did not run all browser and drawing tests again.

Tested on their own:

- **The update from 0.2.0** on a server, going back from it, and a recovery from a backup passed.
- **Replacing the servers while people work** passed in Chromium. We did not try it in Firefox this time.
- **A server that fails** was tested on 31 December 2026, before the last changes, and passed.
- **Speed** did not pass. We allow 200 ms until the first reaction, and moving everything on a board with 5,000 objects took longer. In Chromium it was at most 178 ms in one run and 186 to 247 ms in another, in Firefox 259 to 538 ms. Undoing it took 230 to 298 ms in Firefox. Both are slower there than in 0.2.0, which took 179 to 318 ms and 176 to 218 ms on the same day.
- **Other slow moments.** In Firefox, going back to the overview once took 478 ms and leaving a board once 620 ms. The first search over all boards took up to 445 ms, those after it were mostly quick. In 0.2.0, every search took 392 to 446 ms in Firefox. The machine was not always quiet during these runs, so the numbers are not exact. Speed is what we look at first after this release.

Safari has not been tested. Unit and browser tests reached the share of lines we ask for in every part. On 31 December 2026, `pnpm audit` knew no vulnerability of high or critical severity in the packages used, but five moderate and two low ones.
