# Festival operations and backups

## Before deploying

Stop existing workers. Keep the old application, database, upload files and secrets together for rollback. Use the deployment's backend environment and run these commands from the backend directory. The first command creates a private snapshot of the configured database and local files before migration. Verify the archive and copy it to independent storage.

```powershell
python -B backup.py create
python -B backup.py verify "path-to-snapshot.gbbackup"
python -B manage_access.py upgrade-schema
python -B manage_access.py status
```

The API also runs the additive schema upgrade on startup. Automatic backups start after this upgrade, so take the pre-upgrade snapshot separately. Follow [access setup](ACCESS.md) for unassigned records or disabled demo accounts and [payment migration](PAYMENTS.md) for opening balances. Deploy the backend and compiled frontend together.

Existing bookings take their season from a valid DD/MM/YYYY or YYYY-MM-DD booking date. Fallbacks are the booking reference year, creation year and current year in India, in that order. Existing stalls initially use the current IST year. Verify assignments before taking reservations, particularly when preorders were recorded the year before the festival. Older bookings have no inferred pickup history. Verify past handovers externally. Cancelled bookings stay cancelled.

## Using the dashboard

Choose a stall first, then an **उत्सव हंगाम** (festival year). The selection persists in the browser tab. Returning to the counter keeps that year. The choice scopes reservations, inventory, statistics, daily closing, exports, AI summaries and history. If staff collected money for several seasons on the same day, reconcile the daily reports from each applicable season.

Open **मूर्ती साठा व वितरण** in the dashboard.

| Tab | Workflow |
| --- | --- |
| मूर्ती साठा | Enter a unique statue number, description and suggested price. Mark a damaged or unavailable item as blocked. The counter suggests available numbers and fills the price. A new number entered at the counter is also added to inventory. |
| पिकअप व वितरण | Find a booking by customer, reference or statue. Choose pickup or home delivery, add the scheduled IST time and notes, and update its status. Enter the recipient and confirm when the statue changes hands. |
| बदलांचा इतिहास | Look up a booking reference or page through the latest events. Each entry includes the authenticated actor, time and changed fields. History starts at deployment. |
| हंगाम व बॅकअप | Stall admins can activate a year in their own stall. Platform admins can also view server-wide backup status. The year selector alone changes the displayed records. |

A new season has independent inventory. Activating an existing year reopens its existing inventory and reservations. Inactive years remain available for collections, cancellations, refunds, handovers and permitted corrections. Only the active year accepts new bookings and inventory changes. Statue numbers are normalized for whitespace, Unicode compatibility and case. Cancellation releases a reservation. Delivered items remain unavailable for that season.

Staff can mark an unpaid booking ready. Dispatch and completion require full payment. Dispatch is available only for home delivery. A dispatched booking can proceed to completion. Completion is final. Neither dispatched nor completed bookings can be cancelled or edited from booking management. Corrections requiring reversal of a handover need operator review. The history includes edits, payments, refunds, cancellations, handover changes and permitted deletions, including the previous values of personal information. Restrict access accordingly.

## Backup operation

By default the running API checks at startup and every 15 minutes for a successful local daily snapshot. It creates one per IST date. Multiple workers coordinate through the shared backup directory. Keep the server running through the desired backup window or run the manual command after closing. The scheduler only operates while the API runs. The first snapshot of the day may precede sales.

- Set AUTO_BACKUP=false to disable the scheduler. Set BACKUP_DIR to a private persistent folder outside public file trees. The default is backend/backups. Compose mounts this folder at /app/backups.
- Each archive contains a SQLite online backup or PostgreSQL custom-format dump, local photos and PDFs, and a SHA-256 manifest. PostgreSQL requires pg_dump compatible with the server. Verify availability and permissions before enabling it.
- Server archives contain sensitive records and are unencrypted. Use restricted encrypted storage. Keep an independent off-site copy and monitor disk usage. Archives are retained until intentionally removed by the operator. Keep environment configuration and secrets separately. Objects that exist only in S3 require independent bucket backup and versioning.
- The database snapshot is consistent. File copying occurs afterward. Pause writes for a coordinated migration snapshot. Checksums detect damage and do not authenticate the archive source.

## Recovery drill

Run these commands with a trusted archive. Use a new directory each time. The restore command verifies checksums, extracts the files and checks SQLite integrity. It refuses existing destinations. It never swaps the live database.

```powershell
python -B backup.py status
python -B backup.py verify "path-to-snapshot.gbbackup"
python -B backup.py restore "path-to-snapshot.gbbackup" "D:\Recovery\Ganpati-check"
```

For SQLite, point a separate application instance at the restored ganpati.db using DATABASE_URL. For PostgreSQL, create an empty recovery database and import the restored dump with pg_restore --exit-on-error --no-owner --dbname=ganpati_recovery postgres.dump. Verify connection settings and use compatible PostgreSQL tools. Set PHOTOS_DIR and PDFS_DIR to the restored subdirectories and isolate BACKUP_DIR from production. Keep automatic backups disabled for the drill. Check stall membership, booking counts, balances, recent changes and a sample receipt before considering a production cutover.

From backend, run `python -B -m unittest -v test_security` in a fresh process for isolated SQLite workflow and recovery tests. From frontend, run `npm run build`.
