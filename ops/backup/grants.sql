-- Run as the object owner (kichu_migration) after provisioning the backup role.
BEGIN;
SET LOCAL ROLE kichu_migration;
GRANT USAGE ON SCHEMA app, auth TO kichu_backup;
GRANT SELECT ON ALL TABLES IN SCHEMA app, auth TO kichu_backup;
GRANT SELECT ON ALL SEQUENCES IN SCHEMA app, auth TO kichu_backup;
ALTER DEFAULT PRIVILEGES IN SCHEMA app, auth GRANT SELECT ON TABLES TO kichu_backup;
ALTER DEFAULT PRIVILEGES IN SCHEMA app, auth GRANT SELECT ON SEQUENCES TO kichu_backup;
COMMIT;
