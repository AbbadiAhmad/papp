-- down/008_create_reservations.sql
--
-- Reverses 008: drops the reservations table (all reservations are lost) and the role grants of the two permissions.
-- Copies held for a reader stay in status 'reserved' in the catalog; put them back on the shelf first if any exist.

DELETE FROM role_permissions
WHERE permission_id IN (SELECT id FROM permissions WHERE code IN ('library_circulation.reservations.own', 'library_circulation.reservations.manage'));

UPDATE library_catalog_book_copies SET status = 'available'
WHERE status = 'reserved' AND id IN (SELECT copy_id FROM library_reservations WHERE status = 'ready' AND copy_id IS NOT NULL);

DROP TABLE IF EXISTS library_reservations;
