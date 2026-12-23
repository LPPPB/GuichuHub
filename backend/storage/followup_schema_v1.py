"""Frozen definitions for migration 0008. No changes to existing observations."""
from sqlalchemy import (BigInteger, Column, CheckConstraint, Float, ForeignKey,
                        ForeignKeyConstraint, Index, Integer, Table, Text, UniqueConstraint)
from sqlalchemy.dialects.postgresql import JSONB


def followup_tables(metadata):
    tasks = Table('potential_followups', metadata,
        Column('task_id', Text, primary_key=True),
        Column('batch_id', Text, nullable=False),
        Column('bvid', Text, nullable=False),
        Column('horizon', Integer, nullable=False),
        Column('label_version', Text, nullable=False),
        Column('t0', BigInteger, nullable=False),
        Column('published_at', BigInteger, nullable=False),
        Column('views', BigInteger, nullable=False),
        Column('opens_at', BigInteger, nullable=False),
        Column('due_at', BigInteger, nullable=False),
        Column('closes_at', BigInteger, nullable=False),
        Column('lock_at', BigInteger, nullable=False),
        Column('next_check_at', BigInteger),
        Column('priority', Integer, nullable=False),
        Column('reasons', JSONB, nullable=False),
        Column('probability', Float, nullable=False),
        Column('plan', JSONB, nullable=False),
        CheckConstraint('horizon IN (12,24,48) AND views > 0 AND probability BETWEEN 0 AND 1'),
        ForeignKeyConstraint(['batch_id', 'bvid'], ['app.potential_candidates.batch_id',
                                                   'app.potential_candidates.bvid']),
        UniqueConstraint('batch_id', 'bvid', 'horizon', 'label_version'), schema='app')
    Index('idx_followup_window', tasks.c.closes_at, tasks.c.opens_at)
    Index('idx_followup_lock', tasks.c.lock_at)
    Index('idx_followup_pending', tasks.c.next_check_at)
    Index('idx_followup_history', tasks.c.bvid, tasks.c.published_at)

    observations = Table('potential_followup_observations', metadata,
        Column('bvid', Text, primary_key=True),
        Column('observed_at', BigInteger, primary_key=True),
        Column('run_id', BigInteger, primary_key=True),
        Column('recorded_at', BigInteger, nullable=False),
        Column('purpose', Text, nullable=False, server_default='validation'),
        Column('metrics', JSONB, nullable=False), schema='app')
    labels = Table('potential_labels', metadata,
        Column('task_id', Text, ForeignKey('app.potential_followups.task_id'), primary_key=True),
        Column('revision', Integer, primary_key=True),
        Column('finalized_at', BigInteger, nullable=False),
        Column('status', Text, nullable=False),
        Column('result', JSONB, nullable=False), schema='app')
    # Persist a claim before HTTP. Its absence of a matching completion is meaningful.
    attempts = Table('potential_followup_attempts', metadata,
        Column('bvid', Text, primary_key=True),
        Column('run_id', BigInteger, primary_key=True),
        Column('phase', Text, primary_key=True),
        Column('at', BigInteger, nullable=False),
        Column('task_ids', JSONB, nullable=False),
        Column('outcome', Text, nullable=False),
        Column('next_retry_at', BigInteger), schema='app')
    Index('idx_followup_attempt_time', attempts.c.bvid, attempts.c.at)
    budgets = Table('potential_followup_budgets', metadata,
        Column('run_id', BigInteger, primary_key=True),
        Column('at', BigInteger, nullable=False),
        Column('mode', Text, nullable=False),
        Column('stats', JSONB, nullable=False), schema='app')
    Index('idx_followup_budget_time', budgets.c.mode, budgets.c.at)
    return tasks, observations, labels, attempts, budgets
