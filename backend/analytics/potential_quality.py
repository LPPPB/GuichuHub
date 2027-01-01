"""Admin-only V1 reconciliation. Never query live video metadata or enqueue work."""
from collections import Counter
from datetime import datetime, timedelta, timezone

from sqlalchemy import select

import config
from analytics.backtest import _buckets, _hit_rate, spearman
from services.followups import VERSION, THRESHOLD, full_pool_slot
from services.potential_evidence import ALGORITHM
from storage.models import (crawl_runs, potential_batches as batches, potential_candidates as candidates,
                            potential_runs as runs, potential_scores as scores, potential_followups as tasks,
                            potential_labels as labels, potential_followup_budgets as budgets)
from storage.repositories.potential_archive import replay_v1

CN = timezone(timedelta(hours=8))


def _rho(scores, outcomes):
    if len(scores) < 5 or len(set(scores)) < 2 or len(set(outcomes)) < 2:
        return None
    return spearman(scores, outcomes)


def exploration(items, k):
    """Keep frozen seats. Only correlations and plots use the observed subset."""
    valid = [i for i in items if i['status'] == 'valid']
    groups = _buckets([dict(score=i['score'], views_delta=i['result']['delta'],
                            growth_rate=i['result']['growth']) for i in valid])
    n = len(items)
    scores = [i['score'] for i in valid]
    result = dict(eligible_for_release=False, valid=len(valid), total=n, groups=groups,
                  random=k/n if k < n else None, top_valid=sum(i['rank'] <= k for i in valid))
    for target in ('growth', 'delta'):
        values = [i['result'][target] for i in valid]
        bounds = None
        if values and k < n:
            # Worst case: unknown outsiders ahead, unknown selections behind.
            # Reverse that ordering for the upper bound. Ties share cutoff seats.
            bounds = []
            for best in (False, True):
                outcomes = [i['result'][target] if i['status'] == 'valid' else
                            (float('inf') if (i['rank'] <= k) == best else float('-inf'))
                            for i in items]
                bounds.append(_hit_rate([-i['rank'] for i in items], outcomes, k))
        result[target] = dict(rho=_rho(scores, values), bounds=bounds)
    return result


def _weekly(db, slots, by_id, now):
    """One query for all planned windows. Missing task rows remain in the denominator."""
    official = {s['batch_id']: s for s in slots.values() if s.get('batch_id')}
    t, l, c, s, r = tasks.c, labels.c, candidates.c, scores.c, runs.c
    latest = (select(t.batch_id, t.bvid, t.horizon, t.lock_at, l.status,
                     l.result['growth'].as_float().label('growth'), l.result['delta'].as_float().label('delta'))
              .outerjoin(labels, (l.task_id == t.task_id) & (l.finalized_at <= now))
              .where(t.batch_id.in_(official), t.label_version == VERSION)
              .distinct(t.task_id).order_by(t.task_id, l.revision.desc()).subquery())
    a = latest.c
    query = (select(s.batch_id, s.rank, c.inputs['views'].as_integer(), a.horizon, a.lock_at, a.status,
                    s.score, a.growth, a.delta)
             .select_from(scores.join(runs, s.rank_run_id == r.rank_run_id)
                .join(candidates, (s.batch_id == c.batch_id) & (s.bvid == c.bvid))
                .outerjoin(latest, (s.batch_id == a.batch_id) & (s.bvid == a.bvid)))
             .where(s.batch_id.in_(official), r.algo_version == ALGORITHM).order_by(s.rank))
    locks = {}
    seats = {key: {} for key in official}
    points = {key: {h: [] for h in (12, 24, 48)} for key in official}
    for key, rank, views, h, lock, status, score, growth, delta in db.execute(query):
        statuses = seats[key].setdefault(rank, (views, {}))[1]
        if h is not None:
            statuses[h] = 'pending' if now < lock else status or 'settling'
            if statuses[h] == 'valid':
                points[key][h].append((score, growth, delta))
            if h == 48:
                locks[key] = max(locks.get(key, 0), lock)
    top, low, full_valid = [], [], 0
    for key, entry in official.items():
        n = by_id[key]['qualified_count']
        ranks = seats[key]
        entry['score_count'] = len(ranks)
        windows = {h: [dict(status=ranks.get(i, (None, {}))[1].get(h, 'untracked'))
                       for i in range(1, n+1)] for h in (12, 24, 48)}
        entry['windows'] = {h: _coverage(rows) for h, rows in windows.items()}
        # Lightweight history uses stored scores, never one full replay per slot.
        entry['trend'] = {}
        for h, rows in windows.items():
            if len(ranks) != n or any(i['status'] in ('pending', 'settling', 'untracked') for i in rows):
                continue
            sample = points[key][h]
            x = [p[0] for p in sample]
            entry['trend'][h] = dict(valid=len(x), total=n,
                growth=_rho(x, [p[1] for p in sample]), delta=_rho(x, [p[2] for p in sample]))
        items = windows[48]
        entry['untracked'] = sum(i['status'] == 'untracked' for i in items)
        entry['lock_at'] = locks.get(key)
        small = [item for i, item in enumerate(items, 1) if i in ranks and ranks[i][0] < THRESHOLD]
        entry['low'] = _coverage(small)
        entry['outside'] = _coverage(items[30:])
        top.extend(items[:10])
        low.extend(small[:5])
        full_valid += int(entry['full'] and n > 0 and entry['windows'][48]['valid'] == n)
    return dict(eligible=len(official), gaps=sum(e['gap'] for e in slots.values()),
                full_planned=sum(e['full'] for e in slots.values()), full_valid=full_valid,
                top10=_coverage(top), low5=_coverage(low))


