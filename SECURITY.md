# Security

## Report a vulnerability

Please do not open a public issue. Use [this form](https://github.com/zukumi-app/zukumi/security/advisories/new), only the maintainers can read it. Name the version or commit, the steps to reproduce it, and what an attacker gains. Test only on your own installation with fictional data. We do not promise a response time or a reward.

## Supported versions

There is no release yet. Until the first one, only the latest state of the main branch is supported. After that:

| Version        | Security updates            |
| -------------- | --------------------------- |
| Latest release | yes, until the next release |
| Older releases | no                          |

Before 1.0.0, a fix always comes as a new release.

Zukumi is not meant for a network or for real data yet. No independent expert has tested its security.

## What counts

- Reading, changing or deleting something without the right to do so, also after access has been withdrawn
- Learning contents, votes or authors that the server should withhold
- Running foreign code in the browser or on the server
- Taking over a session, or using a guest link beyond what it allows
- Personal data, contents, tokens or passwords in logs or error messages
- Making a board or the server unusable for others with little effort

## What does not

- Signing in as any demo person, and the two fixed guest links for the demo boards. The sign-in exists only with `ZUKUMI_ENV=local` or `test`, the links only with `local`.
- The local stack without TLS, which can only be reached from the same machine
- Whoever runs the server or the database can read its contents
- What is already listed in the [known issues](docs/known-issues.md)
