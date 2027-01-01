# Operation

- [Install on a server](#install-on-a-server), for people who really work with it
- [The local stack](#the-local-stack), to try Zukumi on your own machine with demo people

## Install on a server

You need no experience with servers, only about an hour. **Not for real people yet:** nobody has rehearsed this guide on a new server. What else you need before others may use it is in [Privacy and security](privacy-and-security.md#if-you-run-it-for-others).

| What you need     | Details                                                                                                                                                                                                                                  |
| ----------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A server          | Debian 13, 16 GB of memory, 4 processor cores, 80 GB of disk, with its disk encrypted                                                                                                                                                    |
| An address        | such as `board.example.org`, with an `A` record that points to the server. Ports 80 and 443 are open to everybody, port 22 only to you and the second machine. Set that in the firewall of your provider, because Docker goes past `ufw` |
| A sign-in service | anything that speaks OpenID Connect. Create a client there with a secret and the [two addresses](#settings) of Zukumi. A session there has to last longer than 60 minutes without activity                                               |
| Two safe places   | a password manager for the key to your backups, and a second machine for a copy of them                                                                                                                                                  |

1. Connect with `ssh` and install Docker from its [own repository](https://docs.docker.com/engine/install/debian/#install-using-the-repository). Then run `sudo apt install --yes git unattended-upgrades`.
2. Get the newest version of Zukumi:

   ```sh
   sudo git clone https://github.com/zukumi-app/zukumi.git /opt/zukumi
   cd /opt/zukumi
   sudo git checkout "$(sudo git tag --list 'v[0-9]*' --sort=-version:refname | head -n 1)"
   ```

3. Run `sudo deploy/zukumi install`. It asks for your address, HTTPS, the sign-in service and the first owner, creates all passwords and starts everything.
4. **Put the key away.** Copy everything that `sudo cat deploy/secrets/backup-private-key.pem` shows into your password manager. Look there whether all of it has arrived, also the first and the last line. Only then run `sudo rm deploy/secrets/backup-private-key.pem`. Only this key can read your backups. If you lose it, nobody can.
5. Open your address and sign in as the first owner.
6. Set up the copy of the backups and the alarms, see below. Then `sudo deploy/zukumi status` has to say “Everything is well.”

### HTTPS

With the answer `caddy`, Zukumi starts [Caddy](https://caddyserver.com), which gets and renews the certificate by itself. If the server has a web server already, answer `own` and let it pass your address on to `http://127.0.0.1:7440`. It has to keep the name of the host, add the address of the visitor and let WebSocket connections through. For nginx:

```nginx
location / {
    proxy_pass http://127.0.0.1:7440;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
    proxy_read_timeout 1h;
    client_max_body_size 16m;
}
```

### Backups

Every hour, Zukumi encrypts the database, the pictures and the key for the settings and saves them to `/var/backups/zukumi`. Sessions and the secrets of the sign-in service for them are left out, so everybody signs in again after a recovery. All backups of two days stay, then the last one of each day, for 30 days. If the server is lost, so are they. So let a second machine fetch them, with a key that can only read this directory. On the second machine, do everything as `root`, for example after `sudo -i`. Install `rsync` there, create the key and show its public half:

```sh
apt install --yes rsync
ssh-keygen -t ed25519 -N '' -f ~/.ssh/zukumi-backups
cat ~/.ssh/zukumi-backups.pub
```

On the server, create an account for it. Put the line you have just seen in place of `PUBLIC-KEY`. The number is the one that owns the backups, so the warning about it is expected:

```sh
sudo apt install --yes python3 rsync
sudo useradd --uid 65532 --create-home --shell /bin/sh zukumi-backups
sudo install -d -m 0755 ~zukumi-backups/.ssh
echo 'restrict,command="/usr/bin/rrsync -ro /var/backups/zukumi" PUBLIC-KEY' | sudo tee ~zukumi-backups/.ssh/authorized_keys
```

If the second machine has signed in as `root` until now, remove its key from `/root/.ssh/authorized_keys` on the server. Then open the list of regular tasks on the second machine with `crontab -e` and add these lines, with your own address in place of `board.example.org`. The `/` after the colon means the directory with the backups:

```sh
30 * * * * rsync --archive --delete --backup --backup-dir=/srv/zukumi-removed/$(date +\%F) --rsh='ssh -i ~/.ssh/zukumi-backups -o IdentitiesOnly=yes' zukumi-backups@board.example.org:/ /srv/zukumi/
30 5 * * * find /srv/zukumi-removed -mindepth 1 -maxdepth 1 -mtime +4 -exec rm -r {} +
```

Run the first line once by hand, without `30 * * * *`. The first time, `ssh` asks whether you trust the server. Answer `yes`. Afterwards, `/srv/zukumi` contains the backups.

Whoever breaks into the server cannot reach that machine, and what they delete stays there for five more days. Deleted contents are gone from all copies after 35 days, as long as new backups succeed. The newest backup always stays, however old it is.

Once a month, prove that you can read a backup. Put the key into `/dev/shm/key.pem`, which is only in memory, and delete it afterwards:

```sh
sudo deploy/zukumi check-backup /dev/shm/key.pem
```

`lost` has to be empty. If it names pictures, the command ends with an error.

**To bring one back,** choose it from `sudo deploy/zukumi backups`, then:

```sh
sudo deploy/zukumi restore 2027-01-31T02-00-00Z /dev/shm/key.pem
```

What people have deleted, locked or withdrawn since then is deleted, locked and withdrawn again. Rights somebody has given or lowered since then apply again as well. You see a report and decide before anybody gets access:

| In the report      | Means                                                                     | If it is not empty or 0                                                                                                                  |
| ------------------ | ------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `failures`         | something could not be deleted or withdrawn again                         | look at each. Usually it belongs to a team created after the backup. `held_back` is a round and `owns_moved_board` an account, see below |
| `skipped`          | rights at a board or project, or for a person, that came after the backup | usually nothing. See “New accounts” and “New members of a team” below                                                                    |
| `damagedRecords`   | lines nobody can read in the list of what was deleted                     | 1 is normal after a power failure. With more, ask who has deleted something                                                              |
| `unreadableBoards` | boards that cannot be opened                                              | try an older backup                                                                                                                      |
| `lost`             | pictures that are missing or damaged                                      | go on, they stay empty                                                                                                                   |

Some things are different from before. Tell people about them:

- **Hidden things.** What somebody has hidden on a board since the backup is visible again. What was hidden at the backup, and somebody has shown and deleted for good since, is hidden again. Whoever hides things on that board has to delete it once more.
- **Rounds held back.** If a round was running at the backup and has notes, Zukumi does not reveal it. Its notes are as they were at the backup, and somebody may have changed or deleted them since. In a round without names, nobody can change or take back their notes from before the recovery. Such a round appears under `failures` with the reason `held_back`, its `id` and the `board_id`. Until you decide, its notes stay hidden and no other round and no vote can start on that board, and nobody can save versions or copy it. How to decide is below.
- **Pictures of people.** The settings of people are as they were at the backup, so the picture of somebody who has switched it off since is shown again. Ask everybody to check “Show my picture” in their settings. A picture removed at the sign-in service goes when the person signs in again.
- **Pointers of people.** For the same reason, the pointer of somebody who has hidden it since is shown again. Ask everybody to check “Show my pointer to others” in their settings.
- **Deleted accounts.** An account deleted for good since then is locked at once, and deleted again as soon as Zukumi runs. Until then, others can still open the boards it has shared with them. A few minutes later, look at `sudo deploy/zukumi logs keeper`. “account deletion refused” means that the backup knows no other owner of a team or of the organisation. Make somebody else an owner, then the account goes by itself.
- **New accounts.** Accounts created since then start anew, also locked ones, so lock those at the sign-in service. Lock them out of single boards again as well.
- **New members of a team.** Whoever was added to a team since then is missing there. If they were added as a guest, look at what they may do on its boards before you add them again. The same goes for whoever left a team and was added again in the five minutes before the backup.
- **People who came through a link.** Whoever accepted a link since the backup has to accept it again. A link created since then, also one that replaced another, no longer works. Create a new one and send it to them.
- **Boards moved to a new team, project or person.** If the team, the project or the account of the person was created since then, the board is where it was at the backup, with the people who had access there. It appears under `failures`. What was changed since then about its default right or its export, or that it was put in the trash, may be missing as well. Look at that board right after the start. If it was a personal board and the account of its former owner has been deleted since, that account appears as well, with the reason `owns_moved_board`, its `id` and the `board_id`. It stays locked, but Zukumi does not delete it, because the board would go with it. Give the board to one of the people it is shared with, in the administration of the organisation, and then delete the account there once more. If it is shared with nobody, nobody can take it over. Then leave the account locked, or answer no and take a backup from after the move. If the board was given to a new account that has been deleted since, the board was deleted with it and is back now. Delete it once more.
- **Records of changes.** If a board has stopped recording who changes what since the backup, it records again, and what was recorded before is back. Switch it off once more.
- **The owner.** If the only owner has an account created since then, there is no owner after the recovery, and the address in `FIRST_OWNER_EMAIL` becomes one again. Check that setting before anybody gets access.
- **Workshops open for editing.** “Let everyone edit during this workshop” is off on every board. Whoever moderates can turn it on again.

For a round held back, ask whoever moderated it whether a note was changed or deleted after the backup, also after the reveal. If so, or if nobody knows, discard its notes. That cannot be undone. It also discards what people have written in this round since the recovery, so decide before you tell them to go on. Once Zukumi runs again, put the `id` from the report in both places:

```sh
sudo docker exec zukumi-postgres-1 psql --username=zukumi --dbname=zukumi --command="update hidden_note set content = null, version = version + 1 where round_id = 'ID' and content is not null; update round set claimed_until = null, attempts = 0, remaining_ms = null, ends_at = now() where id = 'ID' and shown_at is null"
```

The round ends a few seconds later without notes. Only if you are sure that none was changed or deleted, reveal all of them to everybody on the board instead:

```sh
sudo docker exec zukumi-postgres-1 psql --username=zukumi --dbname=zukumi --command="update round set claimed_until = null, attempts = 0, remaining_ms = null, ends_at = now() where id = 'ID' and shown_at is null"
```

The database from before stays, without its sessions. It also contains what people have deleted since, so delete it as soon as you are sure, with the command the script prints. If you needed several attempts, there may be several.

The pictures of boards and templates created since the backup, and those teams and people have been given since, stay on the server as well. Nobody can open these pictures in Zukumi, but later backups contain them until they are deleted. Zukumi does so by itself, with its next daily clean-up after you have deleted the database from before. Until then it keeps them, in case you go back to that database. It recognises such a database by its name, so if you rename one that you want to keep, let the name start with `zukumi_before_`.

If a recovery ends early, for example because the connection to the server has broken off, Zukumi stands still. `sudo deploy/zukumi start` lets people go on, with the boards from before or, if the script had already said that the backup is in use, with those from the backup. You can also bring the backup back once more.

If you decide against a backup in the end, people go on with the database from before. What was read from the backup stays on the server: the database `zukumi_recovered` until the next recovery, and the pictures of boards and templates deleted since, and of teams and people whose picture was deleted or replaced since. Zukumi deletes these pictures by itself within two days, or once no database from an earlier recovery is left.

To delete the database at once:

```sh
sudo docker exec zukumi-postgres-1 psql --username=zukumi --dbname=postgres --command='drop database if exists zukumi_recovered'
```

On a new server, get Zukumi as above, but before you install it, let it go on with your old key, or later backups cannot be read as a whole. With the old private key in `/dev/shm/key.pem`, run in `/opt/zukumi`:

```sh
sudo install -d -m 0700 -o 65532 -g 65532 deploy/secrets
sudo openssl pkey -in /dev/shm/key.pem -pubout | sudo tee deploy/secrets/backup-public-key.pem >/dev/null
sudo chown 65532:65532 deploy/secrets/backup-public-key.pem
sudo head -n 1 deploy/secrets/backup-public-key.pem
```

The last command has to print `-----BEGIN PUBLIC KEY-----`. Do not go on before it does.

Then install it and stop it again with `sudo deploy/zukumi stop`. While it runs, it makes backups of its own and can delete pictures you have just copied. Copy the backups to `/var/backups/zukumi`, run `sudo chown -R 65532:65532 /var/backups/zukumi` and bring one back with the old key. This also starts Zukumi. Choose the backup by its time, because the newest one may belong to the new, empty installation. Keep that key for as long as you have backups made with it.

### Alarms

Zukumi looks every minute whether the servers, the page, the certificate, the disks, the backups, the deletions, updates, the sign-in service and waiting e-mails are fine. Put the address of a chat or alarm service that takes a `POST` with `{"text": "…"}` into `deploy/secrets/alarm-url`. If you also have a service that expects a sign of life, put its address into `deploy/secrets/heartbeat-url`. Only that one notices when the whole server is gone. This writes into a file. Run it, paste the address, press Enter and then Ctrl+D:

```sh
sudo tee deploy/secrets/alarm-url >/dev/null
```

Do not put another file in its place, because Zukumi may not be able to read it. Then:

```sh
sudo deploy/zukumi start
sudo deploy/zukumi test-alarm
```

Alarms contain numbers and your address, never names or contents.

### Day by day

`sudo deploy/zukumi` lists all commands. For a new version, see [Update](#update).

| What you see                                     | What helps                                                                                                                                                                      |
| ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The browser warns of the certificate             | `sudo deploy/zukumi logs web`. Usually the address points elsewhere or port 80 is closed                                                                                        |
| “No server answers”                              | `sudo deploy/zukumi logs server`, then `sudo deploy/zukumi start`                                                                                                               |
| “Little space is left on a disk”                 | get a larger disk. Deleting files by hand can destroy data                                                                                                                      |
| “The last backup has failed”                     | `sudo deploy/zukumi logs backup dump`, then `sudo deploy/zukumi backup`                                                                                                         |
| “Something should be deleted and is still there” | for more than a day, an account, a board or an object is overdue, or the daily clean-up has not run. `sudo deploy/zukumi logs keeper` says why, then `sudo deploy/zukumi start` |
| “An update has not ended”                        | `sudo deploy/zukumi status` names what to do, see [Update](#update)                                                                                                             |
| “The sign-in service does not accept Zukumi”     | correct `OIDC_CLIENT_ID`, or write the new secret into `deploy/secrets/oidc-client-secret` as shown under [Alarms](#alarms). Then `sudo deploy/zukumi start`                    |

To change a setting, edit `deploy/settings.env` and run `sudo deploy/zukumi start`. The same command puts a new secret from `deploy/secrets` into use. Never run `docker compose down --volumes`. It deletes all boards.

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
| `pictures`        | encodes uploaded pictures, has no network   | 1.5 GB       |

The limits are the most a service may take. The most we measured was 1.5 GB per `server`, with 100 people and 10,000 notes on one board.

If one of the services that keep running ends unexpectedly, Docker starts it again, up to five times. The stack also starts with a single `server` and without `valkey`. Changes of others then take a little longer to arrive. If a `server` does not start, `docker compose up` reports an error, and the clean-up by `keeper` waits until you run it again with both.

Containers have a read-only file system and no extra privileges. Only `postgres` and `valkey` may switch users, because they start as root and continue as an ordinary user. Passwords and the key for the settings are created at random on the first start and exist only in the volumes of the stack.

**Do not change the address `127.0.0.1` of the port in `docker-compose.yml`.** Signing in needs no password, so everybody who reaches the port could read and change all boards. The server cannot notice such a change.

A second stack needs its own name and port, otherwise both share their data:

```sh
ZUKUMI_PORT=7441 docker compose --project-name zukumi-two up --build --wait
```

## Update

**On a [server](#day-by-day),** tell people that they cannot work for a few minutes. Ask them to wait until their boards say “Saved” and then to close them. Then run `sudo deploy/zukumi update`. It builds the new version while they go on working. Then it stops all servers, makes a backup, changes the database and starts again.

If something has not started after 30 minutes, the script stops waiting and everything stays closed. A large change to the database may still go on then.

If the update ends early, it says which command helps. `sudo deploy/zukumi status` says it again, also after the connection to the server has broken off:

- **To finish it,** run `sudo deploy/zukumi update` again. It does the rest and keeps the backup from before. If somebody has begun to go back meanwhile, it may name a database that starts with `zukumi_before_`. What people wrote after the update may only be in there, so do not delete it before you know.
- **To go back,** first wait until `sudo docker ps` no longer lists `zukumi-setup-1` or `zukumi-settle-1`, because the database is still being changed until then. Copy your private key to `/dev/shm/key.pem` as for a [recovery](#backups) and run `sudo deploy/zukumi back /dev/shm/key.pem`. It brings back the version and the boards from before. If people got in after the update, everything they have written since is gone. It asks before it does so. If going back ends early as well, run it again. What to do afterwards is the same as after a recovery.

After 30 days, the backup from before is deleted like any other. Then nobody can go back any more, and only finishing the update is left. If an update fails or is interrupted and nobody goes on, Zukumi raises an [alarm](#alarms) after about ten minutes. If the machine stops meanwhile or the script is killed, it cannot, and only the service that expects a sign of life notices. In its first lines, `sudo deploy/zukumi status` says what was seen up to a minute ago. If a file of yours is in the way of the new version, the update names it and stops. Move it somewhere else and go on. If you have changed files of Zukumi, put your changes aside with `sudo git stash`. After the update, look at them with `sudo git stash show --patch`, and bring them back with `sudo git stash pop` if you still need them. Then run `sudo deploy/zukumi start`.

If Zukumi stands still but the status says nothing about an update, the machine has stopped before the new version began. Your boards are unchanged. Run `sudo git describe --tags`. If it already names the new version, first return to the one from before with `sudo git checkout -` and check with `sudo git describe --tags`. Otherwise the next update would take the new version for the one to go back to. Then run `sudo deploy/zukumi start` and the update again.

### From 0.2.0

On a server with 0.2.0, the script is still the old one, which has no way back. So this one time, take the new script from the new version and let it do the update. Run these commands in `/opt/zukumi` one after the other, not all at once. The first one makes a backup:

```sh
sudo deploy/zukumi backup
sudo git fetch --tags
sudo sh -c 'git show v0.3.0:deploy/zukumi >deploy/zukumi-next && chmod +x deploy/zukumi-next'
sudo deploy/zukumi-next update v0.3.0
```

Do not fetch the script with `git checkout`: it would count as a file you have changed.

If the update ends early, use only `deploy/zukumi-next` until you have finished it or gone back, also to see how things are:

- `sudo deploy/zukumi-next status` says what is open.
- `sudo deploy/zukumi-next update` finishes the update.
- `sudo deploy/zukumi-next back /dev/shm/key.pem` goes back to 0.2.0. Copy your private key there first and delete it afterwards, as for a [recovery](#backups).

Only then delete the script:

```sh
sudo rm deploy/zukumi-next
```

After going back, the old script is there again. The next attempt therefore starts with the first command above.

### On the local stack

1. Copy the data, see below, but leave out the last command. What people save after the copy would be missing if you had to go back to it.
2. Get the new version and run `docker compose up --build --wait` again. Until it has ended, nobody can work.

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

The files contain everything on your boards, so keep them safe. `settings-key` decrypts what people have chosen under “Accessibility”, so keep it apart from `boards.sql`. Without it, only these choices are lost. For a single board, the board file in the export is the easier way. A [server](#backups) makes backups by itself.

**To bring the data back,** put the three files into the folder of Zukumi, in the version they come from or a newer one. They also work on another machine. These commands delete all boards, accounts and settings that are in the stack now. Pictures of boards that are not in the copy stay until the daily clean-up deletes them:

```sh
docker compose up --build --wait
docker compose stop entry server keeper
docker compose exec -T postgres psql --username=zukumi --dbname=postgres --command='drop database zukumi with (force)' --command='create database zukumi'
docker compose exec -T postgres psql --username=zukumi --dbname=zukumi --quiet --single-transaction --set=ON_ERROR_STOP=1 < boards.sql
docker compose run --rm --no-deps -T --user=65532 --volume=zukumi_media-data:/media-data postgres 'tar -xf - -C /' < pictures.tar
docker compose cp settings-key postgres:/application-credentials/settings-key
docker compose up --wait
```

If one of them reports an error, do not go on with the next.

## Settings

The server takes its settings from the environment. If one is missing or wrong, it does not start and names the setting, never its value. The local stack sets all of them.

| Setting                                          | Meaning                                                                                                                                                                                                                                    |
| ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `ZUKUMI_ENV`                                     | `local`, `test` or `production`. Without it, `production` applies, which needs a provider                                                                                                                                                  |
| `PUBLIC_ORIGIN`                                  | address people type into the browser, without a path. Pages opened under another name lead there, all other requests are refused. On your own machine `localhost` and `127.0.0.1` both work                                                |
| `HOST`, `PORT`                                   | address and port the server listens on, default `127.0.0.1` and `3000`. The container sets `HOST` to `0.0.0.0`                                                                                                                             |
| `DATABASE_URL`, `VALKEY_URL`                     | addresses of PostgreSQL and Valkey                                                                                                                                                                                                         |
| `DATABASE_PASSWORD_FILE`, `VALKEY_PASSWORD_FILE` | files with the passwords, optional                                                                                                                                                                                                         |
| `MEDIA_DIRECTORY`                                | directory for pictures, the same for all servers of an installation, never shared with another one. The daily clean-up deletes pictures it does not know                                                                                   |
| `SETTINGS_KEY_FILE`                              | file with 64 random hexadecimal digits, the same for all servers. It encrypts the settings under “Accessibility”, for example `openssl rand -hex 32 > settings-key`                                                                        |
| `PICTURE_SOCKET`                                 | socket of the container that encodes pictures, optional. Without it, the server encodes them in a process of its own                                                                                                                       |
| `AUDIT_MONTHS`                                   | months the audit log is kept, 1 to 12, default 12. Only `setup` and `settle` read it, at each start                                                                                                                                        |
| `OIDC_ISSUER`                                    | address of the provider for OpenID Connect, always with HTTPS, also on your own machine, so one to try needs a certificate as well. With it, nobody can pick a demo person                                                                 |
| `OIDC_CLIENT_ID`, `OIDC_CLIENT_SECRET_FILE`      | name of Zukumi at the provider and the file with its secret, needed with `OIDC_ISSUER`                                                                                                                                                     |
| `OIDC_GROUP`                                     | group whose members may sign in, optional. Then nobody else may, except members of `OIDC_ADMIN_GROUP` and owners, whatever the allowed domains are. Without it, new people need a verified address in an allowed domain                    |
| `OIDC_ADMIN_GROUP`                               | group whose members administer, optional. Then nobody can be made an admin in Zukumi. Owners stay owners                                                                                                                                   |
| `OIDC_GROUP_CLAIM`                               | claim that lists the groups or roles, optional. Without it, `groups`                                                                                                                                                                       |
| `OIDC_NAME_CLAIM`                                | claim with the name to show, optional. Without it, `name`                                                                                                                                                                                  |
| `OIDC_EMAIL_CLAIM`, `OIDC_EMAIL_VERIFIED_CLAIM`  | claims with the address and with `true` if it is verified, optional. Without them, `email` and `email_verified`. Whoever sets the first one needs the second one too                                                                       |
| `OIDC_SCOPES`                                    | scopes to ask for besides `openid profile email`, separated by spaces, optional                                                                                                                                                            |
| `OIDC_PICTURE`                                   | `off` switches pictures of people off. Without it, they come from the provider                                                                                                                                                             |
| `OIDC_PICTURE_URL`                               | fixed HTTPS address that answers with the picture of whoever asks with their access token, optional                                                                                                                                        |
| `OIDC_PICTURE_CLAIM`                             | claim with the address of the picture, default `picture`. Not together with a fixed address                                                                                                                                                |
| `OIDC_PICTURE_HOSTS`                             | hosts such an address may lead to, separated by commas. Without it, only the host of `OIDC_ISSUER`. Not together with a fixed address                                                                                                      |
| `FIRST_OWNER_EMAIL`                              | whoever signs in with this verified address becomes the owner, if there is none. Only `setup` reads it                                                                                                                                     |
| `MAIL_URL`                                       | mail server with the name to sign in, optional: `smtp://name@host:587` for STARTTLS or `smtps://name@host:465`. An `@` in the name is written as `%40`. Always encrypted, and its certificate has to be valid. Without it, no mail is sent |
| `MAIL_PASSWORD_FILE`                             | file with the password for the mail server, needed with `MAIL_URL`                                                                                                                                                                         |
| `MAIL_FROM`                                      | address the mails come from, needed with `MAIL_URL`                                                                                                                                                                                        |
| `WEB_FILES_DIRECTORY`                            | files of earlier versions of the web app, so that open tabs keep working, optional                                                                                                                                                         |

Zukumi asks the provider every 60 minutes whether a person may stay. If the session there has ended by then, the one in Zukumi ends too. If the provider does not answer, or does not accept Zukumi, for example because its secret has expired, people stay signed in, and Zukumi asks again every five minutes. Nobody new can sign in until then, and there is an alarm.

The session of an account lasts 12 hours at most, whatever happens. Then the person signs in again. Guests with a link stay until the link ends or they have been away for 30 days. Only signing in gives rights: whoever is newly in the group that administers becomes an admin the next time. Whoever is taken out of a group loses the right at the next check, if the provider names the groups there, in a new ID token or at its address for user information. If its answer leaves them out, everything stays as it is until the person signs in again, so for 12 hours at most. Some services leave out the whole list as soon as somebody loses the last group. If it has to work at once, lock the account in Zukumi. If there is no new ID token and nothing at that address either, the session ends.

To keep somebody out for good, end their access at the provider as well. If you only delete a locked account in Zukumi, the lock is gone with it, and whoever may still sign in at the provider gets a new, empty account.

At the provider, register `<PUBLIC_ORIGIN>/auth/oidc/callback` for signing in and `<PUBLIC_ORIGIN>/sign-in` for signing out. If a provider leaves the groups, the address or whether it is verified out of the ID token, Zukumi asks at its address for user information.

Only a verified address counts, for the first owner and for the allowed domains. If later answers leave out the name or the address, an account keeps the ones it has. If the provider says that the address is not verified, the account loses it.

### E-mail

Zukumi can tell people by e-mail that they have been invited to a board. Put the password of the mail server into `deploy/secrets/mail-password`, in the same way as the [address for alarms](#alarms), and two lines into `deploy/settings.env`:

```sh
MAIL_URL=smtp://zukumi%40example.org@mail.example.org:587
MAIL_FROM=zukumi@example.org
```

Then run `sudo deploy/zukumi start` and `sudo deploy/zukumi test-mail`. It asks for an address and sends one mail to it. If that fails, the log line names the step and the code of the mail server, for example `sign_in` and `535`. After a new password, run both again.

Only people whose address the sign-in service has confirmed within the last 90 days get mail, after a recovery only once they have signed in again, one for a board within 24 hours and ten an hour at most. If the mail server does not answer, Zukumi keeps trying for 24 hours. Inviting never waits for the mail server and never fails because of it. A mail can arrive twice if the mail server takes longer than four minutes to confirm it, or if the connection or Zukumi stops in that moment. Without `MAIL_URL`, the next start drops the mails that wait. The notice in Zukumi stays. `zukumi_mails_total` counts what became of the mails. Mail that waits is not part of a backup. If one waits for more than two hours, Zukumi raises an alarm.

Zukumi signs in with a name and a password. Services that only accept OAuth do not work.

### Recipes for sign-in services

Anything that speaks OpenID Connect works, so there is no special way for any product. On a server, the settings belong into `deploy/settings.env`. Then run `sudo deploy/zukumi start`. These recipes follow the documentation of the products. We have tried signing in, groups, signing out and outages with Keycloak 26.8.4 on one machine, and nothing with a real Microsoft Entra ID yet.

**Any service.** Create a confidential client for the authorization code flow and register the two addresses above. The service has to give a refresh token, otherwise people are signed out after 60 minutes. Some want the scope `offline_access` for that. If you use groups, let it send a list of them and name it in `OIDC_GROUP_CLAIM`.

**Microsoft Entra ID.** Register an application for your organisation only, with both addresses under the platform “Web”, and create a client secret. Note when it expires. After that, the log of the service shows `AADSTS7000222`, and Zukumi raises the alarm that it is not accepted. People are known by an identifier that belongs to this registration, so with a new registration everybody gets a new, empty account. Renew the secret instead.

1. Set `OIDC_ISSUER=https://login.microsoftonline.com/<tenant id>/v2.0`. Zukumi refuses `common` and `organizations`, because they stand for every organisation.
2. Set `OIDC_SCOPES=offline_access`. Without it, there is no refresh token.
3. For groups, create [app roles](https://learn.microsoft.com/en-us/entra/identity-platform/howto-add-app-roles-in-apps), for example with the values `boards` and `admins`, and assign people to them. Then set `OIDC_GROUP_CLAIM=roles`, `OIDC_GROUP=boards` and `OIDC_ADMIN_GROUP=admins`. Assigning whole groups needs the licence P1 or P2 and leaves out nested groups. Set “Assignment required” to “Yes” under the properties of the enterprise application, so that nobody else gets as far as Zukumi. Let roles or groups decide who may sign in, not the address. We do not know whether the service already leaves out a role you have taken away when Zukumi asks after an hour. It counts at the next sign-in at the latest.
4. The service does not say `email_verified`. Add the [optional claims](https://learn.microsoft.com/en-us/entra/identity-platform/optional-claims-reference) `email` and `xms_edov` to the ID token and set `OIDC_EMAIL_VERIFIED_CLAIM=xms_edov`. It tells whether the owner of the domain is verified. Do this before the first owner signs in. Without it, nobody becomes the owner and allowed domains let nobody in. If that is not possible, let the person sign in through a role and then run `sudo deploy/zukumi owner`. It works only as long as there is no owner.

The claim `groups` works too, with object ids instead of names. But it is missing for people in more than 200 groups, and Zukumi then refuses them.

**Keycloak.** Create a client with client authentication, and set `OIDC_ISSUER=https://<your Keycloak>/realms/<realm>`. For groups, add a mapper of the type “Group Membership” with the claim name `groups` to the client, and turn off “Full group path”. Otherwise the groups begin with a slash. Keycloak leaves out the list for people without any group. So put everybody into one more group, for example a default group. Then taking somebody out of the group that may sign in works within the hour, otherwise after 12 hours at most. For roles, take a mapper of the type “User Realm Role” with a claim name without dots, such as `roles`. The address must be marked as verified. “SSO Session Idle” has to be longer than 60 minutes.

**SAML and LDAP.** Zukumi speaks neither. Put a service in between that turns them into OpenID Connect, for example Keycloak.

**Forgotten passwords.** Zukumi stores no passwords, so people get a new one from the sign-in service:

- **Keycloak.** Open “Realm settings” and turn on “Forgot password” in the tab “Login”. Then enter at least the host and the sender of your mail server in the tab “Email”. The sign-in page of Keycloak then shows the link.
- **Microsoft Entra ID.** Open “Password reset” in the Entra admin center and set “Self service password reset enabled” to a group or to everybody ([steps](https://learn.microsoft.com/en-us/entra/identity/authentication/tutorial-enable-sspr)). Entra ID Free does not include it ([licences](https://learn.microsoft.com/en-us/entra/identity/authentication/concept-sspr-licensing)). People then set a new one at [aka.ms/sspr](https://aka.ms/sspr).
- **Any other service.** Look for the same setting there. If there is none, your administration sets the new password.

If nobody gets in although the groups are right, look at `sudo deploy/zukumi logs server`:

| Entry                                                           | Meaning                                                                                                                                                                                                                        |
| --------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `identity provider has named no groups`                         | the claim in the entry was missing for somebody. For one person this can be right, for everybody the claim or the mapper is wrong. It is written once after each start                                                         |
| `identity provider has not said whether an address is verified` | the claim in the entry was missing. Until it is there, nobody becomes the first owner and allowed domains let nobody in. Correct `OIDC_EMAIL_VERIFIED_CLAIM` or the claims at the service. It is written once after each start |
| `GroupsLeftOut`                                                 | somebody is in more groups than the provider puts into its answer. Use roles, or let it send fewer groups                                                                                                                      |
| `SharedIssuer`                                                  | the address in `OIDC_ISSUER` stands for many organisations. Use the one of yours                                                                                                                                               |

If `sudo deploy/zukumi logs setup` says `nobody owns this installation yet`, nobody has signed in with the verified address in `FIRST_OWNER_EMAIL` so far. Right after the installation that is normal. If the service cannot verify the address, `sudo deploy/zukumi owner` makes somebody the owner who has signed in already. People choose their names themselves, so ask the person before on which day they signed in for the first time, and stop if in doubt.

### Pictures of people

Zukumi takes the picture of a person from the provider when they sign in, and shows it instead of their initials. Nobody waits for it. If the provider has none, the initials stay. If it does not answer, the picture from before stays. With `OIDC_PICTURE=off`, the next start deletes all pictures there are.

There are two ways, for any provider:

- **An address in the claim `picture`.** Nothing to set if the pictures are on the host of the provider. Otherwise name their hosts in `OIDC_PICTURE_HOSTS`. The access token is never sent there. If the claim is missing in the ID token, Zukumi asks for it at the address of the provider for details about people.
- **A fixed address**, in `OIDC_PICTURE_URL`. Zukumi sends the access token of the person with the request, so only enter an address you trust with it.

For Microsoft Entra ID, use the fixed address, because the pictures are only there for whoever has a token:

```sh
OIDC_SCOPES='offline_access User.Read'
OIDC_PICTURE_URL='https://graph.microsoft.com/v1.0/me/photos/96x96/$value'
```

National clouds of Microsoft have other hosts. In a Compose file, write `$$value`, because Compose replaces a single `$`.

Zukumi only loads pictures over HTTPS, follows no redirection, and gives up after 10 seconds or 5 MB. An address in a claim has to be in the internet. The fixed address may also be in your own network, but not a loopback or link-local address such as `localhost`.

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
