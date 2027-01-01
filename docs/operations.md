# Set up your exchange

One installation runs one group. The host keeps the app running, protects the records and makes backups. Read [who can see what](../SECURITY.md) before collecting addresses.

You’ll need a computer that can stay on, Node.js 24 and npm. If you already use Docker Compose, you can use it instead of installing Node. Sharing online requires a host who can configure DNS, HTTPS certificates, a reverse proxy and firewall rules. The app doesn’t provide those services or send invitations.

## 1. Choose your settings

Download and extract the source from **Code → Download ZIP** or clone the repository. Open a terminal in the project folder. The commands below use macOS or Linux.

For a new group, copy the settings file once.

```sh
cp -n examples/settings.json settings.local.json
```

Edit [your settings](settings.md) before starting. Check the group name, `firstYear`, time zone and deadline. The example starts in 2027 and uses Toronto time. If you’re bringing in older picks, set `firstYear` to the first year **this app will draw**, even if your group has been playing for years.

## 2. Start the app locally

Choose one method. They use separate databases.

### Native Node

```sh
SANTA_SETTINGS=settings.local.json npm start
```

SQLite comes with Node. No package installation is needed to run the local server. Leave the terminal open. Stop with **Ctrl+C**. Restart from the same folder with the same command. The database at `private/christmas.sqlite` survives a reinstall if you keep that folder.

### Docker Compose

With Docker running and Compose v2 installed, use the following command.

```sh
docker compose up -d --build --wait
```

The first build needs the Node base image. Compose uses `settings.local.json` and the named volumes `records` and `snapshots`. Stop with `docker compose down`. Keep the volumes and project name. Deleting the volumes deletes the data and local backups.

## 3. Create your account and roster

1. Open [the local site](http://127.0.0.1:4177/) on the host computer. Keep it private. Whoever finishes **Get started** first becomes the super admin. That role cannot be transferred in the app.
2. Choose an email you can share with signed-in members and a unique password of at least 12 characters. You’re already on the roster. Choose **I’m in** separately if you’re taking part.
3. In **Admin**, use **Add participant** or [import a spreadsheet](roster.md). Give each person their own email address. Check the list and [make a backup](#back-up-and-restore).

## Share with the group

**An email is a username.** Anyone who can reach the app and knows an unclaimed address can set its password first. The app never verifies inbox ownership. Only share the link with a trusted group that accepts this risk.

1. Stop the local service. Keep the same installation, settings file and storage.
2. Configure a restricted HTTPS reverse proxy on the host. It should forward requests to `127.0.0.1:4177`, preserve the original Host and Origin, disable caching and limit request rates. Keep the app port off the public internet. Never expose an empty installation.
3. Set `publicUrl` in `settings.local.json` to your exact HTTPS origin, such as `https://exchange.example.org`, without a path or trailing slash.
4. Start in shared mode with the command for your installation. Use the same command on future restarts.

**Native Node**

```sh
SANTA_SHARED=1 SANTA_FIRST_CLAIM=accepted SANTA_SETTINGS=settings.local.json npm start
```

**Docker Compose**

```sh
SANTA_SHARED=1 SANTA_FIRST_CLAIM=accepted docker compose up -d --build --wait
```

Sign in again at the HTTPS address. Check access from a second device before sharing the link through your usual group channel. Direct visits to the local address no longer open the app in shared mode. Members choose **First visit** once, then **Sign in** on return visits. See [the season guide](season.md).

Keep one server running with an accurate clock. It checks the schedule every 15 seconds and on requests. If it sleeps, actions may be delayed until it wakes. Node and Compose show notices in the app. They don’t send email or phone alerts.

## Back up and restore

Back up before imports, configuration changes and upgrades. Keep the matching settings file and code revision with your backup. **Backup files contain plaintext JSON**, including password verifiers, preferences and assignments. Restrict access, use encrypted storage and encrypt copies before moving them off the host.

**Native Node** · Run in the project folder with the same data path as the server.

```sh
SANTA_SETTINGS=settings.local.json npm run backup
```

**Docker Compose** · The following commands create a backup in the running container and copy it to the host. Replace `FILE` with the filename printed by the first command.

```sh
docker compose exec draw npm run backup
mkdir -p -m 700 backups
docker compose cp draw:/backups/FILE ./backups/
```

**Check recovery** · Either backup can be restored with native Node on a trusted computer. Use the same code and settings. Put the decrypted file in `backups/`, use a fresh destination and substitute the printed filename for `exchange-UUID.json`.

```sh
SANTA_SETTINGS=settings.local.json SANTA_DATA=private/restored npm run restore -- exchange-UUID.json
SANTA_SETTINGS=settings.local.json SANTA_DATA=private/restored PORT=4185 npm start
```

Open [the isolated copy](http://127.0.0.1:4185/). Sign in again and check the roster, replies and history. Stop it after checking. Restore refuses to overwrite an existing database. The copy excludes sessions and device registrations. Keep the original until you’ve verified recovery.

## Upgrade or roll back

Keep the previous revision, configuration and a fresh backup. Check the update against a separate restored copy before switching. Avoid switching during a vote, countdown or unresolved withdrawal. Recheck sign-in, replies and the current season afterward. A restart can briefly interrupt access.

To revert, first check that the previous code can read the current records. Restoring an older database can erase replies received since the backup.

## Troubleshooting

| Symptom | Check |
| --- | --- |
| **Get started** appears again | Stop. Verify the directory, data path or Compose project and volumes before creating another owner. |
| A relative can’t connect | Send the restricted HTTPS link. A local address points to the device opening it. Check the proxy and `publicUrl`. |
| Someone can’t set a password | Check their listed address and whether it’s been claimed. Verify identity privately before a reset. |
| The super admin forgot their password | For native Node, stop the server and run `SANTA_SETTINGS=settings.local.json npm run recover` with the same data directory. The prompt needs Python 3 and the original email. It ends the owner’s sessions. |
| The draw hasn’t started | Check [the deadline, replies and any hold](season.md). Check the server clock and whether the countdown is enabled. |
