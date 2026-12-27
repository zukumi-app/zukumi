# Privacy and security

To report a vulnerability, see [SECURITY.md](../SECURITY.md).

## What Zukumi stores

| Data                                                                   | Who sees it                                        |
| ---------------------------------------------------------------------- | -------------------------------------------------- |
| Name                                                                   | members, and everybody on the same board           |
| E-mail address                                                         | the person and the administration                  |
| Boards with everything on them                                         | whoever has access                                 |
| Who wrote a note                                                       | whoever sees the board, except in anonymous rounds |
| Who changed an object last, only if somebody turns that on for a board | whoever sees the board, except guests              |
| Votes, until the voting ends                                           | the person                                         |
| Favourites and recently opened boards                                  | the person                                         |
| Sign-ins of administrators and administrative actions                  | the administration, in the audit log               |

Pointers and presence are passed on and never stored. There is no evaluation of single people, not for administrators either.

**Whoever runs the server can read everything on it,** hidden notes included.

Hiding the authors in the settings of a board only changes what is shown. The ids of the authors still reach every browser with access. Only anonymous rounds store no author.

## How long it stays

| Data                                              | Deleted after                     |
| ------------------------------------------------- | --------------------------------- |
| Boards in the trash, deleted objects and comments | 30 days                           |
| Pictures no longer used                           | 30 days                           |
| Versions without a name                           | 30 days                           |
| Expired links and their guests                    | 30 days                           |
| Notifications, recently opened boards             | 90 days                           |
| Audit log                                         | 12 months, sign-ins in it 90 days |
| Changes as they were sent                         | 7 days                            |

The administration can shorten some of these. Boards nobody opens for 24 months are announced and go to the trash 90 days later.

What was copied before into a template or another board stays there.

Accounts can only be locked. [0.2.0](roadmap.md) turns on deleting them.

## In the browser

Zukumi loads nothing from other companies and has no trackers. The browser keeps:

- a cookie for the session and one for the language
- changes, pictures and hidden notes the server has not confirmed yet
- texts and comments you have begun, in the open tab
- colour scheme, recent commands, last choices for export

Signing out removes all of this except language and colour scheme. The addresses of visited pages stay until the tab is closed.

## How it is protected

- The server checks every change while it holds the lock on the board. If it cannot determine a right, there is no access.
- Hidden texts never leave the server before the reveal.
- Pages run only scripts of the server itself. Requests from other sites are refused.
- Links for guests expire after 90 days at the latest and can be withdrawn. Only a hash of them is stored.
- Pictures are recognised by their content and encoded again in a separate process.
- The database role of the server can neither change tables nor delete history.
- Packages are pinned, at least seven days old and checked for known vulnerabilities.

## Limits

| What                   | Limit                                   |
| ---------------------- | --------------------------------------- |
| Objects on a board     | 20,000                                  |
| Text in one field      | 10,000 characters                       |
| Picture                | 15 MB, 50 megapixels                    |
| Pictures on a board    | 500 MB                                  |
| Import of a board file | 50 MB                                   |
| Guests on a board      | 100 at once                             |
| Requests               | 300 a minute for each person and server |
| Failed sign-ins        | 20 a minute for each address            |

## What has been checked

AI agents have read the code for security, in several independent reviews. They found 45 problems, six of them serious. The two serious ones of the last review let a single person who may edit make a board unusable for everybody. All but one are fixed and have tests. The one that is left: for a moment after somebody signs out, the server still accepts changes from a board that was open.

Not checked are Safari, the behaviour under a deliberate overload, and the inside of the libraries used. **No human expert has tested Zukumi yet.** That happens before it is used with real people, see the [roadmap](roadmap.md).

## If you run it for others

You are then responsible for the data. Among other things you need a privacy notice, a legal basis and an answer when somebody asks for their data. If your employees use it, talk to their representatives before the first test: Zukumi shows who is present and who wrote what.
