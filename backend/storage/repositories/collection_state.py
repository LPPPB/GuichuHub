"""Publish source-specific snapshots without mixing them with legacy arrays."""
import logging
import os
import time
from copy import deepcopy
from datetime import datetime, timezone, timedelta

from collectors.official_ranking import SOURCE
from jobs.collection_lock import CollectionLockLost
from storage.models import crawl_runs
from storage.repositories.potential_archive import archive_v1

PROTECTED_KEYS = frozenset({'official_kichu_snapshot','official_kichu_attempt',
                           'potential_v2_snapshot','potential_v2_attempt','potential_pending'})
LEGACY_FIELDS = frozenset({'kichu_rank','hot_videos','hot_memes','hot_songs',
                          'material_candidates','meme_materials','danmaku_words','comments_gold','official_comments_gold'})
_repository = None
logger = logging.getLogger(__name__)


def _order(value):
    return (value.get('started_at',0),value.get('started_at_ns',0),value.get('attempt_id',''))


def _content_time(at):
    return datetime.fromtimestamp(at,timezone(timedelta(hours=8))).strftime('%Y-%m-%d %H:%M:%S')


def merge_official(current, result):
    attempt = result.attempt
    if _order(attempt) >= _order(current.get('official_kichu_attempt') or {}):
        current['official_kichu_attempt'] = deepcopy(attempt)
    snapshot = result.snapshot
    if snapshot and snapshot.get('source') == SOURCE and snapshot.get('rid') == 1007 and snapshot.get('type') == 'all':
        if _order(snapshot) >= _order(current.get('official_kichu_snapshot') or {}):
            current['official_kichu_snapshot'] = deepcopy(snapshot)
            current['last_updated'] = _content_time(snapshot['fetched_at'])


def merge_generation(current, data, result):
    snapshot = result.snapshot
    prior = current.get('potential_v2_snapshot') or {}
    if snapshot is not None:
        old = prior.get('meta') or {}
        meta = snapshot['meta']
        # A delayed retry must not replace the legacy projection either.
        if _order(meta) < _order(old):
            return
        if ((old.get('snapshot_id') and old['snapshot_id'] == meta.get('snapshot_id'))
                or (old.get('attempt_id') and old['attempt_id'] == meta.get('attempt_id'))):
            return
    changed = False
    for key in LEGACY_FIELDS:
        if data.get(key):
            current[key] = deepcopy(data[key])
            changed = True
    attempt = result.attempt
    if _order(attempt) >= _order(current.get('potential_v2_attempt') or {}):
        current['potential_v2_attempt'] = deepcopy(attempt)
    if snapshot is not None:
        current['potential_v2_snapshot'] = deepcopy(snapshot)
        current['potential_pending'] = deepcopy(result.pending[:400])
        changed = True
    if changed:
        current['last_updated'] = _content_time(attempt['finished_at'] if 'finished_at' in attempt else attempt['started_at'])


class CollectionStateRepository:
    def __init__(self, state, business):
        self.state, self.business = state, business

    def publish_official(self, result, *, guard):
        guard.assert_held()
        if result.snapshot:
            for item in result.snapshot['items']:
                self.business.register_video_metadata({**item,'source':SOURCE},new_tier='warm')
        with guard.publication_connection() as connection:
            return self.state.update_dashboard(lambda current: merge_official(current,result),
                result.attempt['finished_at'],connection=connection)

    def publish_generation(self, data, result, *, guard, mode, trigger='unspecified',
                           slot_id=None, crawl_run_id=None, audit=None):
        outcome = dict(status='no_snapshot', attempt_id=result.attempt.get('attempt_id'),
                       slot_id=slot_id, eligible=False)
        with guard.publication_connection() as connection:
            dashboard = self.state.update_dashboard(lambda current: merge_generation(current,data,result),
                result.attempt['finished_at'],connection=connection)
            if result.snapshot is not None:
                batch_id = result.snapshot['meta'].get('snapshot_id')
                outcome.update(batch_id=batch_id, published_at=int(time.time()))
                current = dashboard.get('potential_v2_snapshot') or {}
                if current.get('meta', {}).get('snapshot_id') != batch_id:
                    outcome.update(status='superseded')
                elif os.getenv('KICHU_POTENTIAL_ARCHIVE_ENABLED', '1') != '1':
                    outcome.update(status='disabled')
                else:
                    try:
                        with connection.begin_nested():
                            # Do not hold up the dashboard behind DDL on the archive tables.
                            connection.exec_driver_sql("SET LOCAL lock_timeout = '1s'")
                            archived = archive_v1(connection, result, dashboard, mode=mode,
                                trigger=trigger, slot_id=slot_id, crawl_run_id=crawl_run_id,
                                published_at=outcome['published_at'])
                        outcome.update(archived)
                    except CollectionLockLost:
                        raise
                    except Exception as error:
                        # Discard all archive rows together. Never swallow a lost lock/transaction.
                        guard.assert_held()
                        outcome.update(status='missing', error=type(error).__name__)
                        logger.error('Missing potential archive batch=%s slot=%s error=%s',
                                     batch_id, slot_id, type(error).__name__)
            if crawl_run_id is not None:
                # Survive a worker exit between publication and finish_crawl_run.
                connection.execute(crawl_runs.update().where(crawl_runs.c.id == crawl_run_id)
                    .values(stats=crawl_runs.c.stats.concat({'potential_archive': outcome})))
            guard.assert_held()
        if audit is not None:
            audit.update(outcome)
        return dashboard


def configure_collection_repository(repository):
    global _repository
    _repository = repository


def get_collection_repository():
    if _repository is None:
        raise RuntimeError('PostgreSQL collection repository is not configured')
    return _repository
