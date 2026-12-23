"""P0 follow-ups never run an independent network timer."""
import os
import time

from jobs import observation_queue
from jobs.collection_lock import CollectionLockLost
from logger import get_logger
from storage import db as tsdb
from storage.repositories import followups as store

logger = get_logger(__name__)


def run_settlement():
    """Database-only catch-up. Keep closing mature labels even with collection off."""
    return tsdb.get_business_repository().settle_followups(int(time.time()))


def run_slice(guard, run_id, *, deadline, limit, occupied, protected, failures,
              ordinary_stop, costs):
    """Isolate supplemental failures from the ordinary checkpoint and run status."""
    try:
        return _run_slice(guard, run_id, deadline, limit, occupied, protected, failures,
                          ordinary_stop, costs)
    except CollectionLockLost:
        raise
    except Exception as error:
        guard.assert_held()
        logger.error('Follow-up slice failed run=%s error=%s', run_id, type(error).__name__)
        return dict(error=type(error).__name__)


def _run_slice(guard, run_id, deadline, limit, occupied, protected, failures, ordinary_stop, costs):
    from collectors import bilibili
    mode = os.getenv('KICHU_POTENTIAL_FOLLOWUP_MODE', 'dry_run')
    if mode not in ('dry_run', 'collect'):
        return dict(mode='off')
    now = int(time.time())
    if observation_queue.full_pending():
        ordinary_stop = 'full_pending'
    elif deadline <= time.monotonic():
        ordinary_stop = 'time_budget'
    with guard.publication_connection() as db:
        due = {} if ordinary_stop in ('time_budget', 'full_pending') else store.due_groups(db, now)
        if mode == 'collect' and not store.rehearsal_complete(db, now):
            mode = 'dry_run'
        limited = costs.get('rate_limited') or store.rate_limited(db, now)
    remaining = deadline - time.monotonic()
    stop = 'rate_limited' if limited else ordinary_stop
    budget = 0 if stop else observation_queue.followup_budget(limit, occupied, remaining)
    deferred = {}
    stats = dict(costs, due_bvs=len(due), due_tasks=sum(map(len, due.values())),
                 budget=budget, occupied=occupied, remaining_seconds=round(remaining, 2), requested=0,
                 simulated=0, saved=0, deferred=deferred)
    for bv, group in due.items():
        stamp = int(time.time())
        if observation_queue.full_pending():
            stop = 'full_pending'
        elif bilibili._online_breaker_open():
            stop = 'rate_limited'
        elif deadline-time.monotonic() < 12:
            stop = 'time_budget'
        reason = stop
        if failures.get(bv, {}).get('next_retry_at', 0) > stamp:
            reason = 'cooldown'
        elif bv in protected:
            reason = 'ordinary_target'
        elif not reason and stats['requested']+stats['simulated'] >= budget:
            reason = 'no_budget'
        if not reason and mode == 'dry_run':
            stats['simulated'] += 1
            reason = 'dry_run'
        if not reason:
            with guard.publication_connection() as db:
                reason = store.reserve(db, bv, run_id, group, stamp)
        if reason:
            deferred.update({t['task_id']: reason for t in group})
            continue
        if observation_queue.full_pending() or deadline-time.monotonic() < 12:
            stop = 'full_pending' if observation_queue.full_pending() else 'time_budget'
            with guard.publication_connection() as db:
                store.finish(db, bv, run_id, group, None, int(time.time()), stop, None)
            deferred.update({t['task_id']: stop for t in group})
            continue
        stats['requested'] += 1
        outcome, sample = bilibili.fetch_validation_stat(bv)
        with guard.publication_connection() as db:
            store.finish(db, bv, run_id, group, sample.observed_at if sample else None,
                         int(time.time()), outcome, sample.metrics if sample else None)
        stats['saved'] += int(sample is not None)
        if outcome == 'rate_limited':
            stop = 'rate_limited'
        bilibili._online_pacing()
    stats.update(stop=stop, elapsed_seconds=round(observation_queue.OBSERVE_BUDGET_SECONDS
                                                - (deadline-time.monotonic()), 2))
    with guard.publication_connection() as db:
        db.execute(store.budgets.insert().values(run_id=run_id, at=now, mode=mode, stats=stats))
    return dict(mode=mode, **{k: v for k, v in stats.items() if k != 'deferred'})
