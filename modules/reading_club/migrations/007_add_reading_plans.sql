-- 007_add_reading_plans.sql
--
-- reading_club module — season reading plans (READING_CLUB-D37).
--
--   reading_club_group_plan_items   the MASTER plan of a group: an ordered list of recommended books.
--   reading_club_reader_plans       one reader's own copy of that plan (per season), remembering where the reader started.
--   reading_club_reader_plan_items  the reader's own ordered list; a row with master_item_id comes from the master plan
--                                   (removing the master item removes it from every reader), a row without it was added
--                                   for this reader only (never touched by master changes).
--
-- `position` is a 1-based order kept dense by the service. It is deliberately NOT unique: shifting a block of rows
-- by one would otherwise collide with itself mid-statement.
-- Also registers the two new permissions and grants them to admin and library_assistant (a module upgrade grants nothing).

CREATE TABLE IF NOT EXISTS reading_club_group_plan_items (
    id        UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    group_id  UUID NOT NULL REFERENCES reading_club_groups(id) ON DELETE CASCADE,
    book_id   UUID NOT NULL REFERENCES library_catalog_books(id) ON DELETE CASCADE,
    position  INTEGER NOT NULL CHECK (position >= 1),
    added_by  UUID REFERENCES users(id) ON DELETE SET NULL,
    added_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (group_id, book_id)
);
CREATE INDEX IF NOT EXISTS idx_reading_club_group_plan_items_group_position
    ON reading_club_group_plan_items (group_id, position);

CREATE TABLE IF NOT EXISTS reading_club_reader_plans (
    id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    student_id     UUID NOT NULL REFERENCES library_students(id) ON DELETE CASCADE,
    episode_id     UUID NOT NULL REFERENCES reading_club_episodes(id) ON DELETE CASCADE,
    group_id       UUID NOT NULL REFERENCES reading_club_groups(id) ON DELETE CASCADE,
    -- The master item the reader started at. Master books added AFTER this one in the master order are copied to the
    -- reader; books before it are not. Set to NULL by the database if that item is deleted (the service moves the
    -- start to a neighbour first, so NULL is only a fallback).
    start_item_id  UUID REFERENCES reading_club_group_plan_items(id) ON DELETE SET NULL,
    -- True when the reader started at the first book: every master book added later is copied.
    from_beginning BOOLEAN NOT NULL DEFAULT TRUE,
    created_by     UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (student_id, episode_id)
);
CREATE INDEX IF NOT EXISTS idx_reading_club_reader_plans_group ON reading_club_reader_plans (group_id);

CREATE TABLE IF NOT EXISTS reading_club_reader_plan_items (
    id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    plan_id        UUID NOT NULL REFERENCES reading_club_reader_plans(id) ON DELETE CASCADE,
    book_id        UUID NOT NULL REFERENCES library_catalog_books(id) ON DELETE CASCADE,
    position       INTEGER NOT NULL CHECK (position >= 1),
    master_item_id UUID REFERENCES reading_club_group_plan_items(id) ON DELETE CASCADE,
    added_by       UUID REFERENCES users(id) ON DELETE SET NULL,
    added_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (plan_id, book_id)
);
CREATE INDEX IF NOT EXISTS idx_reading_club_reader_plan_items_plan_position
    ON reading_club_reader_plan_items (plan_id, position);
CREATE INDEX IF NOT EXISTS idx_reading_club_reader_plan_items_master
    ON reading_club_reader_plan_items (master_item_id);

INSERT INTO permissions (code, module_key, category, description_i18n_key) VALUES
    ('reading_club.plans.view',   'reading_club', 'reading_club', 'reading_club.perm.plans.view'),
    ('reading_club.plans.manage', 'reading_club', 'reading_club', 'reading_club.perm.plans.manage')
ON CONFLICT (code) DO NOTHING;

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles r
JOIN permissions p ON p.code IN ('reading_club.plans.view', 'reading_club.plans.manage')
WHERE r.code IN ('admin', 'library_assistant')
ON CONFLICT DO NOTHING;
