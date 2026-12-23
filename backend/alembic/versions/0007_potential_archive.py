"""Append-only evidence for V1 strict leaderboard publications."""
from alembic import op
from sqlalchemy import MetaData
from storage.archive_schema_v1 import archive_tables

revision = '0007_potential_archive'
down_revision = '0006_observation_mail'
branch_labels = None
depends_on = None


def upgrade():
    for table in archive_tables(MetaData()):
        table.create(op.get_bind())
        for role in ('kichu_worker', 'kichu_api', 'kichu_backup'):
            privileges = 'SELECT, INSERT' if role == 'kichu_worker' else 'SELECT'
            op.execute(f"""DO $$ BEGIN
                IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '{role}') THEN
                    REVOKE ALL ON app.{table.name} FROM {role};
                    GRANT {privileges} ON app.{table.name} TO {role};
                END IF;
            END $$""")


def downgrade():
    for table in reversed(archive_tables(MetaData())):
        table.drop(op.get_bind())
