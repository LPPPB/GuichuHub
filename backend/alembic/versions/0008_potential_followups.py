"""Independent follow-up queue and append-only endpoint revisions."""
from alembic import op
from sqlalchemy import MetaData
from storage.archive_schema_v1 import archive_tables
from storage.followup_schema_v1 import followup_tables

revision = '0008_potential_followups'
down_revision = '0007_potential_archive'
branch_labels = None
depends_on = None


def tables():
    metadata = MetaData()
    archive_tables(metadata)  # resolve candidate FK only
    return followup_tables(metadata)


def upgrade():
    for table in tables():
        table.create(op.get_bind())
        for role in ('kichu_worker', 'kichu_api', 'kichu_backup'):
            privileges = 'SELECT, INSERT' if role == 'kichu_worker' else 'SELECT'
            op.execute(f"""DO $$ BEGIN
                IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '{role}') THEN
                    REVOKE ALL ON app.{table.name} FROM {role};
                    GRANT {privileges} ON app.{table.name} TO {role};
                END IF;
            END $$""")
    # PostgreSQL row locking needs UPDATE on at least one column.
    op.execute("""DO $$ BEGIN
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'kichu_worker') THEN
            GRANT UPDATE (next_check_at) ON app.potential_followups TO kichu_worker;
        END IF;
    END $$""")


def downgrade():
    for table in reversed(tables()):
        table.drop(op.get_bind())
