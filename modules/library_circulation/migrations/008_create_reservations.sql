-- 008_create_reservations.sql
--
-- library_circulation module — book reservations (LIBRARY_CIRCULATION-D60).
--
-- A reservation is for a TITLE (a book), not one physical copy. Readers queue first-come-first-served per book.
--   waiting    in the queue, no copy yet
--   ready      a copy was returned and is HELD for this reader (copy_id, status 'reserved') until hold_expires_at
--   fulfilled  the reader borrowed the held copy (borrowing_id)
--   cancelled  cancelled by the reader or by staff
--   expired    the hold ran out before the reader came; the copy went to the next reader or back on the shelf
-- A hold is released lazily (there is no scheduler on this platform, LIBRARY_CIRCULATION-D4): whenever someone looks at the
-- queue, borrows, or returns a copy of the book, ready reservations past hold_expires_at are expired first.
--
-- Also registers two permissions and grants them:
--   library_circulation.reservations.own     a reader reserves, sees and cancels THEIR OWN reservations  -> reader
--   library_circulation.reservations.manage  staff see every queue, reserve for a reader, cancel any   -> admin, library_assistant
-- (a module upgrade grants nothing by itself).

CREATE TABLE IF NOT EXISTS library_reservations (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    book_id         UUID NOT NULL REFERENCES library_catalog_books(id) ON DELETE CASCADE,
    student_id      UUID NOT NULL REFERENCES library_students(id) ON DELETE CASCADE,
    status          TEXT NOT NULL DEFAULT 'waiting'
                    CHECK (status IN ('waiting', 'ready', 'fulfilled', 'cancelled', 'expired')),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_by      UUID REFERENCES users(id) ON DELETE SET NULL,
    copy_id         UUID REFERENCES library_catalog_book_copies(id) ON DELETE SET NULL,
    ready_at        TIMESTAMPTZ,
    hold_expires_at TIMESTAMPTZ,
    closed_at       TIMESTAMPTZ,
    closed_by       UUID REFERENCES users(id) ON DELETE SET NULL,
    borrowing_id    UUID REFERENCES library_borrowings(id) ON DELETE SET NULL
);

-- A reader can have only one OPEN (waiting or ready) reservation per book; closed ones are history.
CREATE UNIQUE INDEX IF NOT EXISTS uq_library_reservations_open_per_reader_book
    ON library_reservations (student_id, book_id) WHERE status IN ('waiting', 'ready');
-- The queue of one book, in order.
CREATE INDEX IF NOT EXISTS idx_library_reservations_book_queue
    ON library_reservations (book_id, status, created_at, id);
CREATE INDEX IF NOT EXISTS idx_library_reservations_student ON library_reservations (student_id, status);
CREATE INDEX IF NOT EXISTS idx_library_reservations_copy ON library_reservations (copy_id) WHERE copy_id IS NOT NULL;

INSERT INTO permissions (code, module_key, category, description_i18n_key) VALUES
    ('library_circulation.reservations.own',    'library_circulation', 'library_circulation', 'library_circulation.perm.reservations.own'),
    ('library_circulation.reservations.manage', 'library_circulation', 'library_circulation', 'library_circulation.perm.reservations.manage')
ON CONFLICT (code) DO NOTHING;

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles r
JOIN permissions p ON p.code = 'library_circulation.reservations.own'
WHERE r.code = 'reader'
ON CONFLICT DO NOTHING;

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles r
JOIN permissions p ON p.code = 'library_circulation.reservations.manage'
WHERE r.code IN ('admin', 'library_assistant')
ON CONFLICT DO NOTHING;
