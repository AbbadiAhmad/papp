# Library Circulation & Finance module — documentation

Read `docs/MODULE_SPEC.md` §9 for what this file and `DECISIONS.md` are for and when to update them. Read `DECISIONS.md` in this same directory too — this file is the current shape, that one is why it's shaped that way.

## Purpose

The borrowing/returning/fines/payments half of the Library domain (`docs/LIBRARY_MODULE_REQUIREMENTS.md`), built on top of `library_catalog`'s books/copies (`dependsOn: ["library_catalog"]`, root D44). Combines `library_circulation` (students, scan/borrow/return, fines) and `library_finance` (transactions/payments/receipts) into ONE module, per D44 — they share one manifest, one Prisma client, one migration.

## Data model

```
library_academic_years(id, label, start_date, end_date, is_current, created_at)
library_students(id, user_id -> users(id) UNIQUE, code UNIQUE, class_name, academic_year_id, created_at, updated_at)
library_fine_types(id, code UNIQUE, name, default_amount, is_active)          -- seeded: FINE-LATE/DAMAGE/LOST/OTHER
library_borrowings(
  id, book_copy_id -> library_catalog_book_copies(id), student_id -> library_students(id),
  status TEXT CHECK(active|returned|overdue|lost|cancelled),
  borrowed_at, due_at, returned_at, borrowed_by -> users(id), returned_by -> users(id)
)
library_fines(
  id, fine_number UNIQUE, student_id, borrowing_id, fine_type_id,
  status TEXT CHECK(unpaid|partially_paid|paid|waived|cancelled),
  amount, amount_paid, notes, created_by, created_at
)
library_financial_transactions(id, fine_id, transaction_number UNIQUE, amount, created_at)  -- one per fine, the "charge"
library_payments(id, payment_number UNIQUE, transaction_id, amount, payment_method CHECK(cash|card|transfer), paid_at, received_by)  -- the "money received"
library_receipts(id, payment_id UNIQUE, receipt_number UNIQUE, issued_at)                   -- one per payment
```

