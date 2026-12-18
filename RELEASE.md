# Production release checklist

The release checks use disposable data. They do not publish an APK, upload files to AWS or change the live database. Run them in a clean checkout with Python 3.11, Node 22 or newer and the PostgreSQL client and server tools on PATH.

## Automated checks

From the repository root in PowerShell, run each command only after the previous command succeeds.

```powershell
Set-Location frontend
npm.cmd ci
npm.cmd test
npm.cmd run build
Set-Location ../backend
python -m pip install -r requirements-dev.txt
python -B -m unittest -v test_security
python -B check_postgres.py
python -B check_deployment.py
```

The PostgreSQL test starts its own password-protected loopback cluster on a random port. Run under an ordinary user account. It tests competing writers and restores a real custom-format dump into a second database. The deployment test starts a temporary production-mode server and checks the compiled SPA, API readiness, private uploads, authentication and CORS.

[Release checks](.github/workflows/release-checks.yml) also build and exercise Compose and run native Android checks in CI. Review all jobs before publishing. CI does not need production credentials.

## Before upgrading existing data

1. Stop writes. Keep the running version, configuration and trusted database and file snapshots available for rollback. See [backup and recovery](OPERATIONS.md). Restore a copy to a separate location and rehearse there first.
2. Confirm the database URL and storage paths. For standalone commands use the backend environment. Compose reads the project-root .env and the mounted backend database. Never point the deployment test at a live database.
3. From backend, run `python -B manage_access.py upgrade-schema` and then `python -B manage_access.py schema-status`. Startup also applies pending revisions inside a database lock. The status command exits nonzero for a pending or unknown revision.
4. Revision 1 upgrades earlier installations to seasonal inventory. Revision 2 backfills normalized statue keys and enforces one BOOKED or PAID reservation per stall, season and key. A cancellation frees the key. Duplicate active reservations cause rollback with the conflicting row IDs. Have the stall owner reconcile these records before rerunning. No automatic deletion or cancellation occurs.
5. Check [account assignments](ACCESS.md) and [payment history](PAYMENTS.md). Review season and balance totals. Restore the prior snapshot and deploy the matching old code if rollback is necessary. There is no destructive down-migration.

## Compose

Copy compose.env.example to .env at the project root and set distinct, random JWT_SECRET and initial SETUP_KEY values. Do not commit these files. Use an explicit HTTPS frontend origin plus https://localhost for the Android WebView. Keep the same signing secret across workers. Clear SETUP_KEY after initialization. Production mode refuses known default or short signing secrets and wildcard CORS.

The Compose bind mount expects a file at backend/ganpati.db. On a fresh checkout create the file only if missing. For existing installations verify its identity first. It also serves as an unused mount when PostgreSQL is configured. Keep persistent storage for backups, photos and receipts.

```powershell
if (-not (Test-Path -LiteralPath backend/ganpati.db)) { New-Item -ItemType File -Path backend/ganpati.db }
docker compose config --quiet
docker compose up --build --wait
docker compose ps
python backend/check_deployment.py --api http://127.0.0.1
```

The frontend waits for database and file storage readiness. Nginx exposes port 80 and proxies /api to the internal backend. Place a TLS endpoint in front of it before external use. Restrict origin access to the trusted proxy. Only liveness and readiness status are exposed by the health endpoints. Keep query strings out of access logs because receipt links contain signed tokens. Verify backup status after rollout.

## Android

The application bundles its frontend and requires a reachable HTTPS API. Supply the origin without an /api suffix, path, credentials or query. Configure the backend to allow https://localhost. The API origin is public build configuration. Never put a password, signing key or private token in VITE variables.

Install JDK 21, Android SDK platform 36, build tools and an emulator or connected test device. From frontend in PowerShell, replace the example origin with the deployed API.

```powershell
$env:VITE_API_ORIGIN = 'https://api.example.com'
npm.cmd run android:sync
Set-Location android
.\gradlew.bat :app:assembleDebug :app:testDebugUnitTest
.\gradlew.bat :app:connectedDebugAndroidTest
```

The sync step builds dist-android separately, copies the assets, and checks the app ID, HTTPS origin and embedded index. The CI hostname verification.example.invalid is deliberately unroutable and blocked from release builds. Run sync again with the actual origin before field testing. Verify login, stall and season selection, recording a test payment in staging, and opening and sharing a receipt on a device. Release signing and Play Store publication are separate operator actions.

## Deployment verification

For a single origin run `python backend/check_deployment.py --api https://booking.example.com`. For separate hosting add `--web https://booking.example.com` and use the API hostname for --api. This uses GET and OPTIONS requests only. Check [AWS deployment](AWS_DEPLOYMENT_GUIDE.md) for the expected routing. The smoke check does not test real credentials, payments, uploads or the contents of a managed cloud database.