def overview(db, now, offset=0):
    end = datetime.fromtimestamp(now, CN).replace(hour=0, minute=0, second=0, microsecond=0)
    start = int((end - timedelta(days=6 + offset)).timestamp())
    stop = start + 7 * 86400
    hours = sorted({int(h) for h in config.CRAWL_HOURS.split(',')})
    slots = {}
    for day in range(7):
        for hour in hours:
            slot = start + day * 86400 + hour * 3600
            slots[slot] = dict(slot=slot, full=full_pool_slot(slot), attempts=[], gap=False,
                               state='future' if slot > now else 'unrecorded')
    c = crawl_runs.c
    for rid, status, audit in db.execute(select(c.id, c.status, c.stats['potential_archive'])
            .where(c.started_at.between(start, stop + 86400)).order_by(c.id)):
        entry = slots.get((audit or {}).get('slot_id'))
        if entry:
            state = audit.get('status') or status
            entry['attempts'].append(dict(id=rid, state=state, run_status=status, batch_id=audit.get('batch_id'),
                                          flags=audit.get('flags'), error=audit.get('error')))
            entry['gap'] |= state in ('missing', 'disabled')
            entry['state'] = state
    b = batches.c
    fields = (b.batch_id, b.slot_id, b.official_slot, b.published_at, b.qualified_count,
              b.flags, b.trigger, b.crawl_run_id)
    rows = [dict(r) for r in db.execute(select(*fields).where(
        (b.slot_id.is_(None) & b.published_at.between(start, stop-1)) | b.slot_id.in_(slots.keys()))
        .order_by(b.published_at.desc())).mappings()]
    by_id = {r['batch_id']: r for r in rows}
    for r in rows:
        entry = slots.get(r['official_slot'])
        if entry:
            entry.update(state='eligible', batch_id=r['batch_id'])
    for entry in slots.values():
        if entry.get('batch_id') is None and entry['state'] in ('archived', 'existing'):
            entry['state'] = 'excluded'
        if any(a['state'] in ('archived', 'existing') and a['batch_id'] not in by_id
               for a in entry['attempts']):
            entry['gap'] = True
    logs = [dict(at=at, mode=mode, run_id=rid, **{k: stats.get(k) for k in
             ('occupied', 'budget', 'requested', 'simulated', 'due_bvs', 'due_tasks', 'saved', 'stop',
              'detail_attempts', 'online_attempts', 'remaining_seconds', 'elapsed_seconds', 'rate_limited')})
            for at, mode, rid, stats in db.execute(select(budgets.c.at, budgets.c.mode, budgets.c.run_id, budgets.c.stats)
            .where(budgets.c.at.between(start, stop-1)).order_by(budgets.c.at.desc()))]
    return dict(now=now, start=start, stop=stop, slots=list(reversed(slots.values())),
                batches=rows, budgets=logs, summary=_weekly(db, slots, by_id, now))


def _coverage(items):
    valid = sum(i['status'] == 'valid' for i in items)
    pending = sum(i['status'] in ('pending', 'settling') for i in items)
    return dict(total=len(items), valid=valid, pending=pending, unknown=len(items)-valid-pending)


def _diagnostics(items, k):
    n = len(items)
    models = {}
    for name in ('v1', 'freshness', 'views', 'average_speed'):
        pred = [i['score'] if name == 'v1' else i[name] for i in items]
        ranking = [-i['rank'] for i in items] if name == 'v1' else pred
        model = {}
        for target in ('growth', 'delta'):
            y = [i['result'][target] for i in items]
            model[target+'_rho'] = (spearman(pred, y) if len(set(pred)) > 1 and len(set(y)) > 1 else None)
            hit = _hit_rate(ranking, y, k) if k < n else None
            model[target+'_hit'] = hit
            model[target+'_lift'] = hit-k/n if hit is not None else None
        models[name] = model
    return dict(random=k/n if k < n else None, models=models)


