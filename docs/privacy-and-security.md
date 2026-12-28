# Privacy and security

To report a vulnerability, see [SECURITY.md](../SECURITY.md).

## What Zukumi stores

| Data                                                                                                          | Who sees it                                                                                       |
| ------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| Name                                                                                                          | members, and everybody on the same board                                                          |
| Name of a guest                                                                                               | everybody on the board                                                                            |
| E-mail address                                                                                                | the person and the administration                                                                 |
| Boards with everything on them                                                                                | whoever has access; the administration can open boards of teams for one hour if it gives a reason |
| Who wrote a note                                                                                              | whoever sees the board, except after rounds without names                                         |
| Who created an object and who changed it last, with date and time, only if somebody turns that on for a board | whoever sees the board, except guests                                                             |
| Who renames, shares, moves or deletes a board, saves versions or starts a round or a vote, with time          | whoever sees the board, except guests; sharing and moving only with full access                   |
| Settings, permissions, last view of a board                                                                   | the person; permissions also the administration and whoever has full access to the board          |
| Settings under “Accessibility”, encrypted in the database                                                     | the person                                                                                        |
| Votes, until the voting ends                                                                                  | the person                                                                                        |
| Favourites and recently opened boards                                                                         | the person                                                                                        |
| Sign-ins of the administration, failed sign-ins and administrative actions                                    | the administration, in the audit log                                                              |

Pointers and presence are passed on and never stored. There is no evaluation of single people, not for administrators either.

**Whoever runs the server can read everything on it,** hidden notes included.

Hiding the authors in the settings of a board only changes what is shown. The ids of the authors still reach every browser with access. Rounds with “Never store names” never store an author. Rounds with “Do not show names” delete the authors at the reveal.

## How long it stays

| Data                                               | Deleted after                     |
| -------------------------------------------------- | --------------------------------- |
| Boards in the trash, deleted objects and comments  | 30 days                           |
| Pictures no longer used                            | 30 days                           |
| Versions without a name                            | 30 days                           |
| Expired links and their guests                     | 30 days                           |
| Notifications, recently opened boards              | 90 days                           |
| Audit log                                          | 12 months, sign-ins in it 90 days |
| Changes as they were sent                          | 7 days                            |
| Requests for access                                | 14 days                           |
| Who renamed, shared or moved a board, and the like | the board is deleted for good     |

The administration can shorten some of these. Boards nobody opens for 24 months are announced and go to the trash 90 days later.

What was copied before into a template or another board stays there.

Accounts can only be locked. [0.2.0](roadmap.md) turns on deleting them.

## In the browser

Zukumi loads nothing from other companies and has no trackers. The browser keeps:

- a cookie for the session and one for the language
- changes, pictures and hidden notes the server has not confirmed yet
- texts and comments you have begun, in the open tab
- your last steps for “Undo”, in the open tab
- colour scheme, recent commands, last choices for export, which hints you have seen

Signing out removes all of this except language and colour scheme. Pictures you have looked at are only in the memory of the open tab, and the browser is told not to store them. The tab gives them up when you sign out, lose access or a picture is hidden from you. If you used 0.1.0 on a shared computer, clear the cache of the browser once, because that version still stored pictures there. The addresses of visited pages stay until the tab is closed.

## How it is protected

- The server checks every change while it holds the lock on the board. If it cannot determine a right, there is no access.
- Hidden texts never leave the server before the reveal.
- Pages run only scripts of the server itself. Requests from other sites are refused.
- Links for guests expire after 90 days at the latest and can be withdrawn. Only a hash of them is stored.
- Pictures are recognised by their content and encoded again in a separate process.
- Settings that can hint at somebody's health are encrypted. The key is not in the database, so a copy of it does not reveal them. A choice for “Motion” made with 0.1.1 or earlier is encrypted with the next change of any setting.
- The database role of the server can neither change tables nor delete history.
- The npm packages are pinned, at least seven days old and checked for known vulnerabilities.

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

AI agents have read the code for security, in several independent reviews. They found 46 problems, six of them serious. The two serious ones of the last review let a single person who may edit make a board unusable for everybody. All but two are fixed:

- For a moment after somebody signs out, the server still accepts changes from a board that was open.
- Nothing stops you from opening the port of the local stack to a network, where signing in needs no password. There is only a warning.

On 27 December 2026, another AI agent read most of what had changed since 25 December. It found nine more problems that are not counted above. With three of them, own work could get lost in rare cases. Two left something out of copies or left an empty picture in them. One sent a request for access to the wrong people, and one called a saved note refused. The other two were gaps in tests. None of them gave anybody access to a board or to hidden notes. All are fixed, except for a few rare cases in the [known issues](known-issues.md). This agent did not search for ways around the permissions. In a second pass, the same agent looked up where the server checks permissions: for all 152 routes, for opening the live connection and for the eight messages a browser can send over it. It found the check in the code in 122 of these 161 places. The agent that had done the last review then read most of the others and found no gap. The second pass did not search for ways around the permissions either.

On 27 December 2026, an AI agent compared the versions of Node.js, PostgreSQL, Valkey and HAProxy in the containers with the security notices of their makers, by hand and without a scanner. HAProxy 3.4.11 fixes four known vulnerabilities that the version used here still has. Some system packages in the images have known vulnerabilities as well. From reading the configuration, we found no way to reach any of them from outside, but nobody has tried.

Not checked are Safari, the behaviour under a deliberate overload and the inside of the libraries used. In the containers, gosu, the packages of the build image and the images for amd64 are not checked either. **No human has reviewed the code, and no human expert has tested Zukumi yet.** That happens before it is used with real people, see the [roadmap](roadmap.md).

## If you run it for others

You are then responsible for the data. Among other things you need a privacy notice, a legal basis and an answer when somebody asks for their data. If your employees use it, talk to their representatives before the first test: Zukumi shows who is present and who wrote what.
