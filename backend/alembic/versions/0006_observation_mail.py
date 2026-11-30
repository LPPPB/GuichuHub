"""Queue reviewer email for newly submitted observation requests."""

from alembic import op
import sqlalchemy as sa

revision = '0006_observation_mail'
down_revision = '0005_meme_review'
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        'observation_request_mail',
        sa.Column('request_id', sa.String(64), sa.ForeignKey('app.tracking_requests.id', ondelete='CASCADE'),
                  primary_key=True),
        sa.Column('attempts', sa.Integer(), nullable=False, server_default='0'),
        sa.Column('next_attempt_at', sa.BigInteger(), nullable=False),
        schema='app',
    )
    op.create_index('idx_observation_request_mail_due', 'observation_request_mail',
                    ['next_attempt_at', 'request_id'], schema='app')
    op.execute("""DO $$ BEGIN
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'kichu_api') THEN
            GRANT INSERT ON app.observation_request_mail TO kichu_api;
        END IF;
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'kichu_worker') THEN
            GRANT SELECT, UPDATE, DELETE ON app.observation_request_mail TO kichu_worker;
        END IF;
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'kichu_backup') THEN
            GRANT SELECT ON app.observation_request_mail TO kichu_backup;
        END IF;
    END $$""")


def downgrade():
    op.drop_table('observation_request_mail', schema='app')
