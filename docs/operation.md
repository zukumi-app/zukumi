# Operation

**Zukumi 0.1 is made for your own machine.** The only sign-in is picking a demo person, and the server refuses to start with it on any other address. Running it for others becomes possible with [0.2.0](roadmap.md).

## The local stack

`docker compose up --build --wait` starts these services:

| Service           | Task                                        | Memory limit |
| ----------------- | ------------------------------------------- | ------------ |
| `entry`           | the only open port, on `127.0.0.1`          | 256 MB       |
| `server`, twice   | the application                             | 3 GB each    |
| `postgres`        | all data except pictures                    | 2 GB         |
| `valkey`          | messages between the servers, keeps nothing | 512 MB       |
| `setup`, `settle` | prepare the database, then end              | 1 GB each    |
| `keeper`          | deletes what is due, once a day             | 1 GB         |

The limits are the most a service may take. The most we measured was 1.5 GB per `server`, with 100 people and 10,000 notes on one board.

If one of the services that keep running ends unexpectedly, Docker starts it again, up to five times. The stack also starts with a single `server` and without `valkey`. Changes of others then take a little longer to arrive. If a `server` does not start, `docker compose up` reports an error, and the clean-up by `keeper` waits until you run it again with both.

Containers have a read-only file system and no extra privileges. Only `postgres` and `valkey` may switch users, because they start as root and continue as an ordinary user. Passwords and the key for the settings are created at random on the first start and exist only in the volumes of the stack.

**Do not change the address `127.0.0.1` of the port in `docker-compose.yml`.** Signing in needs no password, so everybody who reaches the port could read and change all boards. The server cannot notice such a change.

A second stack needs its own name and port, otherwise both share their data:

```sh
ZUKUMI_PORT=7441 docker compose --project-name zukumi-two up --build --wait
```

## Update

1. Copy the data, see below.
2. Get the new version and run `docker compose up --build --wait` again.

`setup` changes the database on its own. There is no way back to an older version except with your copy.

## Copy the data

Boards are in the volume `zukumi_postgres-data`, pictures in `zukumi_media-data`. Stop the servers first, so that both belong together:

```sh
docker compose stop entry server keeper
docker compose exec -T postgres pg_dump --username=zukumi --dbname=zukumi > boards.sql
docker compose cp server:/media-data - > pictures.tar
docker compose cp server:/application-credentials/settings-key settings-key
docker compose start server keeper entry
```

Coming from 0.1.1 or earlier, there is no `settings-key` yet. Ignore the error of that line.

The files contain everything on your boards, so keep them safe. `settings-key` decrypts what people have chosen under “Accessibility”, so keep it apart from `boards.sql`. Without it, only these choices are lost. **Restoring from them has not been rehearsed yet.** For a single board, the board file in the export is the easier way.

## Settings

The server takes its settings from the environment. If one is missing or wrong, it does not start and names the setting, never its value. The local stack sets all of them.

| Setting                                          | Meaning                                                                                                                                                                                     |
| ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ZUKUMI_ENV`                                     | `local`, `test` or `production`. Without it, `production` applies, which has no sign-in yet                                                                                                 |
| `PUBLIC_ORIGIN`                                  | address people type into the browser, without a path. Pages opened under another name lead there, all other requests are refused. On your own machine `localhost` and `127.0.0.1` both work |
| `DATABASE_URL`, `VALKEY_URL`                     | addresses of PostgreSQL and Valkey                                                                                                                                                          |
| `DATABASE_PASSWORD_FILE`, `VALKEY_PASSWORD_FILE` | files with the passwords, optional                                                                                                                                                          |
| `MEDIA_DIRECTORY`                                | directory for pictures, the same for all servers                                                                                                                                            |
| `SETTINGS_KEY_FILE`                              | file with 64 random hexadecimal digits, the same for all servers. It encrypts the settings under “Accessibility”, for example `openssl rand -hex 32 > settings-key`                         |
| `AUDIT_MONTHS`                                   | months the audit log is kept, 1 to 12, default 12. Only `setup` and `settle` read it, at each start                                                                                         |
| `WEB_FILES_DIRECTORY`                            | files of earlier versions of the web app, so that open tabs keep working, optional                                                                                                          |

For Compose, `ZUKUMI_PORT` changes the port and `AUDIT_MONTHS` is passed on.

## Is it running?

| Path              | Says                                             |
| ----------------- | ------------------------------------------------ |
| `/health/live`    | the process answers                              |
| `/health/ready`   | the database answers and has the right structure |
| `/health/metrics` | measurements for Prometheus                      |

`entry` blocks these paths from outside. Logs are JSON, one line per request, without names, contents or addresses:

```sh
docker compose logs server
```
