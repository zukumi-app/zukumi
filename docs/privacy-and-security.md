# Privacy and security

To report a vulnerability, see [SECURITY.md](../SECURITY.md).

## What Zukumi stores

| Data                                                                                                          | Who sees it                                                                                                    |
| ------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| Name                                                                                                          | members, and everybody on the same board                                                                       |
| Picture from the sign-in service, unless the operator has switched that off                                   | everybody with an account who sees the name; nobody else once the person has switched it off in their settings |
| Name of a guest                                                                                               | everybody on the board                                                                                         |
| E-mail address                                                                                                | the person and the administration                                                                              |
| Boards with everything on them                                                                                | whoever has access; the administration can open boards of teams for one hour if it gives a reason              |
| Who wrote a note                                                                                              | whoever sees the board, except after rounds without names                                                      |
| Who created an object and who changed it last, with date and time, only if somebody turns that on for a board | whoever sees the board, except guests and the administration on a visit with a reason                          |
| Who renames, shares, moves or deletes a board, saves versions or starts a round or a vote, with time          | whoever sees the board, except guests; sharing and moving only with full access                                |
| Settings, permissions, last view of a board                                                                   | the person; permissions also the administration and whoever has full access to the board                       |
| Settings under “Accessibility”, encrypted in the database                                                     | the person                                                                                                     |
| Votes, until the voting ends                                                                                  | the person                                                                                                     |
| Favourites and recently opened boards                                                                         | the person                                                                                                     |
| Sign-ins of the administration, failed sign-ins and administrative actions                                    | the administration, in the audit log                                                                           |

If the operator has set up a mail server, it gets the address of whoever is invited to a board, the name of the person who invites and the link to the board, never the name of the board or anything on it.

Pointers and presence are passed on and never stored. Whoever hides their pointer from others is still seen, with their name, while they draw with the laser pointer. The administration can decide that nobody may hide their pointer. Then the pointers of all people are shown, those of guests too, and whoever had hidden theirs is told once. What somebody has chosen before is kept and applies again as soon as the administration allows it. The browser follows this decision, the server does not check it. There is no evaluation of single people, not for administrators either.

**Whoever runs the server can read everything on it,** hidden notes included.

Hiding the authors in the settings of a board only changes what is shown. The ids of the authors still reach every browser with access. Rounds with “Never store names” never store an author. Rounds with “Do not show names” delete the authors at the reveal.

After the reveal, pointers show names again. Whoever changes their own note then can be recognised by their pointer. Zukumi shows nobody who selects, writes in or moves a note without a name. On everything else a selection shows the name again, also after “Undo”.

A note written during such a round can reach the server late, for example from a computer without a connection. Up to 24 hours after the reveal it is saved without a name. Later the server refuses it, and it stays in the browser of its writer until they decide what happens to it.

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
| Who got an e-mail about which board, and when      | 24 to 48 hours                    |
| Who renamed, shared or moved a board, and the like | the board is deleted for good     |

The administration can shorten some of these. Boards nobody opens for 24 months are announced to their owners and go to the trash 90 days later. If somebody else becomes an owner meanwhile, the 90 days start again with a new notice.

What was copied before into a template or another board stays there.

The administration can delete an account. It is locked at once, and the deletion can be taken back for 24 hours. Then name, picture, address, settings, notifications and all personal boards that nobody has taken over are gone for good. Boards of teams, contributions on boards of others and links stay, without the name. Names that others have written in texts stay as well. Whoever may still sign in at the provider gets a new, empty account, also after a locked one was deleted. End their access there as well to keep them out.

## In the browser

Zukumi loads nothing from other companies and has no trackers. The browser keeps:

- a cookie for the session
- the cookie `zukumi-shown-language`, which remembers the language you last saw, for a year after your last visit. If you used Zukumi in this browser before 0.2.0, there is also `zukumi-language` from then. It lets your account keep that language, is no longer renewed and expires a year after it was last set
- changes, pictures and hidden notes the server has not confirmed yet
- texts and comments you have begun, in the open tab
- your last steps for “Undo”, in the open tab
- colour scheme
- recent commands, last choices for export and which hints you have seen, for each person apart

Signing out removes all of this except language and colour scheme. Pictures you have looked at are only in the memory of the open tab, and the browser is told not to store them. Only logos of teams may stay in its cache, and it asks the server each time before it shows one. The tab gives the pictures up when you sign out, lose access or a picture is hidden from you. If you used 0.1.0 on a shared computer, clear the cache of the browser once, because that version still stored pictures there. The addresses of visited pages stay until the tab is closed.

## How it is protected

- The server checks every change while it holds the lock on the board. If it cannot determine a right, there is no access. If you take a right away, this counts for changes at once. On a board that is already open, it takes effect after about two seconds at most, and until then new content can still arrive there.
- Before the reveal, the server sends a hidden text only to the person who wrote it, in anonymous rounds only to the browser session it was written in. Everybody else gets a sheet without text or only the number of notes, depending on the round.
- While a frame is hidden, only people who may moderate the board see what the steps of the agenda in it are about, no matter who has hidden the frame. Everybody else sees an empty step. If a moderator starts the step, its text is shown to everybody. A vote in the hidden frame cannot start.
- Pages run only scripts of the server itself. Requests from other sites are refused.
- Links for guests give their right for 90 days unless you choose another time, up to 365 days. The administration can set a lower limit. After that they allow only viewing, for as long as that limit, or end if you choose so. A link nobody uses lapses after 72 hours or the time you choose. You can change or withdraw a link at any time. Only a hash of it is stored.
- Pictures are recognised by their content and encoded again in a container of its own, without a network, passwords or data. This holds for the stack that comes with Zukumi. A server that runs without `PICTURE_SOCKET` encodes them in a process of its own, which gets no settings but can read the same files as the server and use its network.
- The picture of a person comes from the provider to the server and from there to the browser, so browsers never ask the provider for it. It is encoded again like other pictures and kept until the provider has another one or none, or the account is deleted.
- With a provider for signing in, Zukumi stores no passwords. It asks the provider every hour whether the person still belongs there, and ends the session if not, or if the answer cannot be trusted. If the provider does not answer or does not accept Zukumi, the session goes on until its usual end, 12 hours after signing in at most. A check can take rights away, but only signing in gives new ones. The secret for that is encrypted and deleted with the session.
- Settings that can hint at somebody's health are encrypted. The key is not in the database, so a copy of it alone does not reveal them. A choice for “Motion” made with 0.1.1 or earlier is encrypted with the next change of any setting.
- On a server, the database, the pictures and the key for the settings are encrypted in every backup, with a key whose other half does not have to be there. The lists beside them are not: which files belong to a backup, what a recovery has done, and which rights and accounts have changed since, with ids, times and allowed domains, but without contents. So protect the whole directory, also on the machine that fetches it.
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
