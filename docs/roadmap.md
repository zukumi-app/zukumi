# Roadmap

A version comes out when all of its points are done. There are no dates.

| Version   | Brings                                                                                                                                                                                                                                                                                                                                   |
| --------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **0.1.0** | the whiteboard for your own machine, first release                                                                                                                                                                                                                                                                                       |
| **0.1.1** | speed and fixes only: moving, copying and undoing thousands of objects with much shorter pauses, and no choice lost when you click twice quickly in a workshop                                                                                                                                                                           |
| **0.1.2** | a new overview for many teams and boards, more symbols for teams and your own team logos, grouping that is easier to find, the mascot on every page except the board, polish of the interface, a section for accessibility in the settings, licences of others shown in the application                                                  |
| **0.1.3** | technical foundation: stricter rules for TypeScript and ESLint that also cover the web app; packages, container images and GitHub Actions on current versions; a measurement of whether the server still needs NestJS on top of Fastify, and the decision that follows from it; exports and large files that no longer hold up the board |
| **0.2.0** | sign-in with SSO or with e-mail and password through a separate service, e-mails, deleting accounts, guest links with a finer expiry, installation on a server, backups, a security review by a human expert, a guide for users                                                                                                          |
| **0.3.0** | AI agents on the board, only on boards where somebody allows it, off by default                                                                                                                                                                                                                                                          |
| **0.4.0** | all 24 official languages of the EU, each read by a native speaker                                                                                                                                                                                                                                                                       |
| **0.4.1** | further widely written languages of the world, including Arabic from right to left                                                                                                                                                                                                                                                       |
| **0.5.0** | requirements of EU law checked one by one, accessibility tested by people, load test, penetration test                                                                                                                                                                                                                                   |
| **0.6.0** | WebGPU as a second way to draw, as a beta. Themes, plugins and an overview for whoever runs Zukumi are being discussed                                                                                                                                                                                                                   |
| **1.0.0** | after a pilot with real people, when everything is done and safe                                                                                                                                                                                                                                                                         |

## What Zukumi will not do

- evaluate presence, effort or participation of single people
- translate what people write
- video calls, native apps

## State of the tests

The last complete run on 27 December 2026 passed except for one browser test, which checked something a few milliseconds too early. The test is corrected and has passed since. After that run, two things were changed: nobody waits any more for the browser to clear its cache when signing in and out, and a board goes on saving when the storage of the tab is full. For this, the tests it concerns were run again, not all of them.

| Tests                         | Number |
| ----------------------------- | ------ |
| units                         | 9,634  |
| server with a real PostgreSQL | 3,067  |
| leaks of hidden notes         | 313    |
| browser, Chromium and Firefox | 2,796  |
| drawing                       | 1,736  |

Tests reach between 96 and 100 % of the lines in every part. `pnpm audit` knows no vulnerability in the packages used.
