"""Frozen follow-up intents, isolated observations and append-only settlement."""
from collections import defaultdict

from sqlalchemy import case, exists, func, select

from services.followups import HOUR, VERSION, complete, label, plan_tasks
from services.collection_contracts import STAT_KEYS
from storage.models import (potential_followups as tasks, potential_labels as labels,
    potential_followup_observations as samples, potential_followup_attempts as attempts,
    potential_followup_budgets as budgets, video_observations as ordinary)


def points_by_bv(db, bvids, start, end, *, now, include_validation=True):
    points = defaultdict(list)
    c = ordinary.c
    fields = [c[name] for name in STAT_KEYS.values()]
    rows = db.execute(select(c.bvid, c.ts, c.observed_at, c.metrics_source, *fields)
                      .where(c.bvid.in_(bvids), c.observed_at.between(start, end), c.ts <= now))
    for row in rows.mappings():
        points[row['bvid']].append(dict(row, source='ordinary'))
    if include_validation:
        rows = db.execute(select(samples).where(samples.c.bvid.in_(bvids),
            samples.c.observed_at.between(start, end), samples.c.recorded_at <= now))
        for r in rows.mappings():
            points[r['bvid']].append(dict(r['metrics'], source='validation',
                metrics_source='bilibili_stat', ts=r['recorded_at'], observed_at=r['observed_at'],
                run_id=r['run_id'], bvid=r['bvid']))
    return points


def freeze_tasks(db, batch_id, slot, published_at, ranked):
    times = [v['observed_at'] for v in ranked]
    history = points_by_bv(db, [v['bvid'] for v in ranked], min(times)-12*HOUR,
                           max(times)-3*HOUR, now=published_at, include_validation=False)
    rows = plan_tasks(batch_id, slot, published_at, ranked, history)
    previous = set(db.scalars(select(tasks.c.bvid).where(tasks.c.priority == 0,
        tasks.c.bvid.in_([v['bvid'] for v in ranked]), tasks.c.published_at <= published_at)))
    for row in rows:
        row['plan']['first_selection'] = row['priority'] == 0 and row['bvid'] not in previous
    db.execute(tasks.insert(), rows)
    return len(rows)


def due_groups(db, now):
    rows = db.execute(select(tasks).where(tasks.c.label_version == VERSION,
        tasks.c.opens_at <= now, tasks.c.closes_at >= now)
        .order_by(tasks.c.priority, tasks.c.closes_at, tasks.c.horizon.desc(), tasks.c.bvid)).mappings().all()
    groups = defaultdict(list)
    if not rows:
        return groups
    points = points_by_bv(db, {r['bvid'] for r in rows}, min(r['opens_at'] for r in rows), now, now=now)
    for row in rows:
        if not any(complete(p) and row['opens_at'] <= p['observed_at'] <= row['closes_at']
                   for p in points[row['bvid']]):
            groups[row['bvid']].append(row)
    return groups


def recent_attempts(db, bvids, start):
    events = defaultdict(list)
    rows = db.execute(select(attempts).where(attempts.c.bvid.in_(bvids),
                      attempts.c.at >= start).order_by(attempts.c.at, attempts.c.phase.desc()))
    for event in rows.mappings():
        for task_id in event['task_ids']:
            events[task_id].append(event)
    return events


def _missing_reason(events, blocked):
    if events:
        last = events[-1]
        if last['phase'] == 'started':
            return 'interrupted'
        return 'outside_window' if last['outcome'] == 'success' else last['outcome']
    return blocked or 'missing'


