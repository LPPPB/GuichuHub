# Backup target boundary

`backup_postgres.py` creates a PostgreSQL custom-format dump with `pg_dump`,
records a SHA-256 checksum and release metadata, and verifies the result with
`pg_restore --list`. PostgreSQL is the sole production persistence system, so
there is no runtime SQLite or mutable-JSON backup path.

The optional systemd timer invokes the Compose maintenance `backup` service.
It never deletes the source database or existing dumps. Restore drills use
`restore_drill.py` and must target a new database whose name begins with
`kichu_restore_drill_`; they never overwrite the production database.

An optional off-host uploader is a replaceable host-side adapter. It is not
implemented or invoked by this baseline. A future adapter must:

- read backups from `/srv/kichu/backups` without deleting or rewriting them;
- implement a portable S3-compatible API using deployment configuration;
- obtain credentials from protected files or runtime secret bindings, never
  from Git or command-line arguments;
- require TLS verification, fail closed, and leave the local backup intact;
- preserve the checksum and manifest without logging credentials.

Provider-specific endpoints and credentials belong only in external deployment
configuration. Replacing an uploader must not change Flask, React, PostgreSQL
backup commands, or the local backup timer.

After creating the application schemas and roles, apply
`psql -X -v ON_ERROR_STOP=1 -d kichu -f ops/backup/grants.sql` as the migration
owner or an administrator. This also covers sequences created by identity
columns. Default privileges apply only to objects created by kichu_migration.
Treat a dump as complete only when its matching manifest and checksum verify.

## Production retention and alerts

Install the backup-tools.conf drop-in and kichiku-backup-alert.service from
ops/systemd on hosts using /srv/kichu/backup-tools. Set BACKUP_ALERT_TO in
/srv/kichu/config/backup-alert.env (mode 0600). The host sends through the
existing production.env ALERT_SMTP_* settings over implicit TLS (465).
Check the alert unit journal for delivery errors. It retries twice, two minutes
apart. An offline host or inactive timer cannot send its own failure report.

After successful publication KICHU_BACKUP_PRUNE=1 enables cleanup. Keep 14 days
of timestamped archive/manifest pairs, expiring oldest first above 8 GiB.
Always protect the latest archive on each of the seven newest UTC backup dates.
Check these digests before deleting anything. If protected files alone exceed
the target, report failure. Empty timestamped dumps without manifests expire
after 24 hours. Custom names and unmatched nonempty files are unmanaged.
Use retention.prune(directory, newest_filename) for a dry run.
