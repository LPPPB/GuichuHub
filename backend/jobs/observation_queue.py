"""Schedule bounded video observations and resume the unfinished slice."""

from collections import deque
from contextlib import contextmanager
from threading import Lock

from storage.runtime_settings import load_runtime_setting

OBSERVE_STATE_KEY = 'collection.observe_state'
OBSERVE_BUDGET_SECONDS = 240
_priority_lock = Lock()
_full_requests = 0


@contextmanager
def full_request():
    """Yield to a full crawl while it waits for the shared database lock."""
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


def read_observe_state():
    return load_runtime_setting(OBSERVE_STATE_KEY, {})


def fair_targets(targets, ranked, state):
    """Alternate ranked/background work and resume each lane before repeating it."""
    eligible, ranked = set(targets), set(ranked)
    remaining = list(dict.fromkeys(b for b in state.get('queue', []) if b in eligible))
    if remaining:
        return remaining
    pending = list(dict.fromkeys(targets))
    lanes = [deque(b for b in pending if b in ranked),
             deque(b for b in pending if b not in ranked)]
    turn = int(state.get('next_lane', 0)) % 2
    ordered = []
    while lanes[0] or lanes[1]:
        lane = turn if lanes[turn] else 1 - turn
        ordered.append(lanes[lane].popleft())
        turn = 1 - lane
    return ordered


def failed_target(failures, bvid, now, reason):
    count = min(int(failures.get(bvid, {}).get('count', 0)) + 1, 4)
    failures[bvid] = {'count': count, 'reason': reason,
                      'next_retry_at': int(now) + min(3600 * 2 ** (count-1), 21600)}


def followup_budget(limit, occupied, seconds_left):
    """Reserve the ordinary quota, plus time for one bounded request and checkpoint."""
    return max(0, min(20, limit // 10, limit-occupied, int((seconds_left-2)//12)))
