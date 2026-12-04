"""Legacy collector coordination and durable status, without a schema change."""

from contextlib import contextmanager
from collections import deque
from threading import Lock
from storage.runtime_settings import load_runtime_setting, save_runtime_setting

FULL_STATUS_KEY = 'collection.full_status'
OBSERVE_STATE_KEY = 'collection.observe_state'
OBSERVE_BUDGET_SECONDS = 240
_priority_lock = Lock()
_full_requests = 0


class FullCrawlLockTimeout(RuntimeError):
    pass


@contextmanager
def full_request():
    """Keep priority throughout retries, including gaps between attempts."""
    global _full_requests
    with _priority_lock:
        _full_requests += 1
    try:
        yield
    finally:
        with _priority_lock:
            _full_requests -= 1


def full_pending():
    with _priority_lock:
        return _full_requests > 0


def publish_full_status(phase, status, trigger, now):
    value = load_runtime_setting(FULL_STATUS_KEY, {})
    value.update(status)
    value.update(phase=phase, trigger=trigger, updated_at=int(now))
    value['crawling'] = phase in ('waiting', 'running')
    if phase == 'success':
        value['last_success_at'] = int(now)
        if trigger == 'scheduled':
            value['last_scheduled_success_at'] = int(now)
    save_runtime_setting(FULL_STATUS_KEY, value)


def read_full_status():
    return load_runtime_setting(FULL_STATUS_KEY, {})


def read_observe_state():
    return load_runtime_setting(OBSERVE_STATE_KEY, {})


def save_observe_state(queue, failures, summary, next_lane=0):
    save_runtime_setting(OBSERVE_STATE_KEY, {
        'queue': queue, 'failures': failures, 'summary': summary, 'next_lane': next_lane,
    })


def fair_targets(targets, ranked, state):
    """Alternate ranked/background work and resume each lane before repeating it."""
    eligible, ranked = set(targets), set(ranked)
    pending = list(dict.fromkeys([b for b in state.get('queue', []) if b in eligible] + targets))
    lanes = [deque(b for b in pending if b in ranked),
             deque(b for b in pending if b not in ranked)]
    turn = int(state.get('next_lane', 0)) % 2
    ordered = []
    while lanes[0] or lanes[1]:
        lane = turn if lanes[turn] else 1-turn
        ordered.append(lanes[lane].popleft())
        turn = 1-lane
    return ordered


def observation_status():
    """Only publish summary fields; the work queue is private runtime state."""
    return read_observe_state().get('summary', {})


def failed_target(failures, bvid, now, reason):
    count = min(int(failures.get(bvid, {}).get('count', 0)) + 1, 4)
    failures[bvid] = {'count': count, 'reason': reason,
                      'next_retry_at': int(now) + min(3600 * 2 ** (count-1), 21600)}