def settle(db, now, *, batch_id=None, limit=1200):
    """Lock due rows only. Explicit batch reconciliations can include older late data."""
    query = select(tasks).where(tasks.c.label_version == VERSION, tasks.c.lock_at <= now)
    if batch_id is not None:
        query = query.where(tasks.c.batch_id == batch_id)
    else:
        query = query.where(tasks.c.next_check_at <= now)
    rows = db.execute(query.order_by(tasks.c.next_check_at, tasks.c.task_id)
                      .limit(limit).with_for_update(skip_locked=True)).mappings().all()
    if not rows:
        return 0
    ids = [t['task_id'] for t in rows]
    bvs = {t['bvid'] for t in rows}
    start = min(t['published_at'] for t in rows)
    points = points_by_bv(db, bvs, start, max(t['closes_at'] for t in rows), now=now)
    events = recent_attempts(db, bvs, start)
    prior = {r['task_id']: r for r in db.execute(select(labels).where(labels.c.task_id.in_(ids))
             .order_by(labels.c.revision)).mappings()}
    blocked = {}
    stops = []
    for at, stats in db.execute(select(budgets.c.at, budgets.c.stats).where(
            budgets.c.at.between(start, max(r['closes_at'] for r in rows))).order_by(budgets.c.at)):
        blocked.update(stats.get('deferred', {}))
        if stats.get('stop'):
            stops.append((at, stats['stop']))
    inserts = []
    for task in rows:
        tid = task['task_id']
        if tid not in blocked:
            blocked[tid] = next((reason for at, reason in reversed(stops)
                                 if task['opens_at'] <= at <= task['closes_at']), None)
        result = label(task, points[task['bvid']], _missing_reason(events[tid], blocked[tid]))
        cancelled = {e['run_id'] for e in events[tid] if e['outcome'] in ('time_budget', 'full_pending')}
        result['attempt_count'] = sum(e['phase'] == 'started' and e['run_id'] not in cancelled
                                      for e in events[tid])
        previous = prior.get(tid)
        if previous and previous['result'] == result:
            continue
        inserts.append(dict(task_id=tid, revision=previous['revision']+1 if previous else 1,
                            finalized_at=now, status=result['status'], result=result))
    if inserts:
        db.execute(labels.insert(), inserts)
    # Automatically reconcile late arrivals for 72h. Later corrections use batch_id.
    if batch_id is None:
        db.execute(tasks.update().where(tasks.c.task_id.in_(ids)).values(
            next_check_at=case((tasks.c.lock_at + 72*HOUR > now, now + HOUR), else_=None)))
    return len(inserts)


def batch_status(db, batch_id, horizon, now):
    query = select(func.count(), func.max(tasks.c.due_at), func.max(tasks.c.lock_at),
                   func.count().filter(exists(select(labels.c.task_id).where(
                       labels.c.task_id == tasks.c.task_id)))).where(
                       tasks.c.batch_id == batch_id, tasks.c.horizon == horizon,
                       tasks.c.label_version == VERSION)
    n, due, lock, finished = db.execute(query).one()
    return ('unavailable' if not n else 'observing' if now < due else 'waiting' if now < lock
            else 'closed' if n == finished else 'settling')


def rehearsal_complete(db, now):
    # Count only actual budget logs. A configuration timestamp alone is insufficient.
    since = db.scalar(select(func.min(budgets.c.at)).where(budgets.c.mode == 'dry_run'))
    if since is None or now-since < 7*86400:
        return False
    # Persist eligibility after seven covered trial days, even after switching to collect.
    times = db.scalars(select(budgets.c.at).where(budgets.c.mode == 'dry_run',
                                                   budgets.c.at <= now).order_by(budgets.c.at))
    days = {(stamp-since)//86400 for stamp in times}
    return any(all(day+i in days for i in range(7)) and since+(day+7)*86400 <= now
               for day in days)


def reserve(db, bvid, run_id, group, now):
    """Single writer under the existing session lock. Commit intent before HTTP."""
    if not group or any(not t['opens_at'] <= now <= t['closes_at'] for t in group):
        return 'outside_window'
    recent = db.execute(select(attempts).where(attempts.c.bvid == bvid,
        attempts.c.at >= now-6*HOUR).order_by(attempts.c.at.desc(), attempts.c.phase)).mappings().all()
    if any(r['run_id'] == run_id or r['phase'] == 'started' and r['at']//1800 == now//1800
           for r in recent):
        return 'duplicate'
    if recent and recent[0]['phase'] == 'started':
        return 'interrupted'
    if recent and (recent[0]['next_retry_at'] or 0) > now:
        return 'cooldown'
    db.execute(attempts.insert().values(bvid=bvid, run_id=run_id, phase='started', at=now,
        task_ids=[t['task_id'] for t in group], outcome='pending'))
    return None


def finish(db, bvid, run_id, group, observed_at, recorded_at, outcome, metrics):
    retry_at = None
    if metrics is not None:
        db.execute(samples.insert().values(bvid=bvid, observed_at=observed_at, run_id=run_id,
                   recorded_at=recorded_at, metrics=metrics))
    else:
        failures = db.scalar(select(func.count()).select_from(attempts).where(
            attempts.c.bvid == bvid, attempts.c.phase == 'finished',
            attempts.c.outcome != 'success', attempts.c.at > recorded_at-24*HOUR))
        retry_at = recorded_at + min(6, 2**min(failures, 3))*HOUR
    db.execute(attempts.insert().values(bvid=bvid, run_id=run_id, phase='finished', at=recorded_at,
        task_ids=[t['task_id'] for t in group], outcome=outcome, next_retry_at=retry_at))


def rate_limited(db, now):
    return bool(db.scalar(select(exists().where(attempts.c.outcome == 'rate_limited',
                                                 attempts.c.next_retry_at > now))))
