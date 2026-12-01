# Database: MongoDB on the server (moved from Atlas on 2026-12-01)

## What changed
- The live database `buddy_live_testing` now lives in a **MongoDB 8.0 on the production server** (`187.127.130.110`), not on Atlas. The whole database was copied (208 collections, 5,153 documents, 1,064 indexes) and verified collection by collection: **0 differences**.
- The Backend and both workers (`Buddy-service-backend`, `buddy-worker-order`, `buddy-worker-tracking`) read `MONGODB_URI` from `Backend/.env`; it now points to the local MongoDB. The log line `MongoDB connected: 127.0.0.1` confirms it.
- **Atlas was not touched or deleted.** It is frozen at the moment of the move and kept only as a rollback / old snapshot.

## How it is set up
| Item | Value |
|---|---|
| Version | MongoDB Community 8.0 (same major as Atlas 8.0) |
| Listens on | `127.0.0.1:27017` only - **not reachable from the internet** |
| Auth | on (`authorization: enabled`) + keyFile (`/etc/mongodb-keyfile`) |
| Replica set | one member, `rs0`. **Required**: the code uses multi-document transactions (wallet, ride, account-delete flows) which a standalone mongod cannot run |
| Users | `buddyApp` (readWrite on `buddy_live_testing`, used by the app), `buddyAdmin` (root, used for backups / maintenance) |
| Credentials | `/root/.buddy-mongo-credentials` (mode 600). The app password is in `Backend/.env` on the server |
| Data / logs | `/var/lib/mongodb`, `/var/log/mongodb/mongod.log` |
| Memory | WiredTiger cache capped at 2 GB |
| Service | `systemctl status mongod` (enabled at boot) |

Production URI shape (the real one is in the server `.env`):
```
MONGODB_URI=mongodb://buddyApp:<password>@127.0.0.1:27017/buddy_live_testing?authSource=buddy_live_testing&replicaSet=rs0
```

## Nightly backup (12:00 AM server time = IST)
- Cron file: `/etc/cron.d/buddy-mongo-backup` -> `0 0 * * * root /usr/local/bin/buddy-mongo-backup.sh`
- Script: `mongodump` of `buddy_live_testing` (gzip archive) into `/var/backups/buddy-mongodb/buddy-YYYY-MM-DD_HHMM.archive.gz` (mode 600).
- Each archive is **read back with `mongorestore --dryRun`** before it is kept; a broken one never replaces a good one.
- Keeps the last **14 days**, older ones are deleted. Log: `/var/log/buddy-mongo-backup.log` (rotated monthly).
- Run it by hand any time: `/usr/local/bin/buddy-mongo-backup.sh`
- Credentials for the dump are in `/root/.buddy-mongo-backup.yaml` (mode 600), never on the command line.
- **Limit:** the backups sit on the same server. Copy `/var/backups/buddy-mongodb` to another place (another machine / object storage) if you need protection from losing the whole server.

## Restore a backup
```bash
. /root/.buddy-mongo-credentials
# 1) (optional) look at what is inside
mongorestore --config=/root/.buddy-mongo-backup.yaml --gzip --archive=/var/backups/buddy-mongodb/buddy-2026-12-02_0000.archive.gz --dryRun
# 2) real restore - replaces the collections in the archive. Stop the apps first so nothing writes meanwhile:
pm2 stop Buddy-service-backend buddy-worker-order buddy-worker-tracking
mongorestore --config=/root/.buddy-mongo-backup.yaml --gzip --archive=/var/backups/buddy-mongodb/<file>.archive.gz --nsInclude='buddy_live_testing.*' --drop
pm2 start Buddy-service-backend buddy-worker-order buddy-worker-tracking
```

## Local development (your PC)
The server MongoDB is not open to the internet, so open an SSH tunnel and point the local `.env` at it:
```
ssh -N -L 27018:127.0.0.1:27017 root@187.127.130.110      # keep this window open
```
Local `Backend/.env` (already set on the dev machine):
```
MONGODB_URI=mongodb://buddyApp:<password>@127.0.0.1:27018/buddy_live_testing?authSource=buddy_live_testing&directConnection=true
```
Note: this is the **live** database. Use a separate database name (e.g. `buddy_dev`) in the URI if you want to experiment without touching live data.

## Rollback to Atlas (if ever needed)
1. `cp /root/db-migration/env-before-<timestamp>.bak /root/Buddy-service/Backend/.env` (the `.env` from before the move; the old Atlas line is also kept as a comment in the current `.env`).
2. `pm2 restart Buddy-service-backend buddy-worker-order buddy-worker-tracking --update-env`
3. Atlas only has data up to the move; anything written since lives only on the server MongoDB (take a dump first: `/usr/local/bin/buddy-mongo-backup.sh`).

## Follow-ups worth doing
- **Rotate the Atlas password** (database user `sooperbuddyopcpvtltd_db_user`): old Atlas credentials appear in the git history and as hard-coded fallbacks in `Backend/scripts/backfill-buddy-identities.js`, `drop-empty-collections.js` and `list-collections.js`. After the move they only open the frozen Atlas copy, but they should still be rotated or the cluster paused/deleted when no longer needed.
- Add an off-server copy of the backups (see the limit above).
- Monitor disk (`df -h`) - the database is small (about 7 MB of data), so this is only a long-term check.
