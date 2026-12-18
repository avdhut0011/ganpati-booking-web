# Access controls and upgrade guide

## New installation

1. Generate two independent random values. Run `python -c "import secrets; print(secrets.token_urlsafe(48))"` twice on the server.
2. Store one value as `JWT_SECRET` and the other as `SETUP_KEY` in the backend environment or `backend/.env`. Docker Compose reads these from the shell or a project-root `.env`. Keep these values out of version control. Use the same JWT secret for every worker. A missing, short or former default signing secret results in process-local keys, so sessions and receipt links can be lost at restart or between workers.
3. Start the service and open `/setup` over HTTPS or on localhost. Enter the stall details, the first superadmin account and the setup key. Passwords must have at least 10 characters and fit in 72 UTF-8 bytes. The server rejects setup when any stall, user or booking exists.
4. Clear `SETUP_KEY` and restart. Use the team management instructions below to appoint the first stall admin. Usernames should be unique across the installation. Sign in with the username or an unambiguous full display name.

## Existing installations

Stop application workers. Back up the database, uploads and configuration together. Verify the configured database before running commands from `backend`. Rotate the old JWT secret and leave the setup key blank. Deploy the new backend and frontend together. Previous sessions must sign in again.

```powershell
python -B manage_access.py upgrade-schema
python -B manage_access.py status
```

The schema command creates missing tables and adds missing stall references. It leaves existing account state, passwords and record ownership unchanged. The status command shows account assignments and unassigned booking IDs. Review historical assignments, including records that older versions may have automatically attached to the first stall. Unassigned bookings stay hidden and unassigned accounts cannot sign in.

For a verified single-stall installation, substitute the correct stall ID. The command refuses a database with multiple stalls.

```powershell
python -B manage_access.py assign 1 --single-stall
```

For multiple stalls assign only verified, currently unassigned records. Repeat the user or booking flag as needed.

```powershell
python -B manage_access.py assign 2 --user ownername --booking GB-2026-0025
```

The original demo passwords are disabled. Reset the existing superadmin password locally if needed. The command prompts privately and preserves role and active status. Replace the example username if necessary.

```powershell
python -B manage_access.py reset-password admin
```

After signing in, review owner accounts in every stall, disable unwanted accounts and replace remaining demo passwords. Only grant server shell access to trusted operators.

## Manage stalls and users

The platform admin uses **Dashboard → स्टॉल व्यवस्थापन**. Each row shows the stall code, active admins and the active and total team counts. The directory highlights stalls with no active admin, including the original stall until a person is appointed. The platform admin keeps access to every stall.

1. **Existing or first stall.** Choose **टीम व्यवस्थापन** beside the stall and confirm its name and code. Use **स्टॉल ॲडमिन जोडा** for a new login, or **संपादन** on an existing employee and select **स्टॉल ॲडमिन**. Set a new password for any legacy demo account. Existing accounts are never promoted automatically.
2. **Additional stalls.** Choose **नवीन स्टॉल**. Supply stall details and the first administrator's full name, unique username and password. Both records are saved together. If the username is taken or the password is invalid, the stall is not created.
3. **Staff.** A stall admin signs in with the usual login page and opens **स्टॉल टीम → खाते जोडा**. Their stall is selected automatically. Staff accounts keep the internal role name owner for compatibility. The team editor supports display name, password reset and activation. A stall admin changes their own profile and password in settings.
4. **Replace an admin.** The platform admin appoints a replacement first. Removing or demoting the last active stall admin is blocked. More than one stall admin may serve a stall.
5. **Transfer an employee.** The platform admin edits a staff account, selects an active destination under **स्टॉल बदला**, and supplies a different password. To transfer an admin, appoint a replacement if necessary and save a demotion to staff first. The employee signs in again. Existing reservations, payments, and audit events remain at the original stall.
6. **Suspend a stall.** The platform admin edits the stall and clears **स्टॉल सक्रिय**. Local accounts lose access while it is inactive. Records and individual account states are preserved. A platform admin can reopen it from the directory.

| Action | Staff | Stall admin | Platform admin |
| --- | --- | --- | --- |
| Bookings, payments and fulfillment | Own stall | Own stall | Selected stall |
| Cancellations and refunds | Request only | Review or record | Review or record |
| Reports, CSV, AI summaries and inventory changes | No | Own stall | Selected stall |
| Cash handover and closing | Personal count | Submit stall count | Submit, approve, reopen |
| Consolidated search, admin activity and stock transfers | No | No | Yes |
| Change own profile and password | Yes | Yes | Yes |
| Update stall branding and activate a festival season | No | Own stall | Selected stall |
| Add, reset or deactivate staff | No | Own stall | Selected stall |
| Appoint or manage stall admins and transfer staff | No | No | Yes |
| Create, suspend or switch stalls | No | No | Yes |
| Permanently delete eligible empty reservations | No | No | Selected stall |
| View backup status and change the global Gemini key | No | No | Yes |

The server validates membership on each request. Platform admins switch context using the stall selector. A staff or stall admin login belongs to one stall. Password, role or stall changes invalidate prior sessions. Usernames are shared across the installation, so use a distinct login per account.

## Files and deployment

Receipts and photos use signed links valid for 24 hours from generation. Anyone with a link can access that booking's latest corresponding file during that period. Refresh the booking list to get a new link. Keep access logs private and avoid logging query strings. Old direct upload links stop working through the application.

Keep the S3 bucket private, block public access and remove public CDN or reverse-proxy routes to uploads. Invalidate cached copies of old receipts. The application cannot revoke previously public copies outside its control. Enable HTTPS before accepting credentials or sharing links externally.

## Regression checks

From `backend`, install `requirements-dev.txt` and run `python -B -m unittest -v test_security` in a fresh process. Tests use a temporary SQLite database, simulated receipts and no cloud calls. From `frontend`, run `npm run build`.


## Dashboard

Sign in at /login. The platform overview uses a common season across all stalls, including inactive stalls with historical business. Choose a specific year before comparing stalls. Sales use booking dates. Net receipts use dated ledger movements in IST. Full seasons also include undated opening balances. The activity list and approval queues cover the season regardless of date filters.

Use All bookings for cross-stall search. Click a booking number to open its stall and season. Confirm the selected stall before opening the counter. The platform inventory transfer copies an available item to an active destination in the same season and marks the source blocked. A duplicate number at the destination prevents the transfer.

Staff can submit their total cash for today on their dashboard. A later submission replaces the same day's count until a manager submits the stall closing. Staff cancellation and refund requests appear on the stall overview. A manager should verify the booking before approving. The approving manager records the refund. Reject stale requests and submit a new one if the balance changed.

In Daily closing, compare the staff counts with net cash, enter the stall total and explain any difference. Approval by the platform administrator blocks further ledger entries for that day, season and stall. A platform administrator can reopen with a recorded reason. If the ledger changes, submit an updated count before approving again. Platform admins can also submit and approve their own closing.

The backend installs additive schema revisions on startup. Take a database backup before deployment. Deploy both halves together. Admin activity and login history begin when these changes are installed.
