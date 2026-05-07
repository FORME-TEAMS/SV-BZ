-- Role/permission columns are created by 001 for fresh installs.
-- Existing installs are backfilled by initDb compatibility checks before this migration is marked applied.
UPDATE app_users SET role = 'admin' WHERE role IS NULL OR role = '';