def report(db, key, now, horizon, k):
    batch = db.execute(select(batches).where(batches.c.batch_id == key)).mappings().first()
    if batch is None:
        return None
    run = db.execute(select(runs).where(runs.c.batch_id == key,
                     runs.c.algo_version == ALGORITHM)).mappings().first()
    try:
        replay = replay_v1(db, key, differences=True)
    except (ValueError, KeyError, TypeError, OSError):
        replay = dict(matched=None, public_match=None, error='unavailable')
    t, l = tasks.c, labels.c
    # Keep the latest revision within this snapshot, including negative corrections.
    tracking = {r['bvid']: dict(r) for r in db.execute(
        select(tasks, l.revision, l.finalized_at, l.status, l.result)
        .outerjoin(labels, (l.task_id == t.task_id) & (l.finalized_at <= now))
        .where(t.batch_id == key, t.horizon == horizon, t.label_version == VERSION)
        .order_by(l.revision)).mappings()}
    c, s = candidates.c, scores.c
    rows = db.execute(select(c.bvid, c.inputs, c.flags, s.rank, s.score, s.reason, s.components)
        .select_from(candidates.outerjoin(scores, (c.batch_id == s.batch_id) &
            (c.bvid == s.bvid) & (s.rank_run_id == (run or {}).get('rank_run_id'))))
        .where(c.batch_id == key).order_by(s.rank, c.bvid)).mappings()
    items = []
    for row in rows:
        v = row['inputs']
        age = v['observed_at'] - v['pub_date']
        task = tracking.get(row['bvid'], {})
        status = ('untracked' if not task else 'pending' if now < task['lock_at']
                  else task['status'] or 'settling')
        outcome = task.pop('result', None)
        items.append(dict(row, title=v.get('title'), views=v['views'], t0=v['observed_at'],
                          freshness=-age, average_speed=v['views']/max(1, age/3600),
                          task=task, status=status, result=outcome))
    n = batch['qualified_count']
    lock = max((r['lock_at'] for r in tracking.values()), default=None)
    due = max((r['due_at'] for r in tracking.values()), default=None)
    state = ('unavailable' if not tracking or batch['official_slot'] is None
             else 'incomplete' if len(tracking) != n or len(items) != n
             else 'observing' if now < due else 'waiting' if now < lock
             else 'settling' if any(i['status'] == 'settling' for i in items) else 'closed')
    low = [i for i in items if i['views'] < THRESHOLD]
    seats = {i['rank']: i for i in items if i['rank'] is not None}
    ranked = [seats.get(i, dict(status='untracked')) for i in range(1, n+1)]
    coverage = {name: _coverage(group) for name, group in (
        ('pool', ranked), ('top10', ranked[:10]), ('low5', low[:5]), ('low', low),
        ('outside', ranked[30:]))}
    verified = state == 'closed' and replay['matched'] and replay['public_match']
    complete = verified and coverage['pool']['valid'] == n
    return dict(now=now, batch=dict(batch), run=dict(run) if run else None, replay=replay,
                state=state, lock_at=lock, horizon=horizon, k=k, coverage=coverage,
                reasons=dict(Counter(i['status'] for i in items if i['status'] != 'valid')),
                exploration=exploration(items, k) if verified else None,
                diagnostics=_diagnostics(items, k) if complete else None, items=items)

def public_report(db, now):
    """Only expose aggregate metrics for the latest locked official V1 cohort."""
    from sqlalchemy import func

    b, t = batches.c, tasks.c
    key = db.scalar(select(b.batch_id).join(tasks, b.batch_id == t.batch_id)
        .where(b.official_slot.between(now - 7 * 86400, now),
               t.horizon == 48, t.label_version == VERSION)
        .group_by(b.batch_id, b.official_slot)
        .having(func.max(t.lock_at) <= now)
        .order_by(b.official_slot.desc()).limit(1))
    if key is None:
        return None
    data = report(db, key, now, 48, 10)
    # report suppresses exploration until settlement and both replay checks pass.
    metrics = data['exploration']
    if not metrics:
        return None
    return dict(slot=data['batch']['official_slot'], valid=metrics['valid'],
                total=metrics['total'], top_valid=metrics['top_valid'],
                growth_bounds=metrics['growth']['bounds'], random=metrics['random'])
