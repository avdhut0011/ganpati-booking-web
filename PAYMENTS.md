# Phase 2 · Payments and reconciliation

## At the counter

- Record the total and the actual advance. A zero advance reserves the statue without posting a payment. The first positive advance and every subsequent collection have separate entries. Use Cash, UPI or Bank.
- To collect more, find the exact booking ID in the payment tab and enter the amount received. The suggested amount settles the balance. Amounts above the balance, nonpositive installments, missing amounts and fractions smaller than a paisa are rejected.
- Expand **व्यवहार** in All Bookings to inspect the signed amounts, collectors, times and refund reasons. The booking list filters by reservation date and original seller. Use the daily report to filter by payment date.
- Use the cancellation tab to record the refund actually paid out. Enter zero to retain the full collection. A cancelled booking has no receivable and releases its statue. To return more later, find the cancelled booking by its exact ID in the same tab. Each additional refund needs a reason and cannot exceed what remains. The application records payments and refunds manually. It does not move money or verify bank transfers.
- The signed receipt link shows the current receipt for that booking. Retain a downloaded copy if a historical version is required.

## Daily closing

Open **Admin Dashboard → Analytics → दैनिक हिशेब**. Select a date in India time. Check each collector and compare the cash column against the drawer after subtracting opening cash and adjusting for unrelated movements. The variance calculator is temporary. Export the transaction CSV for a dated record.

Each method is net of refunds paid through that method. A refund paid in cash for a UPI sale reduces cash and can make the daily cash value negative. The refunds column is supplied for reference and has already been deducted from net totals. The original seller receives booking credit. Each collector receives credit for their own transactions. A superadmin acting for a selected owner is logged separately.

- Gross received = opening amounts + advances + subsequent installments.
- Net received = gross received − refunds = receipts on active sales + amounts retained on cancellations.
- Net received = net cash + net UPI + net bank + unallocated opening amounts.
- Active sales value = receipts on active sales + outstanding balance. Collection rate excludes cancelled sales and their retained amounts.

## Existing installations

Back up the database and uploads together. Stop workers and follow [the access upgrade guide](ACCESS.md) first if upgrading from the old shared register. Confirm stall ownership before importing any history. Run from the backend directory against the intended database.

```powershell
python -B manage_access.py upgrade-schema
python -B manage_access.py status
python -B manage_access.py import-balances
```

The import is repeatable. It only creates an opening entry for an assigned booking with an existing positive collection and no transactions. Confirm the old net amounts against your books first. The old data cannot reliably reconstruct installments, collectors, dates, methods or previous refunds. Opening amounts remain unallocated and do not affect individual or daily collection totals. Legacy balances are rounded to the nearest paisa. Investigate invalid or inconsistent legacy records before rollout.

Without a bulk import, the API displays opening amounts from existing records and saves them when the next payment or cancellation is posted. The application creates the payments table on startup. Deploy the frontend and backend together.

## API and checks

The web client sends a stable requestId and expectedNet for each collection or refund. Reuse the same ID when retrying the same request. A changed net balance requires a fresh lookup. Direct clients should also supply both fields. The API locks each booking during changes. Admin edits cannot replace received amounts or directly set status. Paid and cancelled prices are locked. Historical transactions and cancellations prevent deletion.

The daily summary and movements are available through GET /api/admin/stats?day=YYYY-MM-DD. The selected day applies to the daily section. Other totals cover all dates for the selected stall. Run `python -B -m unittest -v test_security` in a fresh process in backend to exercise the accounting and access controls against temporary SQLite data.
