-- down/007_add_reading_plans.sql
--
-- Reverses 007: drops the plan tables (all plans are lost) and the role grants of the two permissions.

DELETE FROM role_permissions
WHERE permission_id IN (SELECT id FROM permissions WHERE code IN ('reading_club.plans.view', 'reading_club.plans.manage'));

DROP TABLE IF EXISTS reading_club_reader_plan_items;
DROP TABLE IF EXISTS reading_club_reader_plans;
DROP TABLE IF EXISTS reading_club_group_plan_items;