- A "student" is a REAL platform `User` with the `reader` role (root D41) — `library_students` only adds the library-specific fields. `StudentsService.create()` creates both the `users` row (argon2id-hashed random temporary password, `mustChangePassword: true`) and the `library_students` row in one transaction — the librarian's actual workflow, not two separate steps.
- "Staff" needs no table: a staff member is a platform `User` with `library_assistant`/`finance` — every table above that needs "who did this" carries its own `borrowed_by`/`returned_by`/`created_by`/`received_by` pointing at `users(id)`, for direct display without an audit-log join.
- Full history is never deleted (§10) — `StudentsService.remove()` rejects deleting a student with any borrowing history (§22); nothing deletes a `library_borrowings`/`library_fines` row, ever.
- `status` columns are `TEXT` + `CHECK`, not a Postgres `ENUM` (unlike `library_catalog`'s `LIBRARY_CATALOG-D5`) — deliberate, see `DECISIONS.md`.
- `fine_number`/`transaction_number`/`payment_number`/`receipt_number` are genuinely sequential (Postgres `SEQUENCE`s: `library_fine_number_seq` etc., migration `002`), formatted `<PREFIX>-000123` by `FinesService.nextNumber()` — matches the librarian's own worked example format (`LIBRARY_CIRCULATION-D8`).

## Permissions

| Code | Gates |
|---|---|
| `library_circulation.students.view/create/update/delete` | Students CRUD |
| `library_circulation.borrow` / `.return` / `.extend` | The three circulation actions, and `/scan` (gated on `.borrow`) |
| `library_circulation.borrowings.view` | `GET /borrowings` (Borrowings status page, LIBRARY_CIRCULATION-D34) — distinct from `.borrow`, which gates the ACTION, not viewing the list |
| `library_circulation.fines.view/record/waive` | Fines list/detail, manual fine creation, waiving |
| `library_circulation.finance.view/record_payment` | Transactions/payments read, recording a payment |
| `library_circulation.settings.update` | The `loan_policy` setting |
| `library_circulation.dashboard.view` | `GET /dashboard` (§18's stat cards) |

`defaultRolePermissions`: `admin` all; `library_assistant` gets students CRUD + borrow/return/extend + `borrowings.view` + `fines.view` + `dashboard.view` (NOT `fines.record`/`fines.waive` — §1: "optionally grantable", admin grants per-instance); `finance` gets `fines.view` + both `finance.*` + `dashboard.view`; `reader` none.

## Settings

`library_circulation.loan_policy` (`{ maxBooksPerStudent, loanPeriodDays, finePerDay, fineUnit: "day"|"week", maxFine }` — `finePerDay` keeps its old key but is a decimal rate per `fineUnit`; `maxFine` 0 = no cap; see `computeLateFine` in `settings.service.ts`) — read/written through `backend/settings.service.ts`'s own minimal endpoint (root D70/D71: the generic per-module Settings-screen surface doesn't exist yet), never hardcoded. This is THE concrete case (`docs/LIBRARY_MODULE_REQUIREMENTS.md` §8) that motivated building the module-`settings` manifest mechanism in the first place.

## Key files

- `backend/circulation.service.ts` — scan (prefix-dispatch STU/BOOK, §6)/borrow/return/extend, the per-student borrowing-limit protection rule (§22), late-day computation, copy-stats aggregate for the dashboard, borrow/return/extend notifications. `extendLoan()` (LIBRARY_CIRCULATION-D22): staff-picked new due date (must be after the current one), no cap on repeat extensions, no dedicated `extended_by` column — the audit log already captures the actor.
- `backend/students.service.ts` — creates the linked `User` + `library_students` row together; blocks delete-with-history.
- `backend/fines.service.ts` — fine creation (manual + auto-on-late-return) with duplicate-open-fine prevention (§14/§22), payments with the overpayment guard, receipt issuance, sequence-backed reference numbers (`nextNumber()`), finance-summary aggregate for the dashboard, fine/payment notifications.
- `backend/notifications-sender.ts` — the `NOTIFICATIONS_SENDER` injection token + structural interface `circulation.service.ts`/`fines.service.ts` depend on instead of importing the real `NotificationsService` directly (keeps them unit-testable — root D74, read this file's own docblock before touching notification wiring).
- `backend/dashboard.controller.ts` — `GET /dashboard` (§18), combining all three services' own stat methods.
- `backend/*.controller.ts` — four controllers (`students`, `circulation`, `fines`, `dashboard`) plus `settings`, sharing one manifest/module.
- `frontend/pages/ScanPage.tsx` — the daily-use screen (§6/§30): two scan slots (student/book), then one confirm action. All three of §6's input methods are real: `CameraScanDialog.tsx` (camera), a USB keyboard-wedge scanner (free — same text field), manual typing. When the scanned copy has an active borrowing, an Extend button (`library_circulation.extend`, `ExtendLoanDialog.tsx`) sits next to Confirm Return. Also renders the optional `reading_club` reward hook (see `readingClubIntegration.ts` below) right under the reader section once a student is scanned.
- Scan page Reading Club panel (LIBRARY_CIRCULATION-D49): group, current stage progress, completed/upcoming stages, and a "confirm stage complete & move to next" button (`reading_club.stage_completions.mark`); shows an all-stages-completed banner/message after the last stage. Uses `readingClubIntegration.getReaderOverview`/`completeStage`.
- `frontend/readingClubIntegration.ts` — a small, deliberately import-free (raw `apiClient` calls, never a static TS import of `modules/reading_club/**`) helper this page uses to show "reader finished a reading-club stage, reward pending" and let staff confirm it was handed over, right when the reader is next physically present. Entirely optional: hidden whenever the `reading_club` module isn't installed or the caller lacks its permission — see `DECISIONS.md`.
- `frontend/pages/StudentDetailPage.tsx` — the reader's active-books/fines tabs (§25/§10); the "Currently borrowed" tab's Actions column also opens `ExtendLoanDialog.tsx` per row.
- `frontend/pages/QrCodeImage.tsx` — client-side QR image rendering (`qrcode` npm package) for a student's own code.
- `frontend/pages/DashboardPage.tsx` — §18's stat cards, reading `GET /dashboard`; `borrowedCopies`/`overdueBorrowings` cards link into `BorrowingsPage.tsx` pre-filtered (LIBRARY_CIRCULATION-D34).
- `GET /dashboard/overdue` (`dashboard.view`, `ListOverdueDto`) + the table under `DashboardPage.tsx`'s cards: overdue loans (reader, book, borrowed, due, days late), sortable columns + pagination. Sorted/sliced in memory in `CirculationService.listOverdueBorrowingsPaged` because reader/book names live in other tables (LIBRARY_CIRCULATION-D48).
- `frontend/pages/BorrowingsPage.tsx` — Borrowings status page (LIBRARY_CIRCULATION-D34): book/reader/borrowed-date/due-date/days-overdue table, filterable by status/date-range/overdue-only, reading its initial filter off the URL (`useSearchParams`) so dashboard links land pre-filtered.

## Reader ID cards, club import columns, fines order

- **ID cards**: `/library-circulation/readers/print-cards` (permission `students.print_cards`) — filter, tick readers, print credit-card-size cards (85.6x54 mm, 2 per row on A4). Custom text = setting `library_circulation.reader_card` (edited on that page with `settings.update`). Data: `GET students/print-cards`.
- **Readers import** also reads optional `Club` (yes/no), `Club Group`, `Club Stage` (current reading-club episode; needs the reading_club module — see its DOCUMENTATION/DECISIONS D30). Extension point: `backend/reader-import-extension.ts`.
- **Readers export** adds `Club`/`Club Group`/`Club Stage` + a `Club reference` sheet with dropdowns when reading_club is installed (no IDs anywhere; names matched forgivingly on import — READING_CLUB-D31).
- **Statistics** (`/library-circulation/statistics`, `statistics.view`): collection use, readers, overdue, fines, age groups — see D57. Backend `backend/statistics.service.ts`, page `frontend/pages/StatisticsPage.tsx`.
- **Messages** (`/library-circulation/messages`, `messages.send` / `messages.templates`): compose to all / chosen readers / readers with unpaid fines / readers with overdue books (optional period), from a saved template or free text, in-app only or also by email. Placeholders: `{{name}} {{code}} {{class}} {{books}} {{fines_total}} {{days_late}}`. Templates in `system_settings` `library_circulation.message_templates`. Details: D54.
- **Fines list** order: unpaid, partially paid, then the rest; newest first within each.

## Reservations (1.6.0, LIBRARY_CIRCULATION-D60)

A reader queues for a book whose copies are all out; a returned copy is held for the first reader.

```
library_reservations(id, book_id -> library_catalog_books, student_id -> library_students,
                     status CHECK(waiting|ready|fulfilled|cancelled|expired), created_at, created_by,
                     copy_id -> library_catalog_book_copies NULL, ready_at, hold_expires_at,
                     closed_at, closed_by, borrowing_id -> library_borrowings NULL)
-- partial UNIQUE index: one OPEN (waiting or ready) reservation per reader and book
```

- A reservation is for a **book (title)**, not a copy. Queue order is first come first served (`created_at`, then `id`).
- A reader may reserve only when **no copy is on the shelf** (`status = 'available'`), has no open reservation for the book and is under `maxPerReader` open reservations. Otherwise the API refuses with a machine-readable `code` (`no_copies`, `available_now`, `already_reserved`, `limit_reached`).
- **What the reader sees** (`backend/reservation-rules.ts`): first in line = the date the book is expected back (the earliest due date among the copies out; flagged late when that date has passed; no date when none can honestly be given); further back = their number and how many readers are ahead. The n-th waiting reader's expected date is the n-th earliest due date, but only the first reader is shown it.
- **Hold**: when a copy comes back on the shelf (or a hold is released) and readers wait, `ReservationsService.allocate` sets the copy aside for the first waiting reader: reservation `ready`, copy status `reserved` (the catalog's existing status), `hold_expires_at = now + holdDays`, and the reader gets an in-app notification (Arabic text, like the other circulation notices). The copy is claimed with a conditional update, so two returns at once can never give one copy to two readers.
- **Borrowing** (`CirculationService.borrow` via `ReservationsService.prepareBorrow`): a held copy can only be borrowed by the reader it is held for (409 `held_for_another_reader` otherwise); borrowing it marks the reservation `fulfilled` in the same transaction. A waiting reader who takes a free copy uses up their reservation. **Returning** a copy in good condition passes it to the queue; a damaged or lost return does not.
- **Expiry is lazy** (there is no scheduler, D4): every queue read, borrow, return, scan of a held copy and reservation action first expires ready reservations past `hold_expires_at` (`status = 'expired'`, copy back on the shelf or on to the next reader). A hold that nobody looks at stays `reserved` in the catalog until someone does.
- **Cancel**: a reader cancels their own (`mine/:id/cancel`, ownership checked); staff cancel any (the reader is notified). A held copy goes back to the shelf or to the next reader.
- Settings (`library_circulation.reservation_policy`, edited on the Settings page, `settings.update`): `holdDays` (default 3) and `maxPerReader` (default 3).

| Code | Gates |
|---|---|
| `library_circulation.reservations.own` | A reader reserves, lists and cancels THEIR OWN reservations and sees a book's reservation status (default: reader) |
| `library_circulation.reservations.manage` | Staff list every reservation, see a book's queue, reserve for a reader, cancel any (default: admin, library_assistant) |

Routes under `api/library-circulation/reservations`: `GET mine`, `GET book/:bookId/status`, `POST mine`, `POST mine/:id/cancel` (own); `GET /`, `GET book/:bookId/queue`, `POST for-reader`, `POST :id/cancel` (manage); policy at `GET/PUT settings/reservation-policy`. Pages: `/library-circulation/reservations` (staff), `/library-circulation/my-reservations` (reader). The reservation panel on the book page lives in `library_catalog` (`BookReservationPanel.tsx`, LIBRARY_CATALOG-D44) and talks to these endpoints through plain `apiClient` calls.

### 008 — reservations

Creates `library_reservations` and registers/grants the two permissions (reader gets `own`; admin and library_assistant get `manage`). Idempotent. Applied automatically when an admin installs or upgrades the module; by hand:

1. `psql $DATABASE_URL -f modules/library_circulation/migrations/008_create_reservations.sql`
2. `INSERT INTO module_migrations (module_key, filename, checksum) VALUES ('library_circulation', '008_create_reservations.sql', '27210616bb4623a2925a23a5d0364db5be0784880201b8a63957438677a0175d');`
3. `npx prisma generate` from `apps/api/` for the `LibraryReservation` model. `down/008_create_reservations.sql` puts held copies back on the shelf, drops the table and the role grants.

## Known gotchas / deliberate v1 scope cuts (read before extending)

- **`overdue` is a valid `library_borrowings.status` value but nothing proactively sets it** — no scheduler/cron infrastructure exists anywhere in this platform yet. Lateness is instead computed on demand at return time (`returnedAt - dueAt`) for the fine calculation, and now also live for the Borrowings status page's `overdueOnly` filter/`daysOverdue` column (LIBRARY_CIRCULATION-D34 — `status IN ('active','overdue') AND due_at < now()`, never a literal `status = 'overdue'` match). Don't add a cron job to "fix" this without raising it with the user first — it's a platform-wide gap, not this module's alone.
- **STAFF/FINE scan prefixes are not implemented** — only STU (student) and BOOK (copy) are recognized, because those are the only two the borrow/return flow actually needs (§7/§9) and no code scheme for staff or fines exists anywhere. Don't invent one silently if a future requirement needs it; raise it with the user.
- **`library_academic_years` has a Prisma model and a nullable FK on `library_students`, but no CRUD endpoint** — §34 flags academic years as a genuinely new concept not required for the core borrow/return/fine/payment flow; the column exists so it isn't a breaking schema change later, but populating it today requires a direct DB insert. Build the CRUD surface when multi-year support is actually prioritized.
- **No `library_classes`/grades lookup entity** — `className` stays free text; add it together with Excel import (see `LIBRARY_CIRCULATION-D9`), not before.
- **No Excel import/export for students/history/fines/financial (§15-17)** — D42's reused Phase-2 import pattern is deferred; this is a real, intentionally deferred follow-up phase, not an oversight.
- **§19's deeper reading-analytics breakdowns and §20's per-staff activity report are not built** — the `GET /dashboard` endpoint covers §18's stat cards only, not a reporting suite.
- **Global search across students/books/fines/transactions (§24) is not built** — each entity has its own list endpoint; a unified search endpoint is a follow-up.
- **Batch QR/barcode + card/spine-label printing (§28) is not built for STUDENTS** — `QrCodeImage.tsx` here still renders one code at a time (student create dialog / detail page), not a batch/print layout. The BOOK/copy half of this same gap is now closed, but in `library_catalog`, not here — `library_catalog`'s own `PrintCodesPage.tsx` (LIBRARY_CATALOG-D22) filters copies by acquisition date and prints/exports a batch of copy stickers (QR + code + location). If student batch-card printing is prioritized later, build it the same way (a dedicated print page in whichever module owns the student record), not by extending this flag.
- **Notification content is hardcoded Arabic text**, not an operator-editable `system_settings` template like core's password-reset notice — root ASSUMPTIONS.md A15.
- **`Html5Qrcode.start(cameraIdOrConfig, config, ...)`'s FIRST argument is NOT a general `MediaTrackConstraints` bag — it accepts EXACTLY ONE key, `facingMode` or `deviceId`, and throws if given more** (confirmed by reading `html5-qrcode`'s own `createVideoConstraints()`). A constraint like the near-focus `advanced: [{focusMode, focusDistance}]` request (`NEAR_FOCUS_VIDEO_CONSTRAINTS` in `CameraScanDialog.tsx`) goes in the SECOND argument's `videoConstraints` field instead — that one really is passed straight through to `getUserMedia` with no key-count limit. Passing it as part of the first argument's object broke camera scanning outright, on EVERY platform, from the exact commit that added it (LIBRARY_CIRCULATION-D37) — it only looked platform-specific because two earlier diagnosis passes (D35, D36) each produced a plausible-but-wrong theory (an unrelated secure-context check; a guess that WebKit rejects the constraint — neither ever confirmed) for what was actually the same unchanging `.start()`-always-throws bug, and a from-scratch misdiagnosis cost less than re-confirming a theory the user's own retest had already disproven. **General lesson**: a library wrapping a native browser API does not necessarily accept that native API's own argument shape for every parameter it forwards — check the wrapper's source for what EACH argument actually does before trusting a type that merely looks similar (`MediaTrackConstraints`-shaped).
- **`navigator.mediaDevices`/`getUserMedia` genuinely doesn't exist outside a secure context** (`https:` or `localhost`) in any browser — a real W3C restriction `CameraScanDialog.tsx` checks for up front, showing `camera_insecure_context_error` instead of the misleading generic `camera_error`. This is DORMANT for the current dev setup (reached via `localhost` through Docker port-forwarding, which the spec exempts) and was never the cause of any camera bug actually reported (LIBRARY_CIRCULATION-D35, ruled out by D37) — it only matters if this app is ever served over plain HTTP via a non-`localhost` address (a LAN IP, a public hostname without TLS). Don't read its presence in the code as "this deployment needs HTTPS" — it doesn't, today; it's forward-looking hardening for a scenario that hasn't happened yet.
- **The committed `backend/*.js` can drift from `backend/*.ts`** — found via LIBRARY_CIRCULATION-D22's rebuild: several `.js` files were stale relative to their own `.ts` source (missing already-reviewed features entirely: borrow's `expectedReturnDate`/`comments`, return's status/notes handling, `getCirculationHistory`, `ParseUUIDPipe` on `:id` routes). Since `backend.entry` in the manifest runs the `.js`, this meant the real running app silently lacked functionality its source code already had. Any change to a `backend/*.ts` file must be followed by `npx tsc -p modules/library_circulation/tsconfig.json` (which recompiles the WHOLE module in place, not just the file you touched) — never hand-edit a `.js` file, and never assume an existing `.js` is actually in sync with its `.ts` without recompiling to check.

## Down migrations (root D48 / D86)

`migrations/down/001_create_library_circulation_tables.sql` through `down/005_add_return_statuses.sql` now exist — the structural inverse of each same-numbered up-migration, applied in descending filename order (`005` → `004` → `003` → `002` → `001`) by `ModuleRegistryService.runDownMigrationsIfPresent` when an admin uninstalls this module with `--drop-data`. `005`'s down drops the `return_status`/`return_notes` columns + their CHECK constraint; `004`'s down drops the `circulation_history` column/GIN index; `003`'s down drops the `comments` column; `002`'s down drops the `fine_number`/`payment_number`/`payment_method` columns, their UNIQUE constraints, and the four number sequences; `001`'s down drops every table this module created (`library_receipts` down through `library_academic_years`, child-before-parent). Before this, `--drop-data` on this module silently left every table in place. See root D86 for the platform-level dependency guard added alongside this: uninstalling `library_catalog` while this module still depends on it (or uninstalling this module while `reading_club` still depends on it) is now rejected outright, not just a `DOCUMENTATION.md` warning.

## How to extend

Read `docs/LIBRARY_MODULE_REQUIREMENTS.md` in full first — it's the already-resolved librarian requirements doc this module implements section by section; the "Known gotchas" list above enumerates exactly which of its sections are still open. Follow `docs/FEATURE_TEMPLATE.md` for any new endpoint (permission → guard → audit → locale keys in `ar`+`en` → tests).
