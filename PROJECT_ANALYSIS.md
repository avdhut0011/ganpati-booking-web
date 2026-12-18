# Ganpati booking system review

The application supports a Marathi-speaking sales counter from reservation through collection and cancellation. Treat the current backend as a single shared register. Independent stalls cannot safely share it, and the collection breakdown cannot reliably reconcile a cash drawer.

## How the pieces fit

| Area | Implementation and operational role |
| --- | --- |
| Web | React and Vite. [Routes](frontend/src/App.jsx) check setup and login. [AuthContext](frontend/src/context/AuthContext.jsx) stores a bearer token in local storage. The [admin client](frontend/src/api/adminApi.js) attaches it, while the [counter client](frontend/src/api/bookingApi.js) does not. |
| Counter | [BookingApp](frontend/src/pages/BookingApp.jsx) hosts creation, lookup, collection, cancellation and list views. The browser also calculates totals and prepares WhatsApp messages. Sharing a message does not confirm delivery or payment. |
| Administration | [AdminDashboard](frontend/src/pages/AdminDashboard.jsx) exposes booking edits, reporting, CSV, owners, branding, stall management and AI. UI visibility and API permissions differ. |
| API | [FastAPI startup](backend/app/main.py) creates tables, seeds records, mounts uploads and optionally serves the compiled UI. Routers call synchronous SQLAlchemy services. [Authentication](backend/app/auth/dependencies.py) resolves the token subject to an active user. |
| Persistence | [Models](backend/app/models) define stalls, admin users and bookings. Both users and bookings have nullable stall references. Owner attribution on a booking is free text. There are no separate statue, installment, refund, delivery or audit tables. |
| Receipts | [Image](backend/app/services/image_service.py) and [PDF](backend/app/services/pdf_service.py) services use local files with optional S3 uploads. The booking stores URLs. PDF generation can return empty fields without failing the booking. |
| Analytics | [Admin statistics](backend/app/services/admin_service.py#L398), [counter totals](frontend/src/components/booking/AllBookingsTab.jsx) and [AI metrics](backend/app/services/ai_analytics_service.py#L56) each implement financial calculations. Optional Gemini calls use summaries and questions. Local rules provide fallback responses. |
| Deployment | [Compose](docker-compose.yml) defaults to SQLite with mounted data and uploads. [Nginx](frontend/nginx.conf) proxies API and upload paths. PostgreSQL is configurable. AWS scripts are separate deployment helpers. [Desktop launcher](backend/run.py) opens a browser and binds all interfaces. |
| Other clients | [Capacitor](frontend/capacitor.config.json) wraps the Vite build. Relative API URLs require a reachable backend at the serving origin or explicit routing. Verify on device before relying on it. [Apps Script](Code.gs) and [Index.html](Index.html) implement a separate Sheets and Drive workflow with full settlement. No synchronization with the SQL register was identified. |

## Business rules in the current code

1. **Opening the stall.** Startup creates a default stall and accounts. Setup considers any stall plus an owner sufficient, so a fresh seeded installation can skip onboarding. Login accepts a username, display name or display-name prefix. A prefix can select the wrong person when names overlap.
2. **Reservation.** [Booking creation](backend/app/services/booking_service.py#L55) rejects an exact statue number already BOOKED or PAID anywhere in the database. The annual GB-YYYY-NNNN reference comes from the latest matching row. The year resets the reference sequence only. Last season's paid statues still block reuse.
3. **Money.** Remaining balance is the greater of zero and total minus cumulative receipts. A positive balance means BOOKED, otherwise PAID. The advance field becomes the lifetime amount collected. Payment modes record staff declarations. No bank verification is involved.
4. **Later payments.** A positive installment is capped at the balance. Partial settlement stays BOOKED. Every installment overwrites the latest payment date, mode and collector. PAID and CANCELLED reject further payments. Missing, zero or negative amounts currently settle the full remainder.
5. **Cancellation.** BOOKED and PAID can both become CANCELLED. The reason, actor and timestamp are recorded. The statue becomes available again. The old receipt is not regenerated. Reports retain all prior collections, exclude the cancelled sale from active value and remove its outstanding amount. No refund is recorded.
6. **Lookup and corrections.** Search returns the first match across ID, phone, partial name or statue number. A rebooked statue can return its cancelled record. [Admin edits](backend/app/routers/admin.py#L78) recalculate balances and regenerate receipts but bypass normal statue validation. Superadmin hard deletion removes the row from historical totals.

## Priority findings

| Priority | Evidence and consequence | Recommended change |
| --- | --- | --- |
| Critical | [Setup](backend/app/routers/setup.py#L14) remains callable after configuration. [Initialization](backend/app/services/admin_service.py#L207) can replace an existing account password and return a session. [Startup](backend/app/services/admin_service.py#L115) reactivates seeded accounts and restores default passwords. | Make initialization one-time and restricted. Remove recurring credential changes, require a deployment secret, rotate existing defaults and invalidate old sessions. |
| Critical | [Counter routes](backend/app/routers/bookings.py) lack authentication for listing customer details, creating, paying and cancelling. Local uploads are served directly. | Update the counter client and API together. Require staff identity, enforce permissions on each operation and authorize receipt access. |
| Critical | [Stall routes](backend/app/routers/stalls.py) and [owner management](backend/app/routers/admin.py#L52) largely check login only. Owner edits accept role changes. New bookings omit stall ID, startup assigns unassigned rows to the first stall, and receipts use the first stall. | Define role permissions and derive stall scope from authenticated membership. Apply it to reads, writes, files, exports and AI. Review historical attribution before enforcing non-null references. |
| High | [Payment code](backend/app/services/booking_service.py#L123) loses installment history. Stats credit the original owner and mode. AI today figures use booking date. | Store each payment separately with amount in paise, timestamp, method, authenticated collector and unique request ID. Report by payment date in the stall timezone. Preserve unknown historical splits as unknown. |
| High | [Request schemas](backend/app/schemas/booking.py) allow invalid financial values. Admin edits accept arbitrary matching model attributes. | Require a positive total, valid advance and explicit positive installments. Separate full settlement from amount entry. Use typed edit fields and shared transition rules. |
| High | ID allocation and duplicate checks read before writing. Payments update a shared snapshot. Two counters can collide or overwrite collections. Files are written before commit. | Allocate references atomically, enforce active statue uniqueness in SQL and serialize payment updates. Generate receipts from committed state with retry support. |
| Medium | [Startup schema changes](backend/app/services/admin_service.py#L80) run alongside table creation. Search and reports load unscoped data. | Introduce versioned migrations, backup and restore checks, paginated results and database aggregates. Keep one authoritative financial calculation. |

## Verification

The Vite production build passed with 110 modules. A service-level exercise used an isolated in-memory SQLite database, synthetic data and stubbed image/PDF output.

| Step | Observed outcome |
| --- | --- |
| Reserve ₹1,000 with ₹200 cash from owner A | Stall ID empty. Duplicate active statue rejected. |
| Owner B collects ₹300 by UPI | ₹500 outstanding was correct. Reports assigned ₹500 cash to A and ₹0 to UPI. |
| Submit ₹0 | Outstanding ₹500 cleared and status changed to PAID. |
| Cancel the paid booking | Active sales value fell to ₹0. Received remained ₹1,000. |
| Reserve the same statue again | Accepted. |

No project-specific automated business tests were found among tracked files. The exercise did not test live accounts, real databases, concurrent traffic, receipt rendering, Android, desktop packaging or cloud integrations.

## Decisions before changing historical data

- Decide whether statue numbers are unique per stall and festival season, and whether pickup needs a separate status.
- Decide which payments may be retained after cancellation, especially after full settlement. Show retained fees separately from active sales and record actual refunds.
- Distinguish sales credit from cash custody. A booking can belong to one seller while multiple people collect its installments.
- Establish who can edit a settled booking, manage owners, export customer data and approve reversals.

First secure identity and stall boundaries. Then reconcile historical balances and introduce payment records. Add regression tests for restart persistence, cross-stall access, simultaneous reservations, mixed payments, repeated submissions, cancellations and receipt totals before expanding deployment.
