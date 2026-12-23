"""Frozen DDL for 0007. Add future revisions separately, never edit in place."""
from sqlalchemy import (BigInteger, CheckConstraint, Column, Float, ForeignKey,
                        ForeignKeyConstraint, Index, Integer, Table, Text, UniqueConstraint)
from sqlalchemy.dialects.postgresql import JSONB


def archive_tables(metadata):
    batches = Table('potential_batches', metadata,
        Column('batch_id', Text, primary_key=True),
        Column('attempt_id', Text, nullable=False, unique=True),
        Column('crawl_run_id', BigInteger),
        Column('source', Text, nullable=False),
        Column('trigger', Text, nullable=False),
        Column('slot_id', BigInteger),
        Column('official_slot', BigInteger),
        Column('mode', Text, nullable=False),
        Column('rules_version', Text, nullable=False),
        Column('batch_at', BigInteger, nullable=False),
        Column('published_at', BigInteger, nullable=False),
        Column('qualified_count', Integer, nullable=False),
        Column('input_digest', Text, nullable=False),
        Column('evidence_digest', Text, nullable=False),
        Column('details', JSONB, nullable=False),
        Column('flags', JSONB, nullable=False),
        Column('public_projection', JSONB),
        UniqueConstraint('source', 'official_slot'),
        CheckConstraint("official_slot IS NULL OR (trigger='scheduled' AND slot_id IS NOT NULL AND official_slot=slot_id)"),
        schema='app')
    Index('idx_potential_batch_time', batches.c.batch_at.desc())
    Index('idx_potential_slot', batches.c.source, batches.c.slot_id)
    candidates = Table('potential_candidates', metadata,
        Column('batch_id', Text, ForeignKey('app.potential_batches.batch_id'), primary_key=True),
        Column('bvid', Text, primary_key=True),
        Column('observed_at', BigInteger, nullable=False),
        Column('inputs', JSONB, nullable=False),
        Column('flags', JSONB, nullable=False),
        schema='app')
    Index('idx_potential_bv_time', candidates.c.bvid, candidates.c.observed_at)
    runs = Table('potential_runs', metadata,
        Column('rank_run_id', Text, primary_key=True),
        Column('batch_id', Text, ForeignKey('app.potential_batches.batch_id'), nullable=False),
        Column('algo_version', Text, nullable=False),
        Column('config_id', Text, nullable=False),
        Column('parameters', JSONB, nullable=False),
        Column('code_digest', Text, nullable=False),
        Column('build_revision', Text),
        Column('input_digest', Text, nullable=False),
        Column('row_count', Integer, nullable=False),
        Column('elapsed_ms', Float, nullable=False),
        Column('status', Text, nullable=False),
        UniqueConstraint('batch_id', 'algo_version', 'config_id'),
        UniqueConstraint('batch_id', 'rank_run_id'),
        schema='app')
    scores = Table('potential_scores', metadata,
        Column('rank_run_id', Text, primary_key=True),
        Column('bvid', Text, primary_key=True),
        Column('batch_id', Text, nullable=False),
        Column('rank', Integer, nullable=False),
        Column('score', Float, nullable=False),
        Column('reason', Text, nullable=False),
        Column('sort_key', JSONB, nullable=False),
        Column('components', JSONB, nullable=False),
        CheckConstraint('rank > 0'),
        UniqueConstraint('rank_run_id', 'rank'),
        ForeignKeyConstraint(['batch_id', 'rank_run_id'],
                             ['app.potential_runs.batch_id', 'app.potential_runs.rank_run_id']),
        ForeignKeyConstraint(['batch_id', 'bvid'],
                             ['app.potential_candidates.batch_id', 'app.potential_candidates.bvid']),
        schema='app')
    return batches, candidates, runs, scores
