"""Pure P0 selection, timing and endpoint policy."""
from collections import defaultdict
from datetime import datetime, timedelta, timezone
from hashlib import sha256
from math import ceil

from services.collection_contracts import STAT_KEYS

VERSION = 'v1-stat-window-1'
SEED = 'p0-weekly-1'
HOUR = 3600
WINDOWS = {12: 1, 24: 2, 48: 2}
THRESHOLD = 100_000


def _key(*fields):
    return sha256('|'.join(map(str, fields)).encode()).hexdigest()


def full_pool_slot(slot):
    """Two weekdays plus both weekend days, two slots per default hour."""
    local = datetime.fromtimestamp(slot, timezone(timedelta(hours=8)))
    monday = local.date() - timedelta(days=local.weekday())
    days = sorted(range(5), key=lambda d: _key(SEED, monday, d))[:2] + [5, 6]
    hours = (3, 15) if int(_key(SEED, monday), 16) % 2 else (15, 3)
    return (local.weekday(), local.hour) in zip(days, hours * 2)


def complete(point):
    return (point.get('metrics_source') == 'bilibili_stat'
            and type(point.get('observed_at')) is int
            and all(type(point.get(k)) is int and point[k] >= 0 for k in STAT_KEYS.values()))


def nearest(points, target):
    return min(points, key=lambda p: (abs(p['observed_at']-target), p['observed_at'],
                                      p['ts'], p['source']), default=None)


def history_feature(video, points):
    t0, views = video['observed_at'], video['views']
    previous = nearest([p for p in points if complete(p) and p['ts'] < t0
                        and 3*HOUR <= t0-p['observed_at'] <= 12*HOUR], t0-6*HOUR)
    reason = None
    if previous is None or previous['views'] > views:
        reason = 'missing' if previous is None else 'counter_reset'
        speed = views / max(1, (t0-video['pub_date']) / HOUR)
    else:
        speed = (views-previous['views']) * HOUR / (t0-previous['observed_at'])
    return dict(speed=speed, relative_speed=speed/views, reason=reason, previous=previous)


def plan_tasks(batch_id, slot, published_at, ranked, history):
    full = full_pool_slot(slot)
    low = {v['bvid'] for v in [v for v in ranked if v['views'] < THRESHOLD][:5]}
    strata = defaultdict(list)
    fixed = {v['bvid'] for v in ranked[:10]} | low
    for v in ranked:
        if v['bvid'] not in fixed:
            age = (v['observed_at']-v['pub_date']) / HOUR
            band = sum(age > h for h in (24, 72, 168))
            strata[(band, v['views'] >= THRESHOLD)].append(v['bvid'])
    samples = {}
    for group, ids in strata.items():
        count = ceil(len(ids)/10)
        order = sorted(ids, key=lambda b: _key(SEED, slot, group, b))
        for i, bv in enumerate(order):
            samples[bv] = (i < count, count/len(ids), list(group))
    rows = []
    for rank, v in enumerate(ranked, 1):
        bv, t0 = v['bvid'], v['observed_at']
        sampled, probability, group = samples.get(bv, (False, 1, None))
        reasons = [name for name, yes in [('top10', rank <= 10), ('low5', bv in low),
                   ('full_pool', full), ('stratum', sampled)] if yes]
        priority = 0 if bv in fixed else 1 if reasons else 2
        plan = dict(seed=SEED, group=group, rank=rank, stratum_probability=probability,
                    history=history_feature(v, history.get(bv, [])))
        for horizon, tolerance in WINDOWS.items():
            due = t0 + horizon * HOUR
            close = due + tolerance * HOUR
            rows.append(dict(task_id=_key(batch_id, bv, horizon, VERSION), batch_id=batch_id,
                bvid=bv, t0=t0, published_at=published_at, views=v['views'], horizon=horizon,
                label_version=VERSION, opens_at=due-tolerance*HOUR, due_at=due, closes_at=close,
                lock_at=close+900, next_check_at=close+900, priority=priority, reasons=reasons or ['opportunistic'],
                probability=1 if full or bv in fixed else probability, plan=plan))
    return rows


def label(task, points, missing_reason='missing'):
    base = task['views']
    window = [p for p in points if isinstance(p.get('observed_at'), int)
              and task['opens_at'] <= p['observed_at'] <= task['closes_at']]
    endpoint = nearest([p for p in window if complete(p)], task['due_at'])
    result = dict(status='invalid_stat' if window else missing_reason, delta=None, growth=None,
                  breakthrough=False if base >= THRESHOLD else None, endpoint=endpoint,
                  elapsed=None, offset=None, crossing_seconds=None)
    if base < THRESHOLD and task.get('plan', {}).get('first_selection', True):
        start = task['published_at']
        times = sorted((p['observed_at'], p['views']) for p in points if complete(p)
                       and start <= p['observed_at'] <= task['closes_at'])
        lower = None
        for at, value in times:
            if value >= THRESHOLD:
                result['crossing_seconds'] = [lower, at-start]
                break
            lower = at-start
    if not endpoint:
        return result
    delta = endpoint['views'] - base
    result.update(elapsed=endpoint['observed_at']-task['t0'],
                  offset=endpoint['observed_at']-task['due_at'])
    if delta < 0:
        return dict(result, status='counter_reset')
    result.update(status='valid', delta=delta, growth=delta/base,
                  breakthrough=base < THRESHOLD <= endpoint['views'])
    return result
